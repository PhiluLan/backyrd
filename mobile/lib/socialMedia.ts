import { supabase, supabaseRuntimeUrl } from "./supabase";
import { privateMediaAccess } from "./storage";
import { protectedMediaReference, PRIVATE_MEDIA_TTL_SECONDS, type PrivateMediaRequest } from "../../packages/shared/src/protected-media";

type MediaRow = { storage_path?: string | null; public_url?: string | null; access_status?: "AVAILABLE" | "UNAVAILABLE" };
type FeedPost = { media?: MediaRow[] | null };
type CacheEntry = { url: string; expiresAt: number };
const mediaCache=new Map<string,CacheEntry>();
let cacheSubject:string|null=null;
let cacheGeneration=0;
const reset=()=>{mediaCache.clear();cacheGeneration++;};
// Do not retain a previous account's private media across sign-out/account change.
supabase.auth.onAuthStateChange((event,session)=>{
  const subject=session?.user.id??null;
  if(subject!==cacheSubject||event==="SIGNED_OUT")reset();
  else if(event==="TOKEN_REFRESHED")mediaCache.clear();
  cacheSubject=subject;
});
const referenceValue=(item:MediaRow)=>item.storage_path?.trim()||item.public_url?.trim()||null;
function mapMedia<T extends FeedPost>(posts:T[],urls:ReadonlyMap<string,string|null>):T[]{
  return posts.map(post=>({...post,media:(post.media??[]).map(item=>({...item,public_url:urls.get(referenceValue(item)??"")??null,access_status:urls.get(referenceValue(item)??"")?"AVAILABLE":"UNAVAILABLE"}))}));
}
export async function hydrateSocialMediaSignedUrls<T extends FeedPost>(posts:T[]):Promise<T[]> {
  const session=await supabase.auth.getSession();
  const subject=session.data.session?.user.id??null;
  if(subject!==cacheSubject){reset();cacheSubject=subject;}
  if(session.error||!subject)return mapMedia(posts,new Map());
  const generation=cacheGeneration;
  const values=Array.from(new Set(posts.flatMap(post=>(post.media??[]).map(referenceValue).filter((value):value is string=>Boolean(value)))));
  const known=values.filter(value=>Boolean(protectedMediaReference(value,supabaseRuntimeUrl,"social-post-media")));
  // Capabilities may be cached; permission is revalidated whenever the feed reloads.
  if(known.length){
    const requests:PrivateMediaRequest[]=known.map(value=>({value,defaultBucket:"social-post-media"}));
    let urls:ReadonlyMap<string,string|null>;
    try { urls=await privateMediaAccess(requests); } catch { return mapMedia(posts,new Map()); }
    const current=await supabase.auth.getSession();
    if(current.error||current.data.session?.user.id!==subject||generation!==cacheGeneration)return mapMedia(posts,new Map());
    for(const [value,url]of urls){
      if(!url){mediaCache.delete(value);continue;}
      const cached=mediaCache.get(value);
      if(!cached||cached.expiresAt<=Date.now()+60000)mediaCache.set(value,{url,expiresAt:Date.now()+PRIVATE_MEDIA_TTL_SECONDS*1000});
    }
  }
  const urls=new Map(known.map(value=>[value,mediaCache.get(value)?.url??null]));
  // Unsupported external/orphan references stay text-only instead of being fetched blindly.
  return mapMedia(posts,urls);
}
