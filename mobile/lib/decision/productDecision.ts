import { AppState, Platform } from "react-native";
import { createPendingDecisionRequests, readPendingDecisionResult, runForegroundDecisionRequest } from "./foregroundRequest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  executeDecisionProductSingleRoute,
  decisionProductInputFailure,
  executeDecisionProductInteraction,
  DecisionProductUnavailableError,
  type DecisionProductResponse,
  type DecisionProductRequest,
  type DecisionProductInteractionRequest,
} from "@backyrd/product-decision-contract";
import { DECISION_PRODUCT_RELEASE_BINDING } from "./productDecisionRelease.generated";

type InvokeResult<T> = { data: T | null; error: unknown };
const pendingByClient = new WeakMap<SupabaseClient, ReturnType<typeof createPendingDecisionRequests>>();
function isDecisionTransportFailure(error: unknown): boolean {
  let current = error;
  const visited = new Set<unknown>();
  for (let depth = 0; depth < 4 && current && typeof current === "object" && !visited.has(current); depth++) {
    visited.add(current);
    const value = current as { name?: unknown; code?: unknown; cause?: unknown };
    if (value.name === "FunctionsFetchError" || value.name === "FunctionsRelayError"
      || value.code === "decision_request_transport_timeout") return true;
    current = value.cause;
  }
  return false;
}

// The server has its own, shorter evaluation deadline. A stalled session
// refresh or network transport must still release the Mobile loading state.
async function withinDecisionDeadline<T>(
  operation: Promise<T>,
  milliseconds: number,
  code: string,
  onTimeout?: () => void,
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          onTimeout?.();
          reject(new DecisionProductUnavailableError(code));
        }, milliseconds);
      }),
    ]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

async function freshSession(supabase: SupabaseClient) {
  const { data, error } = await withinDecisionDeadline(
    supabase.auth.getSession(), 8_000, "decision_session_timeout",
  );
  if (error || !data.session?.access_token) {
    throw new DecisionProductUnavailableError("decision_session_not_available", error);
  }
  return data.session;
}

export async function recordDecisionProductInteraction({
  supabase,
  request,
}: {
  supabase: SupabaseClient;
  request: DecisionProductInteractionRequest;
}): Promise<void> {
  const { access_token: accessToken } = await freshSession(supabase);
  await executeDecisionProductInteraction({
    binding: DECISION_PRODUCT_RELEASE_BINDING,
    request,
    invoke: async () => {
      // The canonical Decision uses the same Zürich database region as Web.
      const abort = new AbortController();
      const { data, error } = await withinDecisionDeadline(supabase.functions.invoke<unknown>(
        DECISION_PRODUCT_RELEASE_BINDING.transportFunction,
        { body: request, headers: { Authorization: `Bearer ${accessToken}`, "x-region": "eu-central-2" }, signal: abort.signal },
      ) as Promise<InvokeResult<unknown>>, 15_000, "decision_interaction_transport_timeout", () => abort.abort());
      if (error || !data) throw error ?? new Error("decision_interaction_empty_response");
      return data;
    },
  });
}

export type PersonalDecisionTrace = {
  handoff: null | { facts: { id: string; key: string; modality: string; value: unknown }[] };
  ranked: { spot: string; rank: number | null; tier: string; beforeNext: string | null;
    facts: { factId: string; state: string; reason: string }[]; matchedPreferences: string[] }[];
};

function unpackPersonalTrace(value: unknown, onTrace?: (trace: PersonalDecisionTrace) => void): unknown {
  if (onTrace && value && typeof value === "object" && "result" in value && "personalTrace" in value) {
    const trace = value.personalTrace;
    if (trace && typeof trace === "object" && "handoff" in trace && "ranked" in trace && Array.isArray(trace.ranked)
      && (trace.handoff === null || typeof trace.handoff === "object" && trace.handoff && "facts" in trace.handoff && Array.isArray(trace.handoff.facts))) {
      onTrace(trace as PersonalDecisionTrace);
    }
    return value.result;
  }
  return value;
}

export async function invokeDecisionProduct({
  supabase,
  request,
  onTrace,
  supportsDialogueChoice = false,
}: {
  supabase: SupabaseClient;
  request: DecisionProductRequest;
  supportsDialogueChoice?: boolean;
  onTrace?: (trace: PersonalDecisionTrace) => void;
}): Promise<DecisionProductResponse> {
  const session = await freshSession(supabase);
  const send = async (accessToken: string, resultOnly: boolean): Promise<unknown> => {
    const abort = new AbortController();
    const { data, error } = await withinDecisionDeadline(supabase.functions.invoke<unknown>(
      DECISION_PRODUCT_RELEASE_BINDING.transportFunction,
      { body: request, headers: { Authorization: `Bearer ${accessToken}`, "x-region": "eu-central-2",
        ...(resultOnly ? { "x-backyrd-decision-result": "1" } : {}),
        ...(onTrace ? { "x-backyrd-personal-trace": "1" } : {}),
        ...(supportsDialogueChoice ? { "x-backyrd-dialogue-choice": "1" } : {}),
      }, signal: abort.signal },
    ) as Promise<InvokeResult<unknown>>, resultOnly ? 5_000 : 33_000, "decision_request_transport_timeout", () => abort.abort());
    if (error && typeof error === "object" && "context" in error && error.context instanceof Response && error.context.status >= 400 && error.context.status <= 599) {
      const body: unknown = await withinDecisionDeadline(error.context.clone().json().catch(() => null), 5_000, "decision_request_transport_timeout", () => abort.abort());
      const failure = decisionProductInputFailure(unpackPersonalTrace(body, onTrace));
      if (failure) {
        if (failure instanceof DecisionProductUnavailableError) failure.httpStatus = error.context.status;
        throw failure;
      }
    }
    if (error || !data) throw error ?? new Error("decision_single_route_empty_response");
    return unpackPersonalTrace(data, onTrace);
  };
  const validate = (invoke: () => Promise<unknown>) => executeDecisionProductSingleRoute({ binding: DECISION_PRODUCT_RELEASE_BINDING, request, invoke });
  const execute = () => validate(() => send(session.access_token, false));
  const recover = async (context: {waitForForeground:()=>Promise<void>;remainingMs:()=>number}) => {
    try {
      return await readPendingDecisionResult<DecisionProductResponse>({ ...context, isTransportFailure: isDecisionTransportFailure,
        read: async () => {
          const activeSession = await freshSession(supabase);
          if (activeSession.user.id !== session.user.id) throw new DecisionProductUnavailableError("decision_session_not_available");
          const raw = await send(activeSession.access_token, true);
          if (raw && typeof raw === "object" && "status" in raw && raw.status === "PENDING") {
            const value = raw as Record<string, unknown>;
            if (Object.keys(value).sort().join(",") !== "contractVersion,requestId,retryAfterMs,status"
              || value.contractVersion !== "backyrd.decision-vnext.product-result-status@1.0" || value.requestId !== request.requestId || value.retryAfterMs !== 3000) {
              throw new DecisionProductUnavailableError("decision_result_status_invalid");
            }
            return {pending:true as const};
          }
          return {pending:false as const,value:await validate(async()=>raw)};
        },
      });
    } catch (error) {
      if (error instanceof DecisionProductUnavailableError) throw error;
      throw new DecisionProductUnavailableError("decision_request_recovery_unavailable",error);
    }
  };
  // Scope pending work to the authenticated account and exact request/options.
  // A token refresh does not cancel it; a different account cannot join it.
  let pending = pendingByClient.get(supabase);
  if (!pending) { pending = createPendingDecisionRequests(); pendingByClient.set(supabase, pending); }
  return pending(JSON.stringify([session.user.id, request, supportsDialogueChoice, Boolean(onTrace)]), () =>
    Platform.OS === "web" ? execute() : runForegroundDecisionRequest({ lifecycle: AppState, execute, recover, isTransportFailure: isDecisionTransportFailure }));
}
