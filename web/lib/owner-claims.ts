import { supabase } from "@/lib/supabase/client";
import { requireOwnerSession } from "./owner-api";

export type OwnerClaimStatus = "pending" | "approved" | "rejected" | "revoked";
export type OwnerClaim = {
  spotId: string;
  name: string;
  city: string | null;
  status: OwnerClaimStatus;
  submittedAt: string | null;
  emailVerifiedAt: string | null;
  reason: string | null;
};
export const OWNER_SUPPORT =
  "mailto:hello@backyrd.ch?subject=Hilfe%20zu%20meinem%20Spot";
export const claimLabels: Record<OwnerClaimStatus, string> = {
  pending: "In Prüfung",
  approved: "Freigegeben",
  rejected: "Nicht freigegeben",
  revoked: "Zugang beendet",
};
export const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
export function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}
export function ownerClaimError(cause: unknown): string {
  const row = record(cause),
    message =
      cause instanceof Error
        ? cause.message
        : String(row.message ?? row.error ?? "");
  if (message.includes("public_email_domain_not_allowed"))
    return "Nutze bitte eine offizielle E-Mail-Adresse deines Betriebs. Hast du keine? Schreib uns – wir helfen bei der Prüfung.";
  if (message.includes("business_domain_does_not_match_spot_name"))
    return "Die E-Mail-Adresse lässt sich diesem Spot nicht eindeutig zuordnen. Prüfe sie oder melde dich bei uns.";
  if (message.includes("invalid_code"))
    return "Der Code stimmt noch nicht. Prüfe die sechs Ziffern aus deiner E-Mail.";
  if (message.includes("verification_expired"))
    return "Dein Code ist abgelaufen. Fordere einen neuen an.";
  if (message.includes("too_many_attempts") || message.includes("rate_limited"))
    return "Das waren gerade zu viele Versuche. Warte etwas und versuche es erneut.";
  if (message.includes("verification_not_found"))
    return "Fordere bitte zuerst einen neuen Code für diese E-Mail-Adresse an.";
  if (message.includes("authenticated") || message.includes("session"))
    return "Bitte melde dich erneut an. Deine Anfrage wurde nicht bestätigt.";
  return "Das hat gerade nicht geklappt. Deine Eingaben bleiben erhalten. Versuche es noch einmal.";
}
export async function getOwnerClaims() {
  const session = await requireOwnerSession();
  if (!session) throw Error("authentication_required");
  // Existing own-row RLS remains authoritative; the explicit user filter also keeps
  // an Admin visiting their personal Owner area scoped to their own requests.
  const { data, error, count } = await supabase
    .from("spot_claims")
    .select(
      "spot_id,status,submitted_at,created_at,email_verified_at,rejection_reason,spots!spot_claims_spot_id_fkey(name,city)",
      { count: "exact" },
    )
    .eq("user_id", session.user.id)
    .order("created_at", { ascending: false })
    .range(0, 99);
  if (error) throw error;
  if (!Array.isArray(data)) throw Error("invalid_claim_response");
  const claims: OwnerClaim[] = data.map((value) => {
    const row = record(value),
      spot = record(Array.isArray(row.spots) ? row.spots[0] : row.spots);
    if (
      typeof row.spot_id !== "string" ||
      !uuid.test(row.spot_id) ||
      typeof row.status !== "string" ||
      !Object.hasOwn(claimLabels, row.status)
    )
      throw Error("invalid_claim_response");
    return {
      spotId: row.spot_id,
      name: text(spot.name) ?? "Dein angefragter Spot",
      city: text(spot.city),
      status: row.status as OwnerClaimStatus,
      submittedAt: text(row.submitted_at) ?? text(row.created_at),
      emailVerifiedAt: text(row.email_verified_at),
      reason: text(row.rejection_reason),
    };
  });
  return { claims, total: count ?? claims.length };
}
export async function findClaimableSpots(query: string, signal: AbortSignal) {
  const term = query
    .trim()
    .slice(0, 120)
    .replace(/[\\%_]/g, "\\$&");
  if (term.length < 2) return [];
  const { data, error } = await supabase
    .from("spots")
    .select("id,name,city,address")
    .eq("status", "approved")
    .ilike("name", `%${term}%`)
    .order("name")
    .limit(20)
    .abortSignal(signal);
  if (error) throw error;
  if (!Array.isArray(data)) throw Error("invalid_spot_response");
  return data.map((value) => {
    const row = record(value);
    if (
      typeof row.id !== "string" ||
      !uuid.test(row.id) ||
      typeof row.name !== "string"
    )
      throw Error("invalid_spot_response");
    return {
      id: row.id,
      name: row.name,
      city: text(row.city),
      address: text(row.address),
    };
  });
}
