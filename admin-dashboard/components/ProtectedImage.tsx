"use client";
import {useEffect,useRef,useState,type ImgHTMLAttributes} from "react";
import {supabase} from "@/lib/supabaseClient";
import {protectedMediaDisplayUrl,protectedMediaReference,protectedMediaUrl,validatePrivateMediaBatch,type ProtectedMediaBucket} from "../../packages/shared/src/protected-media";

type Props=Omit<ImgHTMLAttributes<HTMLImageElement>,"src">&{src?:string|null;bucket?:ProtectedMediaBucket};
/** Local drafts stay local. Private previews use the current authorized Admin session. */
export function ProtectedImage({src,bucket="spot-photos",alt="",onError,...props}:Props){
 const origin=process.env.NEXT_PUBLIC_SUPABASE_URL!;
 const local=Boolean(src?.startsWith('blob:'));
 const reference=protectedMediaReference(src,origin,bucket);
 const publicUrl=local?src:reference?protectedMediaUrl(reference,origin):protectedMediaDisplayUrl(src,origin,bucket);
 const [access,setAccess]=useState<{source:string|null|undefined;url:string|null;failed:boolean}>({source:src,url:null,failed:false});
 const generation=useRef(0),pending=useRef(false),attempted=useRef(false);
 const viewer=useRef<string|null|undefined>(undefined);
 useEffect(()=>{
  const reset=()=>{generation.current++;pending.current=false;attempted.current=false;setAccess({source:src,url:null,failed:false});};
  reset();let active=true;
  const {data}=supabase.auth.onAuthStateChange((event,session)=>{
   if(!active)return;
   const next=session?.user.id??null;
   const changed=viewer.current!==undefined&&viewer.current!==next;
   viewer.current=next;
   if(changed||event==='SIGNED_OUT'||(event==='TOKEN_REFRESHED'&&!pending.current))reset();
  });
  return ()=>{active=false;generation.current++;data.subscription.unsubscribe();};
 },[src,bucket]);
 const fail=async()=>{
  if(pending.current)return;
  if(!src||attempted.current||!protectedMediaReference(src,origin,bucket)){setAccess({source:src,url:null,failed:true});return;}
  attempted.current=true;pending.current=true;const version=generation.current;
  try{
   const before=await supabase.auth.getSession();const session=before.data.session;
   if(before.error||!session?.access_token)throw Error('session_unavailable');
   const batch=[{value:src,defaultBucket:bucket}];
   const result=await supabase.functions.invoke('content-media',{headers:{Authorization:`Bearer ${session.access_token}`},body:{references:batch}});
   if(result.error)throw Error('media_unavailable');
   const url=validatePrivateMediaBatch(result.data,batch,origin).get(src)??null;
   const after=await supabase.auth.getSession();
   if(after.error||after.data.session?.user.id!==session.user.id||after.data.session?.access_token!==session.access_token)throw Error('session_changed');
   if(version===generation.current)setAccess({source:src,url,failed:!url});
  }catch{if(version===generation.current)setAccess({source:src,url:null,failed:true});}
  finally{if(version===generation.current)pending.current=false;}
 };
 const current=access.source===src?access:null;
 if(!publicUrl||current?.failed)return <span role="img" aria-label={alt?`${alt} – Bild nicht verfügbar`:"Bild nicht verfügbar"} className={props.className} style={props.style}>Bild nicht verfügbar</span>;
 return <img {...props} alt={alt} src={current?.url??publicUrl} referrerPolicy="no-referrer" onError={event=>{onError?.(event);void fail();}}/>;
}
