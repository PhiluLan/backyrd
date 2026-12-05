import { resolveSafetyImages } from "../../supabase/functions/_shared/safety/moment-media";
import { supabase } from "./supabaseClient";

/** Use the same source-bound resolver as the safety workers. Never embed arbitrary image URLs. */
export async function resolveAdminSafetyMedia(content: Record<string, unknown>): Promise<string[]> {
  const refs = Array.isArray(content.image_urls) ? content.image_urls : [];
  if (refs.length > 20 || refs.some(value => typeof value !== "string")) throw Error("media_unavailable");
  const value = (key: string) => typeof content[key] === "string" ? content[key] as string : "";
  const source = { entityType: value("entity_type"), entityId: value("entity_id"), actorId: value("actor_user_id"),
    reviewId: value("source_review_id") || null, storageOrigin: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "" };
  const result: string[] = [];
  for (let offset = 0; offset < refs.length; offset += 4) {
    result.push(...await resolveSafetyImages(refs.slice(offset, offset + 4) as string[], source, async (bucket, path, expires) => {
      const signed = await supabase.storage.from(bucket).createSignedUrl(path, expires);
      if (signed.error || !signed.data?.signedUrl) throw Error("media_unavailable");
      return signed.data.signedUrl;
    }));
  }
  return result;
}
