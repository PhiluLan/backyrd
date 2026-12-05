import type { ProtectedMediaReference } from "../../../packages/shared/src/protected-media.ts";
import { PRIVATE_MEDIA_TTL_SECONDS } from "../../../packages/shared/src/protected-media.ts";

const audience = "backyrd.media-viewer-capability@1.0";
const encoder = new TextEncoder();
function encode(bytes: Uint8Array): string {
  let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
function decode(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 8192 || value.length % 4 === 1) return null;
  try { const bytes = Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")), char => char.charCodeAt(0)); return encode(bytes) === value ? bytes : null; } catch { return null; }
}
/** The URL carries only a scoped, encrypted capability, never the caller's raw JWT.
 * Every GET still verifies that session and rechecks the source using its real JWT.
 */
export function createMediaCapabilityCodec(secret: string, storageUrl: string, now = () => Math.floor(Date.now()/1000)) {
  if (secret.length < 32) throw Error("media_capability_configuration_missing");
  const origin = new URL(storageUrl).origin;
  let key: Promise<CryptoKey> | undefined;
  const getKey = () => key ??= (async () => {
    const material = await crypto.subtle.importKey("raw",encoder.encode(secret),"HKDF",false,["deriveKey"]);
    return crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt:encoder.encode(origin),info:encoder.encode(audience)},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  })();
  const aad = (reference: ProtectedMediaReference) => encoder.encode(JSON.stringify([audience,origin,reference.bucket,reference.path]));
  return {
    async seal(reference: ProtectedMediaReference, token: string, expires: number): Promise<string> {
      if (!token || token.length > 6000 || expires !== PRIVATE_MEDIA_TTL_SECONDS) throw Error("media_capability_invalid");
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const bytes = encoder.encode(JSON.stringify({v:1,exp:now()+expires,token}));
      const encrypted = new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(reference)},await getKey(),bytes));
      const envelope = new Uint8Array(1+iv.length+encrypted.length);envelope[0]=1;envelope.set(iv,1);envelope.set(encrypted,13);
      return encode(envelope);
    },
    async open(reference: ProtectedMediaReference, capability: string): Promise<string | null> {
      const envelope = decode(capability);if (!envelope || envelope.length < 30 || envelope[0] !== 1) return null;
      try {
        const plain = await crypto.subtle.decrypt({name:"AES-GCM",iv:new Uint8Array(envelope.slice(1,13)),additionalData:aad(reference)},await getKey(),new Uint8Array(envelope.slice(13)));
        const payload: unknown = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(plain));
        if (!payload || typeof payload !== "object" || !("v" in payload) || payload.v !== 1 || !("exp" in payload) || !Number.isSafeInteger(payload.exp)
          || Number(payload.exp) <= now() || Number(payload.exp) > now()+PRIVATE_MEDIA_TTL_SECONDS+10
          || !("token" in payload) || typeof payload.token !== "string" || !payload.token || payload.token.length > 6000) return null;
        return payload.token;
      } catch { return null; }
    },
  };
}
