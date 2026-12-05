type ErrorLike = {
  message?: unknown;
  details?: unknown;
  hint?: unknown;
  code?: unknown;
};

/**
 * Keeps technical provider/RPC errors out of user-facing copy while retaining
 * deterministic code inspection for existing safety and authorization flows.
 */
export function technicalErrorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (!error || typeof error !== "object") return "";
  const value = error as ErrorLike;
  return [value.code, value.message, value.details, value.hint]
    .filter((part): part is string => typeof part === "string")
    .join(" ");
}

export function hasTechnicalError(error: unknown, marker: string): boolean {
  return technicalErrorText(error).includes(marker);
}

export type DecisionFailureRecovery = { message: string; action: "RETRY" | "EDIT"; label: string };

/** Exact machine codes only. Exception text is never presented as copy. */
export function decisionFailureRecovery(error: unknown): DecisionFailureRecovery | null {
  const codes = new Set<string>();
  const visited = new Set<unknown>();
  let current = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object" && !visited.has(current); depth++) {
    visited.add(current);
    const value = current as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown };
    if (typeof value.code === "string") codes.add(value.code);
    if (current instanceof Error) codes.add(current.message);
    if (value.name === "FunctionsFetchError") codes.add("decision_network_unavailable");
    current = value.cause;
  }
  const retry = (message: string): DecisionFailureRecovery => ({ message, action: "RETRY", label: "Noch einmal versuchen" });
  if (["decision_nuknuk_unresolved", "decision_nuknuk_output_invalid", "decision_nuknuk_meaning_invalid"].some(code => codes.has(code))) return retry("Da hat sich NukNuk kurz verheddert. Probieren wir’s noch einmal?");
  if (codes.has("decision_unsupported_capability")) return { message: "Eine wichtige Bedingung können wir mit unseren Spotdaten noch nicht prüfen. Möchtest du deinen Wunsch anpassen?", action: "EDIT", label: "Wunsch anpassen" };
  if (codes.has("decision_nuknuk_busy") || codes.has("decision_rate_limited")) return retry("Bei NukNuk ist gerade viel los. Warte einen Moment und versuch es noch einmal.");
  if (codes.has("decision_request_timeout") || codes.has("decision_request_transport_timeout")) return retry("NukNuk braucht gerade zu lange. Dein Wunsch bleibt hier – probieren wir’s noch einmal?");
  if (codes.has("decision_request_recovery_unavailable")) return retry("Ich konnte dein Ergebnis noch nicht zurückholen. Dein Wunsch bleibt hier – versuchen wir’s noch einmal?");
  if (codes.has("decision_network_unavailable")) return retry("Die Verbindung ist gerade weg. Prüfe dein Netz und versuch es noch einmal.");
  if (codes.has("decision_service_unavailable") || codes.has("decision_single_route_unavailable")) return retry("Bei der Suche hat’s gerade gehakt. Dein Wunsch bleibt hier – versuchen wir’s noch einmal?");
  return null;
}

export function userFacingError(
  error: unknown,
  fallback = "Das hat gerade nicht geklappt. Bitte versuche es noch einmal.",
): string {
  const decision = decisionFailureRecovery(error);
  if (decision) return decision.message;
  const technical = technicalErrorText(error).toLowerCase();
  if (technical.includes("decision_session_timeout")) {
    return "Deine Anmeldung konnte nicht rechtzeitig erneuert werden. Schließe Backyrd vollständig und öffne es erneut.";
  }
  if (technical.includes("review_same_day_limit")) {
    return "Du hast diesen Ort heute bereits bewertet.";
  }
  if (/network|fetch|offline|timeout|timed out|internet|connection/.test(technical)) {
    return "Backyrd konnte keine Verbindung herstellen. Prüfe dein Netz und versuche es noch einmal.";
  }
  return fallback;
}
