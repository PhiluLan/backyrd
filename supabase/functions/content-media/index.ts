import { createClient } from "npm:@supabase/supabase-js@2.112.4";
import { protectedMediaHandler } from "../_shared/protected-media-handler.ts";
import { safetyBackendFetch } from "../_shared/safety/transport.ts";
import { boundedSafetyImage } from "../_shared/safety/moment-media.ts";
import { createMediaCapabilityCodec } from "../_shared/media-capability.ts";
import { protectedMediaUrl, PROTECTED_MEDIA_MAX_BYTES } from "../../../packages/shared/src/protected-media.ts";

Deno.serve(async request => {
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), publicKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !key || !publicKey) return new Response(JSON.stringify({ error: "media_configuration_unavailable" }), { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  const client = (token: string | null) => createClient(url, publicKey, { global: { fetch: safetyBackendFetch, headers: token ? { Authorization: `Bearer ${token}` } : {} }, auth: { persistSession: false, autoRefreshToken: false } });
  const capabilities = createMediaCapabilityCodec(key,url);
  const service=createClient(url,key,{global:{fetch:safetyBackendFetch},auth:{persistSession:false,autoRefreshToken:false}});
  const consume=async(scope:string,bucket:string,window:number,limit:number,weight=1)=>{
    const result=await service.rpc("backyrd_consume_public_spot_photo_rate_limit_v2",{p_scope:scope,p_bucket_key:bucket,p_window_seconds:window,p_limit:limit,p_weight:weight});
    if(result.error)throw Error("media_budget_unavailable");return result.data===true;
  };

  return protectedMediaHandler({
    storageUrl: url,
    rateLimit:async request=>{
      const candidate=request.headers.get("cf-connecting-ip")?.trim()||request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()||"unknown";
      const ip=/^[0-9a-f:.]{3,64}$/i.test(candidate)?candidate:"unknown";
      const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
      const signed=await crypto.subtle.sign("HMAC",material,new TextEncoder().encode(`media-ip:${new Date().toISOString().slice(0,10)}:${ip}`));
      const ipKey=Array.from(new Uint8Array(signed),byte=>byte.toString(16).padStart(2,"0")).join("");
      return await consume("media-ip-minute",ipKey,60,120)&&await consume("media-global-hour","all",3600,4000);
    },
    authenticate: async token => { const result = await client(token).auth.getUser(token); return !result.error && Boolean(result.data.user?.id); },
    readable: async (reference, token) => {
      const result = await client(token).rpc("safety_media_is_readable_v1", { p_bucket: reference.bucket, p_path: reference.path });
      if (result.error) throw Error("media_authorization_unavailable");
      return result.data === true;
    },
    download: async reference => {
      const encoded = reference.path.split("/").map(encodeURIComponent).join("/");
      const response = await fetch(`${url}/storage/v1/object/authenticated/${reference.bucket}/${encoded}`, { headers: { Authorization: `Bearer ${key}`, apikey: key }, redirect: "error", signal: AbortSignal.timeout(12000) });
      const bytes = await boundedSafetyImage(response, PROTECTED_MEDIA_MAX_BYTES);
      // Ceil to MiB bounds served bytes to at most 2 GiB per rolling day.
      if(!await consume("media-mib-day","all",86400,2048,Math.max(1,Math.ceil(bytes.byteLength/(1024*1024)))))throw Error("media_rate_limited");
      return { bytes, contentType: response.headers.get("content-type")?.toLowerCase().split(";")[0].trim() ?? "" };
    },
    mint: async (reference, token, expires) => `${protectedMediaUrl(reference,url)}&cap=${await capabilities.seal(reference,token,expires)}`,
    openCapability: capabilities.open,

  })(request);
});
