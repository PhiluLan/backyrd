import { createClient } from "npm:@supabase/supabase-js@2.112.4";
import {
  createDecisionProductProductionPorts,
  createDecisionProductRpcInteractionAuthorityProvider,
  createDecisionProductRpcEvaluationProvider,
  createDecisionProductRpcLearningPort,
  type DecisionProductAuthClient,
  type DecisionProductProductionConfiguration,
  type DecisionProductRpcClient,
} from "../../../packages/decision-vnext-core/dist/product-decision-production-adapter.js";
import { createDecisionProductHttpHandler, decisionCandidateOrderReason, type DecisionProductRuntimePorts } from "../../../packages/decision-vnext-core/dist/product-decision.js";
import { createDecisionProductLunaProvider } from "../../../packages/decision-vnext-core/dist/product-luna-provider.js";
import { summarizeNuknukActivity } from "../../../packages/decision-vnext-core/dist/nuknuk-activity-summary.js";
import { createDecisionProductNuknukProvider, selectProductNuknuk } from "../../../packages/decision-vnext-core/dist/product-nuknuk-provider.js";

import type { LibrarianRequest } from "../../../packages/decision-vnext-core/dist/product-luna-librarian.js";
import type { LibrarianSearchResult } from "../../../packages/decision-vnext-core/dist/product-librarian-matching.js";
import type { DecisionProductResponse } from "../../../packages/decision-vnext-core/dist/product-v1-contracts.js";
import { createLibrarianWeatherEvidence } from "../_shared/librarian-weather.ts";
import { consumeLaunchCostBoundary } from "../_shared/launch-cost-boundary.ts";
import { WeatherKitService } from "../_shared/weatherkit.ts";

function createDecisionWeather() {
  if (Deno.env.get("BACKYRD_DECISION_WEATHER_ENABLED") === "false" || Deno.env.get("WEATHERKIT_ENABLED") !== "true") return null;
  const teamId = Deno.env.get("WEATHERKIT_TEAM_ID"), keyId = Deno.env.get("WEATHERKIT_KEY_ID");
  const serviceId = Deno.env.get("WEATHERKIT_SERVICE_ID"), privateKey = Deno.env.get("WEATHERKIT_PRIVATE_KEY");
  return teamId && keyId && serviceId && privateKey ? new WeatherKitService({ teamId, keyId, serviceId, privateKey }) : null;
}
const decisionWeather = createDecisionWeather();

function personalTrace(meaning: LibrarianRequest | undefined, search: LibrarianSearchResult | undefined, response: DecisionProductResponse) {
  const bySpot = new Map([...(search?.ranked ?? []), ...(search?.unresolved ?? []), ...(search?.excluded ?? [])]
    .map(candidate => [candidate.spotId, candidate]));
  return {
    handoff: meaning ? {
      facts: meaning.facts, entities: meaning.entities, logic: meaning.logic, bindings: meaning.bindings,
      weatherConditions: meaning.weatherConditions, extensions: meaning.extensions, uncertainties: meaning.raw.uncertainties,
    } : null,
    ranked: response.candidates.map((candidate, index) => {
      const next = response.candidates[index + 1];
      return {
        spot: candidate.presentation.name,
        rank: candidate.rank,
        tier: candidate.tier,
        beforeNext: next ? decisionCandidateOrderReason(candidate, next) : null,
        facts: (bySpot.get(candidate.spotId)?.facts ?? []).map(({factId, state, reason}) => ({factId, state, reason})),
        matchedPreferences: bySpot.get(candidate.spotId)?.matchedPreferences ?? [],
      };
    }),
  };
}

export const DECISION_V13_VNEXT_ONLY_ENTRYPOINT = "backyrd.decision-vnext.single-route@1.0" as const;

type ServiceClient = ReturnType<typeof createClient>;

const unavailable = () => new Response(JSON.stringify({
  contractVersion: "backyrd.decision-vnext.product-error@1.0",
  status: "UNAVAILABLE",
  error: { code: "DECISION_UNAVAILABLE", message: "Decision ist momentan nicht verfügbar. Bitte versuche es später erneut." },
  legacyFallbackUsed: false,
}), { status: 503, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`decision_vnext_configuration_missing:${name}`);
  return value;
}

function positiveInteger(name: string, fallback: number): number {
  const raw = Deno.env.get(name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error(`decision_vnext_configuration_invalid:${name}`);
  return value;
}

function configuration(nuknukEnabled: boolean): DecisionProductProductionConfiguration {
  return {
    identity: {
      releaseHash: required("BACKYRD_DECISION_VNEXT_RELEASE_HASH"),
      artifactHash: required("BACKYRD_DECISION_VNEXT_ARTIFACT_HASH"),
      sourceSetHash: required("BACKYRD_DECISION_VNEXT_SOURCE_SET_HASH"),
      controlGeneration: positiveInteger("BACKYRD_DECISION_VNEXT_CONTROL_GENERATION", 1),
    },
    rateLimitOperation: "decision_v13_product",
    rateLimitSubjectKeyVersion: required("BACKYRD_DECISION_VNEXT_RATE_LIMIT_KEY_VERSION"),
    rateLimitSubjectKey: required("BACKYRD_DECISION_VNEXT_RATE_LIMIT_KEY"),
    idempotencyKeyVersion: required("BACKYRD_DECISION_VNEXT_IDEMPOTENCY_KEY_VERSION"),
    idempotencyKey: required("BACKYRD_DECISION_VNEXT_IDEMPOTENCY_KEY"),
    subjectMinuteLimit: positiveInteger("BACKYRD_DECISION_VNEXT_SUBJECT_MINUTE_LIMIT", 20),
    subjectDayLimit: positiveInteger("BACKYRD_DECISION_VNEXT_SUBJECT_DAY_LIMIT", 500),
    globalMinuteLimit: positiveInteger("BACKYRD_DECISION_VNEXT_GLOBAL_MINUTE_LIMIT", 300),
    globalDayLimit: positiveInteger("BACKYRD_DECISION_VNEXT_GLOBAL_DAY_LIMIT", 20_000),
    // A cold structured-model call plus the canonical city evaluation can
    // exceed 12 seconds even when both stages complete successfully. Keep an
    // explicit bounded deadline; a late response must never masquerade as a
    // successful empty recommendation.
    timeoutMilliseconds: positiveInteger("BACKYRD_DECISION_VNEXT_TIMEOUT_MS", nuknukEnabled ? 30_000 : 20_000),
    maxRequestBytes: positiveInteger("BACKYRD_DECISION_VNEXT_MAX_REQUEST_BYTES", 16_384),
    idempotencyTtlSeconds: positiveInteger("BACKYRD_DECISION_VNEXT_IDEMPOTENCY_TTL_SECONDS", 86_400),
  };
}

function rpcClient(service: ServiceClient): DecisionProductRpcClient {
  return {
    async rpc(name, parameters, signal) {
      if (signal.aborted) throw signal.reason ?? new Error("decision_vnext_aborted");
      const query = service.rpc(name, parameters as Record<string, unknown>);
      const abortable = query as typeof query & { abortSignal?: (value: AbortSignal) => typeof query };
      const result = await (typeof abortable.abortSignal === "function" ? abortable.abortSignal(signal) : query);
      if (signal.aborted) throw signal.reason ?? new Error("decision_vnext_aborted");
      return { data: result.data, error: result.error ? { message: result.error.message } : null };
    },
  };
}

function authClient(service: ServiceClient): DecisionProductAuthClient {
  return {
    async getUser(token, signal) {
      if (signal.aborted) return { user: null, error: { message: "aborted" } };
      const result = await service.auth.getUser(token);
      if (signal.aborted) return { user: null, error: { message: "aborted" } };
      return {
        user: result.data.user ? {
          id: result.data.user.id,
          role: result.data.user.role,
          is_anonymous: result.data.user.is_anonymous,
          banned_until: result.data.user.banned_until,
        } : null,
        error: result.error ? { message: result.error.message } : null,
      };
    },
  };
}

function allowedOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  const configured = (Deno.env.get("BACKYRD_DECISION_VNEXT_CORS_ORIGINS") ?? "")
    .split(",").map((value) => value.trim()).filter(Boolean);
  return configured.includes(origin) ? origin : "DENIED";
}

function withCors(response: Response, origin: string | null): Response {
  if (!origin) return response;
  const headers = new Headers(response.headers);
  headers.set("access-control-allow-origin", origin);
  headers.set("vary", "origin");
  headers.set("access-control-allow-headers", "authorization, content-type, x-region, x-backyrd-personal-trace, x-backyrd-dialogue-choice");
  headers.set("access-control-allow-methods", "POST, OPTIONS");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

Deno.serve(async (request: Request) => {
  const origin = allowedOrigin(request);
  if (origin === "DENIED") return new Response(null, { status: 403, headers: { "cache-control": "no-store" } });
  if (request.method === "OPTIONS") return withCors(new Response(null, { status: 204, headers: { "cache-control": "no-store" } }), origin);
  try {
    const service = createClient(required("SUPABASE_URL"), required("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const rpc = rpcClient(service);
    // Fresh ports per request: the authenticated actor is request-local and
    // can never leak across concurrent Edge requests.
    const provider = Deno.env.get("BACKYRD_DECISION_UNDERSTANDING_PROVIDER") ?? "luna";
    if (provider !== "luna" && provider !== "nuknuk" && provider !== "nuknuk-personal") {
      throw new Error("decision_understanding_provider_invalid");
    }
    const personalNuknukUser = provider === "nuknuk-personal" ? required("BACKYRD_NUKNUK_PERSONAL_USER_ID") : undefined;
    if (personalNuknukUser !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(personalNuknukUser)) {
      throw new Error("decision_nuknuk_personal_user_invalid");
    }
    const config = configuration(provider !== "luna");
    const aiEnabled = Deno.env.get("BACKYRD_DECISION_AI_INTENT_ENABLED") === "true";
    const luna = () => createDecisionProductLunaProvider({ apiKey: required("OPENAI_API_KEY") });
    const started = performance.now();
    let selectedNuknuk = false;
    let dialogue = false;
    let completed: DecisionProductResponse | undefined;
    let failure: { stage: string; code: string } | undefined;
    const calls: ("full" | "dialogue" | "simple")[] = [];
    const r10Candidate = Deno.env.get("BACKYRD_NUKNUK_PERSONAL_SEARCH_PROFILE") === "r10";
    const r11Candidate = Deno.env.get("BACKYRD_NUKNUK_PERSONAL_SEARCH_PROFILE") === "r11";
    const r12Candidate = Deno.env.get("BACKYRD_NUKNUK_PERSONAL_SEARCH_PROFILE") === "r12";
    const searchProfile = r12Candidate ? "r12" as const : r11Candidate ? "r11" as const : r10Candidate ? "r10" as const : undefined;
    const personalCandidate = provider === "nuknuk-personal" && Deno.env.get("BACKYRD_NUKNUK_PERSONAL_SEARCH_PROFILE") === "r15";
    const nuknuk = () => createDecisionProductNuknukProvider({
      endpoint: required("BACKYRD_NUKNUK_ENDPOINT"),
      apiKey: required("BACKYRD_NUKNUK_API_KEY"),
      model: required("BACKYRD_NUKNUK_MODEL"),
      ...(searchProfile ? { searchProfile } : {}),
      routeDialogue: request.headers.get("x-backyrd-dialogue-choice") === "1",
      clarifyDialogue: personalCandidate,
      repairCompactMeaning: personalCandidate,
      includePurposeInstructions: personalCandidate,
      onModelCall: mode => calls.push(mode),
      onDialogue: () => { dialogue = true; },
      fastSimpleSearch: personalCandidate && Deno.env.get("BACKYRD_NUKNUK_FAST_SIMPLE_SEARCH") !== "false",
    });
    const traceRequested = request.headers.get("x-backyrd-personal-trace") === "1";
    let mayReturnTrace = false;
    let handoff: LibrarianRequest | undefined;
    let search: LibrarianSearchResult | undefined;
    const understandingProvider: NonNullable<DecisionProductRuntimePorts["understand"]> = async (input, actor, signal) => {
      if (!aiEnabled) throw new Error("product_understanding_disabled");
      const useNuknuk = selectProductNuknuk({ provider, actorUserId: actor.userId, personalUserId: personalNuknukUser,
        ...(searchProfile ? { searchProfile } : {}), query: input.naturalLanguage });
      selectedNuknuk = useNuknuk;
      mayReturnTrace = traceRequested && provider === "nuknuk-personal" && actor.userId === personalNuknukUser;
      return (useNuknuk ? nuknuk() : luna())(input, actor, signal);
    };
    const ports = createDecisionProductProductionPorts({
      rpc,
      authClient: authClient(service),
      evaluationProvider: createDecisionProductRpcEvaluationProvider(rpc, {
        meaningRequired: true, ...(traceRequested ? { onSearch(value) { if (mayReturnTrace) search = value; } } : {}),
        ...(decisionWeather ? { conditionEvidence: createLibrarianWeatherEvidence({
          get: (city, at, now) => decisionWeather.get(city, at, now),
          allowed: async actor => (await consumeLaunchCostBoundary(service, {
            operation: "weather_context", subjectKey: actor,
            subjectMinute: 10, subjectDay: 120, globalMinute: 120, globalDay: 6000,
          })).allowed,
        }) } : {}),
      }),
      interactionAuthority: createDecisionProductRpcInteractionAuthorityProvider(rpc),
      learningPort: createDecisionProductRpcLearningPort(rpc, config.identity),
      understandingProvider,
      feedbackModelIdentity: () => ({ provider: selectedNuknuk ? "nuknuk" : "luna",
        model: selectedNuknuk ? required("BACKYRD_NUKNUK_MODEL") : null,
        weights_hash: selectedNuknuk ? Deno.env.get("BACKYRD_NUKNUK_WEIGHTS_HASH") ?? null : null,
        instruction_profile: selectedNuknuk ? r12Candidate ? "r12" : r11Candidate ? "r11" : r10Candidate ? "r10" : personalCandidate ? "r15" : "default" : "luna" }),
      configuration: config,
    });
    const response = await createDecisionProductHttpHandler({
      ...ports,
      evaluate(input, actor, signal, meaning) {
        if (mayReturnTrace) handoff = meaning;
        return ports.evaluate(input, actor, signal, meaning);
      },
      diagnostics: { reportResult(result) {
        if (selectedNuknuk) completed = result;
      }, reportFailure(stage, code) {
        if (selectedNuknuk) failure = { stage, code };
        // Fixed-shape operational signal only: no token, actor, query text, or SQL error detail.
        console.error(JSON.stringify({ event: "decision_vnext_failure", stage, code }));
      }, reportTimings(outcome, stages) {
        // Latency diagnostics contain only fixed stage names and rounded durations.
        // They never include a user, prompt, spot, credential, or model payload.
        console.info(JSON.stringify({ event: "decision_vnext_timing", outcome, stages }));
        if (!selectedNuknuk) return;
        const row = summarizeNuknukActivity({
          response: completed, failure, stages, calls, dialogue, elapsedMs: performance.now() - started,
        });
        const task = Promise.resolve(service.from("backyrd_nuknuk_request_activity_v1")
          .insert(row).abortSignal(AbortSignal.timeout(2_500))).then(({ error }) => {
          if (error) console.warn("nuknuk_activity_write_failed");
        }).catch(() => console.warn("nuknuk_activity_write_failed"));
        const runtime = (globalThis as typeof globalThis & { EdgeRuntime?: { waitUntil(promise: Promise<unknown>): void } }).EdgeRuntime;
        runtime?.waitUntil(task);
      } },
    })(request);
    if (!mayReturnTrace || ![200, 422].includes(response.status)) return withCors(response, origin);
    const result: unknown = await response.json();
    const trace = response.ok ? personalTrace(handoff, search, result as DecisionProductResponse) : { handoff: null, ranked: [] };
    return withCors(new Response(JSON.stringify({ result, personalTrace: trace }), {
      status: response.status, headers: response.headers,
    }), origin);
  } catch {
    return withCors(unavailable(), origin);
  }
});
