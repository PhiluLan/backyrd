import { supabase } from "@/lib/supabaseClient";
export type ContentKind = "moment" | "review";
export type AdminMoment = {
  id: string; caption: string | null; status: string; visibility: string;
  creator_name: string; spot_name: string | null; created_at: string;
  media: { url: string | null; type: string }[];
};
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
export function contentRemovalError(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(record(cause).message ?? "");
  if (message.includes("admin_required") || message.includes("permission denied")) return "Dir fehlt die Admin-Berechtigung für diese Aktion.";
  if (message.includes("content_not_found")) return "Der Inhalt ist nicht mehr vorhanden. Aktualisiere die Übersicht.";
  if (message.includes("removal_reason_required")) return "Gib bitte einen Löschgrund mit 10 bis 2000 Zeichen ein.";
  return "Die Löschung konnte nicht bestätigt werden. Deine Angaben bleiben erhalten. Versuche es erneut oder aktualisiere die Übersicht.";
}
export async function removeCommunityContent(kind: ContentKind, id: string, reason: string): Promise<void> {
  const { data, error } = await supabase.rpc("admin_remove_community_content_v1", { p_kind: kind, p_id: id, p_reason: reason.trim() });
  if (error) throw error;
  const row = record(data);
  if (row.ok !== true || row.kind !== kind || row.id !== id || row.status !== "removed" || !(typeof row.audit_id === "number" && Number.isSafeInteger(row.audit_id) && row.audit_id > 0 || typeof row.audit_id === "string" && /^[1-9][0-9]*$/.test(row.audit_id))) throw Error("removal_not_confirmed");
}
export async function getAdminMoments(query: string, status: string, offset: number, signal: AbortSignal) {
  const { data, error } = await supabase.rpc("admin_moment_content_list_v1", { p_query: query.trim(), p_status: status, p_offset: offset, p_limit: 20 }).abortSignal(signal);
  if (error) throw error;
  const row = record(data);
  if (!Array.isArray(row.items) || typeof row.total !== "number" || !Number.isSafeInteger(row.total) || row.total < 0) throw Error("invalid_content_response");
  const items: AdminMoment[] = row.items.map((value: unknown) => {
    const item = record(value);
    if (typeof item.id !== "string" || typeof item.status !== "string" || typeof item.creator_name !== "string" || typeof item.created_at !== "string" || typeof item.visibility !== "string" || !Array.isArray(item.media)) throw Error("invalid_content_response");
    return { id: item.id, status: item.status, creator_name: item.creator_name, created_at: item.created_at, visibility: item.visibility,
      caption: typeof item.caption === "string" ? item.caption : null, spot_name: typeof item.spot_name === "string" ? item.spot_name : null,
      media: item.media.map((value: unknown) => { const media = record(value); if (typeof media.type !== "string") throw Error("invalid_content_response"); return { type: media.type, url: typeof media.url === "string" ? media.url : null }; }) };
  });
  return { items, total: row.total };
}
