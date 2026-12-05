import {sourceSafetyStorageReference} from '../../supabase/functions/_shared/safety/source-media';
import {PROTECTED_MEDIA_BUCKETS,protectedMediaUrl} from '../../packages/shared/src/protected-media';
import {privateMediaAccess} from './mediaAccess';
import {supabase} from './supabaseClient';

/** Share the workers' strict source resolver; never mint client Storage URLs. */
export async function resolveAdminSafetyMedia(content:Record<string,unknown>):Promise<string[]>{
 const raw:unknown[]=Array.isArray(content.image_urls)?content.image_urls:[];
 const refs=raw.filter((value):value is string=>typeof value==='string');
 if(raw.length>20||refs.length!==raw.length)throw Error('media_unavailable');
 const value=(key:string)=>typeof content[key]==='string'?content[key] as string:'';
 const source={entityType:value('entity_type'),entityId:value('entity_id'),actorId:value('actor_user_id'),reviewId:value('source_review_id')||null,storageOrigin:process.env.NEXT_PUBLIC_SUPABASE_URL??''};
 const snapshot={contentItemId:value('id'),contentHash:value('content_hash')};
 let proof:Promise<unknown>|undefined;
 const loadLegacy=()=>proof??=(async()=>{
  const response=await supabase.rpc('safety_legacy_media_evidence_v1',{p_content_item_id:snapshot.contentItemId,p_expected_hash:snapshot.contentHash});
  if(response.error)throw Error('media_unavailable');return response.data;
 })();
 const transports:string[]=[];
 for(const original of refs){
  const reference=await sourceSafetyStorageReference(original,source,snapshot,loadLegacy);
  const bucket=PROTECTED_MEDIA_BUCKETS.find(bucket=>bucket===reference.bucket);
  if(!bucket)throw Error('media_unavailable');
  transports.push(protectedMediaUrl({bucket,path:reference.path,original},source.storageOrigin));
 }
 const grants=await privateMediaAccess(transports.map(value=>({value})));
 return transports.map(value=>{const grant=grants.get(value);if(!grant)throw Error('media_unavailable');return grant;});
}
