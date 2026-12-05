import { supabase, supabaseRuntimeUrl } from "./supabase";
import { protectedMediaReference, protectedMediaDisplayUrl, validatePrivateMediaBatch, PRIVATE_MEDIA_BATCH_LIMIT, type PrivateMediaRequest, type ProtectedMediaBucket } from "../../packages/shared/src/protected-media";

/** Display transport only. Persisted evidence remains the canonical original reference. */
export function protectedImageUrl(value:string|null|undefined,defaultBucket?:ProtectedMediaBucket):string|null {
  return protectedMediaDisplayUrl(value,supabaseRuntimeUrl,defaultBucket);
}
/** View grants are transient transport and must not enter a moderation snapshot. */
export function originalMediaReference(value:string):string {
  return protectedMediaReference(value,supabaseRuntimeUrl)?.original??value;
}
export function publicUrlFor(path: string) { return protectedImageUrl(path,"spot-photos"); }

export async function privateMediaAccess(references: readonly PrivateMediaRequest[]): Promise<ReadonlyMap<string,string|null>> {
  const urls = new Map<string,string|null>();
  if (!references.length) return urls;
  const before = await supabase.auth.getSession();
  const session = before.data.session;
  if (before.error || !session?.user.id || !session.access_token) throw new Error("Bitte melde dich erneut an, um die Fotos zu sehen.");
  const token = session.access_token;
  const subject = session.user.id;
  for (let offset=0;offset<references.length;offset+=PRIVATE_MEDIA_BATCH_LIMIT) {
    const batch=references.slice(offset,offset+PRIVATE_MEDIA_BATCH_LIMIT);
    const result=await supabase.functions.invoke("content-media",{
      headers:{Authorization:`Bearer ${token}`},body:{references:batch}
    });
    if(result.error)throw new Error("Die Fotos konnten gerade nicht geladen werden.");
    const verified=validatePrivateMediaBatch(result.data,batch,supabaseRuntimeUrl);
    for(const [value,url] of verified)urls.set(value,url);
  }
  const after=await supabase.auth.getSession();
  if(after.error || after.data.session?.user.id!==subject || after.data.session?.access_token!==token) {
    throw new Error("Deine Anmeldung hat sich geändert. Lade die Fotos erneut.");
  }
  return urls;
}
