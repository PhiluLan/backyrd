import { safetyBackendFetch } from "../_shared/safety/transport.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type Job = {
  job_id: string;
  case_id: string;
  content_item_id: string;
  attempt_count: number;
  content_hash: string;
};
const headers = { "Content-Type": "application/json" };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers });
Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return json({ ok: false, error: "method_not_allowed" }, 405);
  }
  const url = Deno.env.get("SUPABASE_URL"),
    key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    secret = Deno.env.get("SAFETY_TEXT_WORKER_SECRET");
  if (!url || !key || !secret || secret.length < 32) {
    return json({ ok: false, error: "worker_environment_missing" }, 503);
  }
  if (req.headers.get("x-backyrd-worker-secret") !== secret) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }
  const admin = createClient(url, key, {
      global: { fetch: safetyBackendFetch },
      auth: { persistSession: false, autoRefreshToken: false },
    }),
    workerId = crypto.randomUUID();
  const claimed = await admin.rpc("safety_claim_evaluation_jobs_v2", {
    p_queue: "text",
    p_worker_id: workerId,
    p_limit: 3,
  });
  if (claimed.error) return json({ ok: false, error: "claim_failed" }, 503);
  const results: Record<string, unknown>[] = [];
  for (const job of (claimed.data ?? []) as Job[]) {
    try {
      const response = await fetch(`${url}/functions/v1/safety-evaluate`, {
        method: "POST",
        headers: {
          ...headers,
          apikey: key,
          authorization: `Bearer ${key}`,
          "x-backyrd-worker-secret": secret,
        },
        signal: AbortSignal.timeout(25_000),
        body: JSON.stringify({
          caseId: job.case_id,
          source: "automatic_text_queue_v1",
          expectedContentHash: job.content_hash,
          lease: { queue: "text", jobId: job.job_id, workerId },
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(`EVALUATOR_HTTP_${response.status}`);
      if (
        !payload || typeof payload !== "object" || !("ok" in payload) ||
        payload.ok !== true || !("caseId" in payload) ||
        payload.caseId !== job.case_id
      ) throw new Error("EVALUATOR_RESPONSE_INVALID");
      const done = await admin.rpc("safety_finish_evaluation_job_v2", {
        p_queue: "text",
        p_job_id: job.job_id,
        p_worker_id: workerId,
        p_success: true,
        p_result: payload,
      });
      if (done.error) throw new Error("COMPLETION_RECORD_FAILED");
      results.push({
        job_id: job.job_id,
        case_id: job.case_id,
        ok: done.data === true,
        leaseLost: done.data !== true,
      });
    } catch (cause) {
      const code = cause instanceof Error &&
          /^EVALUATOR_HTTP_\d{3}$|^EVALUATOR_RESPONSE_INVALID$|^COMPLETION_RECORD_FAILED$/
            .test(cause.message)
        ? cause.message
        : "EVALUATION_REQUEST_FAILED";
      const failed = await admin.rpc("safety_finish_evaluation_job_v2", {
        p_queue: "text",
        p_job_id: job.job_id,
        p_worker_id: workerId,
        p_success: false,
        p_error: code,
      });
      results.push({
        job_id: job.job_id,
        case_id: job.case_id,
        ok: false,
        error: code,
        failureRecorded: !failed.error && failed.data === true,
      });
    }
  }
  return json({
    ok: true,
    worker_id: workerId,
    claimed: results.length,
    results,
  });
});
