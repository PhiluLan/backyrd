import type { NuknukFailureDiagnostic } from "./product-failure-diagnostics.js";
export type NuknukActivityOutcome =
  | "MATCHES" | "PROVISIONAL" | "EMPTY" | "CLARIFICATION" | "NEW_PLAN"
  | "OFF_TOPIC" | "UNRESOLVED" | "TIMEOUT" | "ERROR";

export interface NuknukActivityRow {
  id: string;
  recorded_at: string;
  outcome: NuknukActivityOutcome;
  path: "SIMPLE" | "FULL" | "SIMPLE_TO_FULL" | "DIALOGUE" | "NO_MODEL_CALL";
  clarification: boolean;
  candidate_count: number | null;
  model_calls: number;
  model_ms: number | null;
  librarian_ms: number | null;
  total_ms: number;
  failure_diagnostic?: NuknukFailureDiagnostic | null;
  failure_stage: "INTERPRETATION" | "EVALUATION" | "RESPONSE_BUILD" | "IDEMPOTENCY" | "LEARNING" | "FINAL_OUTPUT" | null;
}

export interface NuknukActivityOverview {
  checkedAt: string;
  totals: {
    requests: number;
    matches: number;
    provisional: number;
    clarifications: number;
    errors: number;
    medianMs: number | null;
    p95Ms: number | null;
  };
  recent: NuknukActivityRow[];
}

/** Browser-safe decoder: no exception body or unknown properties enter Admin UI/export. */
export function parseNuknukFailureDiagnostic(value: unknown): NuknukFailureDiagnostic | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const d = value as Record<string, unknown>;
  if (d.version !== 1 || !["TRANSPORT","MODEL_OUTPUT","CONTRACT","SEMANTIC","UNSUPPORTED","OVERLOAD","TIMEOUT","SEARCH_DATA","INTERNAL"].includes(String(d.category))
    || typeof d.reason !== "string" || !/^[a-z][a-z0-9_]{0,95}$/.test(d.reason)
    || typeof d.code !== "string" || !/^[A-Z][A-Z_]{1,79}$/.test(d.code)
    || typeof d.referenceId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(d.referenceId)
    || d.providerStatus !== null && (typeof d.providerStatus !== "number" || !Number.isInteger(d.providerStatus) || d.providerStatus < 400 || d.providerStatus > 599)
    || d.model !== null && (typeof d.model !== "string" || !/^[A-Za-z0-9_.:-]{1,128}$/.test(d.model))
    || d.profile !== "r10" && d.profile !== "r12"
    || d.weightsHash !== null && (typeof d.weightsHash !== "string" || !/^[a-f0-9]{64}$/.test(d.weightsHash))) return null;
  return { version: 1, category: d.category as NuknukFailureDiagnostic["category"], reason: d.reason, code: d.code,
    referenceId: d.referenceId, providerStatus: d.providerStatus as number | null, model: d.model as string | null,
    profile: d.profile, weightsHash: d.weightsHash as string | null,
    location: typeof d.location === "string" && /^[$][.a-zA-Z0-9_\[\]]{0,299}$/.test(d.location) ? d.location : null };
}
