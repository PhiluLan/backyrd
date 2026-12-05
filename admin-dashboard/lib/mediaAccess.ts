import {supabase} from './supabaseClient';
import {PRIVATE_MEDIA_BATCH_LIMIT,validatePrivateMediaBatch,type PrivateMediaRequest} from '../../packages/shared/src/protected-media';

/** Grants stay in memory and are discarded when the captured session changes. */
export async function privateMediaAccess(references:readonly PrivateMediaRequest[]):Promise<ReadonlyMap<string,string|null>>{
 const urls=new Map<string,string|null>();if(!references.length)return urls;
 const origin=process.env.NEXT_PUBLIC_SUPABASE_URL!;
 const before=await supabase.auth.getSession();const session=before.data.session;
 if(before.error||!session?.user.id||!session.access_token)throw Error('Bitte melde dich erneut an, um die Fotos zu sehen.');
 const token=session.access_token,subject=session.user.id;
 for(let offset=0;offset<references.length;offset+=PRIVATE_MEDIA_BATCH_LIMIT){
  const batch=references.slice(offset,offset+PRIVATE_MEDIA_BATCH_LIMIT);
  const result=await supabase.functions.invoke('content-media',{headers:{Authorization:`Bearer ${token}`},body:{references:batch}});
  if(result.error)throw Error('Die Fotos konnten gerade nicht geladen werden.');
  for(const [value,url]of validatePrivateMediaBatch(result.data,batch,origin))urls.set(value,url);
 }
 const after=await supabase.auth.getSession();
 if(after.error||after.data.session?.user.id!==subject||after.data.session?.access_token!==token)throw Error('Deine Anmeldung hat sich geändert. Lade die Fotos erneut.');
 return urls;
}
