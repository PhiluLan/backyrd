import {safetyStorageReference} from './moment-media.ts';
import {protectedMediaReference} from '../../../../packages/shared/src/protected-media.ts';

type Source = Parameters<typeof safetyStorageReference>[1];
export type MediaSnapshot = {contentItemId:string;contentHash:string};
type Reference = ReturnType<typeof safetyStorageReference>;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Only a current, database-proven historical Review binding can extend the normal resolver. */
export async function sourceSafetyStorageReference(
 value:string, source:Source, snapshot:MediaSnapshot,
 loadLegacy:()=>Promise<unknown>,
):Promise<Reference>{
 try{return safetyStorageReference(value,source);}catch(error){
  if(source.entityType!=='review'||!uuid.test(source.entityId)||!uuid.test(snapshot.contentItemId)||!/^[a-f0-9]{64}$/.test(snapshot.contentHash))throw error;
  const evidence=await loadLegacy();
  if(!evidence||typeof evidence!=='object'||!('entityType'in evidence)||evidence.entityType!==source.entityType
   ||!('entityId'in evidence)||evidence.entityId!==source.entityId||!('contentHash'in evidence)||evidence.contentHash!==snapshot.contentHash
   ||!('bindings'in evidence)||!Array.isArray(evidence.bindings)||evidence.bindings.length>20)throw Error('legacy_media_evidence_invalid');
  const matches=evidence.bindings.filter((b:unknown)=>Boolean(b&&typeof b==='object'&&'original'in b&&b.original===value));
  if(matches.length!==1)throw Error('legacy_media_evidence_missing');
  const binding:unknown=matches[0];
  if(!binding||typeof binding!=='object'||!('bucket'in binding)||binding.bucket!=='spot-photos'||!('path'in binding)||typeof binding.path!=='string')throw Error('legacy_media_evidence_invalid');
  const reference=protectedMediaReference(value,source.storageOrigin,'spot-photos');
  if(!reference||reference.bucket!==binding.bucket||reference.path!==binding.path)throw Error('legacy_media_evidence_invalid');
  return {bucket:reference.bucket,path:reference.path};
 }
}

export async function resolveSourceSafetyImages(
 values:readonly string[],source:Source,snapshot:MediaSnapshot,
 loadLegacy:()=>Promise<unknown>,sign:(bucket:string,path:string,expires:number)=>Promise<string>,
):Promise<string[]>{
 let proof:Promise<unknown>|undefined;
 const load=()=>proof??=(async()=>await loadLegacy())();
 const references=await Promise.all(values.slice(0,4).map(value=>sourceSafetyStorageReference(value,source,snapshot,load)));
 return await Promise.all(references.map(async reference=>{
  const signed=await sign(reference.bucket,reference.path,300);
  if(new URL(signed).origin!==new URL(source.storageOrigin).origin)throw Error('untrusted_signed_media_origin');
  return signed;
 }));
}
