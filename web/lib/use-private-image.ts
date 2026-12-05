"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {supabase} from "@/lib/supabase/client";
import {privateMediaAccess} from "./media-access";
import {protectedMediaReference,protectedMediaUrl,type ProtectedMediaBucket} from "../../packages/shared/src/protected-media";
/** Public images use the public transport; a failed private preview may use the real session. */
export function usePrivateImage(src:string|null,defaultBucket:ProtectedMediaBucket="spot-photos"){
 const reference=protectedMediaReference(src,process.env.NEXT_PUBLIC_SUPABASE_URL!,defaultBucket);
 const publicSrc=reference?protectedMediaUrl(reference,process.env.NEXT_PUBLIC_SUPABASE_URL!):src;
 const [state,setState]=useState<{source:string|null;url:string|null;failed:boolean}>({source:src,url:null,failed:false});
 const viewer=useRef<string|null|undefined>(undefined);
 const generation=useRef(0);const pending=useRef(false);const lastAttempt=useRef(0);
 useEffect(()=>{generation.current++;pending.current=false;lastAttempt.current=0;setState({source:src,url:null,failed:false});},[src]);
 useEffect(()=>{
  let active=true;
  const {data}=supabase.auth.onAuthStateChange((event,session)=>{
   if(!active)return;
   const next=session?.user.id??null;
   const changed=viewer.current!==undefined&&viewer.current!==next;
   viewer.current=next;
   if(changed||event==='SIGNED_OUT'||(event==='TOKEN_REFRESHED'&&!pending.current)){
    generation.current++;pending.current=false;lastAttempt.current=0;
    setState({source:src,url:null,failed:false});
   }
  });
  return ()=>{active=false;generation.current++;data.subscription.unsubscribe();};
 },[src]);
 const fail=useCallback(async()=>{
  if(!src||pending.current)return;
  const reference=protectedMediaReference(src,process.env.NEXT_PUBLIC_SUPABASE_URL!,defaultBucket);
  if(!reference||Date.now()-lastAttempt.current<10000){setState({source:src,url:null,failed:true});return;}
  pending.current=true;lastAttempt.current=Date.now();const version=generation.current;
  try{const urls=await privateMediaAccess([{value:src,defaultBucket}]);if(version===generation.current)setState({source:src,url:urls.get(src)??null,failed:!urls.get(src)});}
  catch{if(version===generation.current)setState({source:src,url:null,failed:true});}
  finally{if(version===generation.current)pending.current=false;}
 },[src,defaultBucket]);
 return {src:state.source===src?state.url??publicSrc:publicSrc,failed:state.source===src&&state.failed,onError:()=>{void fail();}};
}
