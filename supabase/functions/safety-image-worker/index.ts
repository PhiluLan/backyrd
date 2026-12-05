import {sourceSafetyStorageReference} from "../_shared/safety/source-media.ts";
import { evaluateProhibitedSymbols } from "../_shared/safety/symbol-classifier.ts";
import { safetyBackendFetch } from "../_shared/safety/transport.ts";
import { consumeLaunchCostBoundary } from "../_shared/launch-cost-boundary.ts";
import {
  boundedSafetyImage,
} from "../_shared/safety/moment-media.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.4";
import {
  detectLocalPolicy,
  isModerationResult,
  type OpenAIModerationResult,
  orchestrate,
  SAFETY_ORCHESTRATOR_VERSION,
  type SafetyPolicy,
} from "../_shared/safety/orchestrator.ts";

type Job = {
  job_id: string;
  case_id: string;
  content_item_id: string;
  image_index: number;
  image_reference: string;
  attempt_count: number;
  content_hash: string;
};

const headers = {
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers,
  });
}

type PreparedImage = {
  dataUrl: string;
  bucket: string | null;
  storagePath: string | null;
  mime: string;
  byteLength: number;
};

function sniffMime(
  bytes: Uint8Array,
): string | null {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  ) {
    return "image/jpeg";
  }

  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }

  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
  ) {
    return "image/webp";
  }

  const signature = String.fromCharCode(...bytes.slice(0, 6));
  if (signature === "GIF87a" || signature === "GIF89a") {
    return "image/gif";
  }

  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }

  return btoa(binary);
}

async function prepareImage(input: {
  admin: {
    storage: {
      from(
        bucket: string,
      ): {
        createSignedUrl(
          path: string,
          expires: number,
        ): Promise<{ data: { signedUrl: string } | null; error: unknown }>;
      };
    };
  };
  storageOrigin: string;
  reference: {bucket:string;path:string};
}): Promise<PreparedImage> {
  const { bucket, path } = input.reference;
  const { data, error } = await input.admin.storage.from(bucket)
    .createSignedUrl(path, 60);
  if (error || !data?.signedUrl) throw new Error("storage_signing_failed");
  if (new URL(data.signedUrl).origin !== new URL(input.storageOrigin).origin) {
    throw new Error("untrusted_signed_media_origin");
  }
  const response = await fetch(data.signedUrl, {
    signal: AbortSignal.timeout(12_000),
    redirect: "error",
  });
  const bytes = await boundedSafetyImage(response);
  const mime = sniffMime(bytes);
  if (!mime) throw new Error("unsupported_prepared_format");
  return {
    dataUrl: `data:${mime};base64,${bytesToBase64(bytes)}`,
    bucket,
    storagePath: path,
    mime,
    byteLength: bytes.length,
  };
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return json(
      { error: "method_not_allowed" },
      405,
    );
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ??
    Deno.env.get("SUPABASE_SECRET_KEY");

  const openaiKey = Deno.env.get("OPENAI_API_KEY");

  const workerSecret = Deno.env.get("SAFETY_IMAGE_WORKER_SECRET");

  if (
    !supabaseUrl ||
    !serviceKey ||
    !openaiKey ||
    !workerSecret || workerSecret.length < 32
  ) {
    return json(
      { error: "worker_environment_missing" },
      500,
    );
  }

  const suppliedSecret = request.headers.get(
    "x-backyrd-worker-secret",
  ) ?? "";

  if (suppliedSecret !== workerSecret) {
    return json(
      { error: "unauthorized" },
      401,
    );
  }

  const admin = createClient(
    supabaseUrl,
    serviceKey,
    {
      global: { fetch: safetyBackendFetch },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );

  const workerId = crypto.randomUUID();

  const { data, error } = await admin.rpc(
    "safety_claim_evaluation_jobs_v2",
    {
      p_queue: "image",
      p_worker_id: workerId,
      p_limit: 3,
    },
  );

  if (error) {
    return json(
      {
        ok: false,
        error: "claim_failed",
        detail: error.message,
      },
      500,
    );
  }

  const jobs = (data ?? []) as Job[];
  const results: Array<Record<string, unknown>> = [];

  for (const job of jobs) {
    try {
      const { data: caseRow, error: caseError } = await admin
        .from("safety_cases")
        .select(`
            id,
            policy_version_id,
            case_status,
            decision_source,
            decided_by,
            content:safety_content_items(
              id,
              content_type,
              entity_type,
              entity_id,
              lifecycle_status,
              text_content,
              content_hash,
              actor_user_id
            ),
            policy:safety_policy_versions(
              id,
              version,
              status,
              policy
            )
          `)
        .eq("id", job.case_id)
        .single();

      if (caseError || !caseRow) {
        throw new Error(
          `case_not_found:${caseError?.message ?? "unknown"}`,
        );
      }

      const content = Array.isArray(caseRow.content)
        ? caseRow.content[0]
        : caseRow.content;

      if (!content) {
        throw new Error("content_not_found");
      }

      const expectedHash = job.content_hash;
      const lease = { queue: "image", jobId: job.job_id, workerId };
      const humanFinal = ["human", "human_admin", "appeal_human"].includes(
        caseRow.decision_source ?? "",
      ) && !!caseRow.decided_by;
      if (
        content.content_hash !== expectedHash || humanFinal ||
        ["appealed", "closed"].includes(caseRow.case_status) ||
        ["removed", "deleted"].includes(content.lifecycle_status)
      ) {
        const skipped = await admin.rpc("safety_finish_evaluation_job_v2", {
          p_queue: "image",
          p_job_id: job.job_id,
          p_worker_id: workerId,
          p_success: true,
          p_result: {
            skipped: true,
            reason: "source_changed_or_human_resolution",
          },
        });
        if (skipped.error) throw new Error("skip_record_failed");
        results.push({
          job_id: job.job_id,
          case_id: job.case_id,
          ok: true,
          skipped: true,
        });
        continue;
      }
      const localSignal = detectLocalPolicy(content.text_content);
      if (localSignal.matched) {
        const recorded = await admin.rpc(
          "safety_record_automated_evaluation_v2",
          {
            p_case_id: job.case_id,
            p_expected_content_hash: expectedHash,
            p_lease: lease,
            p_signals: [{
              signal_type: "local_policy",
              provider: "backyrd_local_policy",
              model: "deterministic-policy",
              model_version: SAFETY_ORCHESTRATOR_VERSION,
              categories: {
                model_category: localSignal.modelCategory,
                severity: localSignal.severity,
                policy_category: localSignal.policyCategory,
                subcategory: localSignal.subcategory,
                reason_codes: localSignal.reasonCodes,
              },
              scores: { review_routing_signal: localSignal.confidence },
              flagged: true,
            }],
          },
        );
        if (recorded.error) {
          throw new Error("local_policy_evidence_unavailable");
        }
        if (recorded.data?.accepted !== true) {
          await admin.rpc("safety_finish_evaluation_job_v2", {
            p_queue: "image",
            p_job_id: job.job_id,
            p_worker_id: workerId,
            p_success: true,
            p_result: {
              skipped: true,
              reason: recorded.data?.reason ?? "source_changed",
            },
          });
          results.push({
            job_id: job.job_id,
            case_id: job.case_id,
            ok: true,
            skipped: true,
          });
          continue;
        }
      }

      let reviewId: string | null = null;
      if (content.entity_type === "social_post") {
        const source = await admin.from("social_posts").select(
          "review_id,user_id",
        ).eq("id", content.entity_id).single();
        if (
          source.error || !source.data ||
          source.data.user_id !== content.actor_user_id
        ) throw new Error("source_identity_unavailable");
        reviewId = source.data.review_id;
      }
      const budget = await consumeLaunchCostBoundary(admin, {
        operation: "safety_evaluate",
        subjectKey: content.actor_user_id ?? "internal-worker",
        subjectMinute: 30,
        subjectDay: 100,
        globalMinute: 120,
        globalDay: 1000,
      });
      if (!budget.allowed) {
        throw new Error(
          budget.reason === "LIMITED"
            ? "safety_evaluation_rate_limited"
            : "safety_cost_boundary_unavailable",
        );
      }
      const reference=await sourceSafetyStorageReference(job.image_reference,{
        entityType:content.entity_type,entityId:content.entity_id,actorId:content.actor_user_id,reviewId,storageOrigin:supabaseUrl,
      },{contentItemId:job.content_item_id,contentHash:expectedHash},async()=>{
        const result=await admin.rpc("safety_legacy_media_evidence_v1",{p_content_item_id:job.content_item_id,p_expected_hash:expectedHash});
        if(result.error)throw Error("legacy_media_evidence_unavailable");return result.data;
      });
      const prepared = await prepareImage({admin,storageOrigin:supabaseUrl,reference});

      const moderationInput: unknown[] = [];

      if (
        typeof content.text_content === "string" &&
        content.text_content.trim()
      ) {
        moderationInput.push({
          type: "text",
          text: content.text_content,
        });
      }

      moderationInput.push({
        type: "image_url",
        image_url: {
          url: prepared.dataUrl,
        },
      });

      const started = Date.now();

      const [response, symbolEvaluation] = await Promise.all([
        fetch(
          "https://api.openai.com/v1/moderations",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${openaiKey}`,
              "Content-Type": "application/json",
            },
            signal: AbortSignal.timeout(10_000),
            body: JSON.stringify({
              model: "omni-moderation-latest",
              input: moderationInput,
            }),
          },
        ),

        evaluateProhibitedSymbols({ openaiKey, imageUrls: [prepared.dataUrl] })
          .catch(() => ({
            signal: {
              checked: false,
              matched: false,
              category: "none",
              confidence: 0,
              symbols: [],
              context: "none",
              reasonCodes: [],
            } as import("../_shared/safety/orchestrator.ts").ImageSymbolSignal,
            raw: null,
            latency: 0,
            error: "symbol_classifier_unavailable",
          })),
      ]);

      const raw = await response.json().catch(() => null);

      const latency = Date.now() - started;

      if (!response.ok || !isModerationResult(raw?.results?.[0])) {
        const code = raw?.error?.code ??
          "moderation_provider_error";

        throw new Error(`moderation_provider_error:${response.status}`);
      }

      const moderation = raw.results[0] as OpenAIModerationResult;

      const policyRelation = Array.isArray(caseRow.policy)
        ? caseRow.policy[0]
        : caseRow.policy;

      const policyPayload = policyRelation?.policy ?? {};

      const policy = {
        ...policyPayload,
        policy_id: policyPayload.policy_id ??
          policyRelation?.id ??
          "fallback",
        version: policyPayload.version ??
          policyRelation?.version ??
          "fallback",
        status: policyPayload.status ??
          policyRelation?.status ??
          "shadow",
      } as SafetyPolicy;

      const decision = orchestrate({
        result: moderation,
        policy,
        contentType: content.content_type,
        textContent: content.text_content,
        hasImages: true,
        imageSymbolSignal: symbolEvaluation.signal,
      });
      if (symbolEvaluation.error) {
        decision.caseStatus = "needs_review";
        decision.finalAction = "allow_log";
        decision.reasonCodes.push("SYMBOL_CLASSIFIER_UNAVAILABLE");
      }

      const recorded = await admin.rpc(
        "safety_record_automated_evaluation_v2",
        {
          p_case_id: job.case_id,
          p_expected_content_hash: expectedHash,
          p_lease: lease,
          p_decision: decision,
          p_signals: [{
            signal_type: "image_multimodal_moderation",
            provider: "openai",
            model: raw.model ?? "omni-moderation-latest",
            model_version: raw.model ?? null,
            categories: moderation.categories,
            scores: moderation.category_scores,
            flagged: moderation.flagged,
            raw_response: raw,
            latency_ms: latency,
          }, {
            signal_type: "image_symbol_classifier",
            provider: "openai",
            model: "gpt-5-mini",
            categories: {
              prohibited_symbol: symbolEvaluation.signal.matched,
              category: symbolEvaluation.signal.category,
              context: symbolEvaluation.signal.context,
              checked: symbolEvaluation.signal.checked,
            },
            scores: { prohibited_symbol: symbolEvaluation.signal.confidence },
            flagged: symbolEvaluation.signal.matched ||
              !!symbolEvaluation.error,
            error_code: symbolEvaluation.error,
            latency_ms: symbolEvaluation.latency,
            raw_response: symbolEvaluation.raw,
          }],
          p_metadata: {
            evaluation_type: "image_multimodal",
            orchestrator_version: SAFETY_ORCHESTRATOR_VERSION,
            image_index: job.image_index,
            recommended_action: decision.recommendedAction,
          },
        },
      );
      if (recorded.error) throw new Error("evaluation_commit_failed");
      const committed = recorded.data?.accepted === true;
      const { data: completed, error: completeError } = await admin.rpc(
        "safety_finish_evaluation_job_v2",
        {
          p_queue: "image",
          p_worker_id: workerId,
          p_success: true,
          p_job_id: job.job_id,
          p_result: {
            skipped: !committed,
            reason: committed ? null : recorded.data?.reason,
            flagged: moderation.flagged,
            category: decision.category,
            severity: decision.severity,
            confidence: decision.confidence,
            case_status: recorded.data?.caseStatus ?? null,
            bucket: prepared.bucket,
          },
        },
      );

      if (completeError) {
        throw new Error(
          `complete_failed:${completeError.message}`,
        );
      }

      results.push({
        job_id: job.job_id,
        ok: completed === true,
        leaseLost: completed !== true,
        skipped: !committed,
        flagged: moderation.flagged,
        case_status: recorded.data?.caseStatus ?? null,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      const code =
        /^moderation_provider_error:\d{3}$|^evaluation_commit_failed$|^local_policy_evidence_unavailable$/
            .test(message)
          ? message
          : "IMAGE_EVALUATION_UNAVAILABLE";
      const failed = await admin.rpc("safety_finish_evaluation_job_v2", {
        p_queue: "image",
        p_job_id: job.job_id,
        p_worker_id: workerId,
        p_success: false,
        p_error: code,
      });
      results.push({
        job_id: job.job_id,
        ok: false,
        error: code,
        failureRecorded: !failed.error && failed.data === true,
      });
    }
  }

  return json({
    ok: true,
    worker_id: workerId,
    claimed: jobs.length,
    results,
  });
});
