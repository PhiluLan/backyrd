import { boundedSafetyImage } from "./safety/moment-media.ts";
import { PROTECTED_MEDIA_MAX_BYTES } from "../../../packages/shared/src/protected-media.ts";

/** Reserve bounded bytes before consuming Storage's immutable response body. */
export async function readProtectedMedia(
  response: Response,
  reserveUnits: (weight: number) => Promise<boolean>,
): Promise<{ bytes: Uint8Array; contentType: string }> {
  try {
    const contentType=response.headers.get("content-type")?.toLowerCase().split(";")[0].trim()??"";
    const declared=response.headers.get("content-length");
    const length=declared && /^[0-9]+$/.test(declared)?Number(declared):PROTECTED_MEDIA_MAX_BYTES;
    if(!response.ok || !response.body || !Number.isSafeInteger(length) || length<1 || length>PROTECTED_MEDIA_MAX_BYTES
      || !/^image\/(?:jpeg|png|webp|gif|heic|heif|avif)$/.test(contentType))throw Error("media_invalid");
    if(!await reserveUnits(Math.max(1,Math.ceil(length/(64*1024)))))throw Error("media_rate_limited");
    const bytes=await boundedSafetyImage(response,length);
    if(!bytes.length)throw Error("media_invalid");
    return {bytes,contentType};
  } finally {
    if(response.body && !response.body.locked)await response.body.cancel().catch(()=>undefined);
  }
}
