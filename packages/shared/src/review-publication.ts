/** Presentation of server-owned visibility; clients never classify or enforce. */
export type ReviewPublicationState = "PUBLISHED" | "PENDING_REVIEW" | "REMOVED" | "UNKNOWN";
export type ReviewPublication = { status: ReviewPublicationState; reason: "POSSIBLE_PERSONAL_ABUSE" | "MODERATION_REVIEW" | null };
export const UNKNOWN_REVIEW_PUBLICATION: ReviewPublication = { status: "UNKNOWN", reason: null };
export function parseReviewPublication(value: unknown, reviewId: string): ReviewPublication {
  if (!value || typeof value !== "object") return UNKNOWN_REVIEW_PUBLICATION;
  const row = value as Record<string, unknown>;
  if (row.reviewId !== reviewId || !["PUBLISHED", "PENDING_REVIEW", "REMOVED", "UNKNOWN"].includes(String(row.status))) return UNKNOWN_REVIEW_PUBLICATION;
  if (row.reason !== null && row.reason !== "POSSIBLE_PERSONAL_ABUSE" && row.reason !== "MODERATION_REVIEW") return UNKNOWN_REVIEW_PUBLICATION;
  return { status: row.status as ReviewPublicationState, reason: row.reason };
}
export function reviewPublicationCopy(value: ReviewPublication) {
  switch (value.status) {
    case "PUBLISHED": return { title: "Dein Moment ist geteilt.", body: "Danke für deinen Eindruck. Auf der Ortsseite kommen Momente und Moods zusammen.", action: "Zum Ort" };
    case "PENDING_REVIEW": return { title: "Dein Beitrag wird geprüft.", body: `${value.reason === "POSSIBLE_PERSONAL_ABUSE" ? "Unsere automatische Vorprüfung hat eine möglicherweise persönlich beleidigende Formulierung erkannt. " : "Dein Beitrag wurde zur Moderation zurückgehalten. "}Er ist gespeichert, aber noch nicht öffentlich. Unser Team prüft ihn. Den Stand und die Entscheidung findest du im Safety Center. Du musst ihn nicht noch einmal senden.`, action: "Prüfung ansehen" };
    case "REMOVED": return { title: "Dein Beitrag ist nicht öffentlich.", body: "Der Beitrag wurde durch die Moderation entfernt. Die Begründung und deine Möglichkeit zum Einspruch findest du im Safety Center.", action: "Entscheidung ansehen" };
    default: return { title: "Dein Beitrag ist gespeichert.", body: "Ob dein Beitrag bereits öffentlich sichtbar ist, konnten wir gerade nicht prüfen. Bitte sende ihn nicht noch einmal. Im Safety Center findest du Hinweise zu einer möglichen Moderationsprüfung.", action: "Safety Center öffnen" };
  }
}
