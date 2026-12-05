import { protectedMediaReference, PRIVATE_MEDIA_BATCH_LIMIT, PRIVATE_MEDIA_TTL_SECONDS, type ProtectedMediaReference, type ProtectedMediaBucket, PROTECTED_MEDIA_MAX_BYTES } from "../../../packages/shared/src/protected-media.ts";

type RequestReference = { value: string; defaultBucket?: ProtectedMediaBucket };
export type ProtectedMediaDependencies = {
  storageUrl: string;
  rateLimit: (request: Request) => Promise<boolean>;
  /** Verifies a real session, not just a decoded JWT. */
  authenticate: (token: string) => Promise<boolean>;
  readable: (reference: ProtectedMediaReference, token: string | null) => Promise<boolean>;
  download: (reference: ProtectedMediaReference) => Promise<{ bytes: Uint8Array; contentType: string }>;
  mint: (reference: ProtectedMediaReference, token: string, expires: number) => Promise<string>;
  openCapability: (reference: ProtectedMediaReference, capability: string) => Promise<string | null>;
};
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Cache-Control": "no-store, max-age=0", "Vary": "Authorization", "X-Content-Type-Options": "nosniff" };
function json(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status, headers: { ...cors, "Content-Type": "application/json" } }); }
const tokenFrom = (request: Request) => {
  const value = request.headers.get("authorization");
  if (!value) return null;
  return /^Bearer [A-Za-z0-9_.-]+$/.test(value) ? value.slice(7) : "";
};
async function body(request: Request): Promise<unknown> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json") || !request.body) throw Error("request_invalid");
  const reader = request.body.getReader(); const chunks: Uint8Array[] = []; let length = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { void reader.cancel(); reject(Error("request_timeout")); }, 15000); });
  try {
    while (true) { const part = await Promise.race([reader.read(), timeout]); if (part.done) break; length += part.value.byteLength; if (length > 65536) throw Error("request_too_large"); chunks.push(part.value); }
  } finally { if (timer !== undefined) clearTimeout(timer); await reader.cancel().catch(() => undefined); reader.releaseLock(); }
  const bytes = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch { throw Error("request_invalid"); }
}
function requestReferences(input: unknown): RequestReference[] {
  if (!input || typeof input !== "object" || !("references" in input) || !Array.isArray(input.references) || !input.references.length || input.references.length > PRIVATE_MEDIA_BATCH_LIMIT) throw Error("request_invalid");
  return input.references.map(item => {
    if (!item || typeof item !== "object" || typeof item.value !== "string" || (item.defaultBucket !== undefined && typeof item.defaultBucket !== "string")) throw Error("request_invalid");
    return item as RequestReference;
  });
}
/** GET authorizes every public image request. Private capabilities are scoped; every GET rechecks their current viewer. */
export function protectedMediaHandler(dependencies: ProtectedMediaDependencies) {
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (!["GET", "POST"].includes(request.method)) return json({ error: "method_not_allowed" }, 405);
    let token = tokenFrom(request);
    const deadline = Date.now() + 25000;
    try {
      if (request.method === "GET") {
        const url = new URL(request.url);
        // The shared parser verifies the encoded original and the resolved path agree.
        const reference = protectedMediaReference(`${new URL(dependencies.storageUrl).origin}/functions/v1/content-media${url.search}`, dependencies.storageUrl);
        if (!reference) return json({ error: "media_not_available" }, 404);
        if (!await dependencies.rateLimit(request)) return json({error:"media_rate_limited"},429);
        if (url.searchParams.has("cap")) {
          token = await dependencies.openCapability(reference,url.searchParams.get("cap") ?? "");
          if (!token) return json({error:"media_not_available"},404);
        }
        if (token !== null && (!token || !await dependencies.authenticate(token))) return json({error:"authentication_required"},401);
        if (!await dependencies.readable(reference, token)) return json({ error: "media_not_available" }, 404);
        const file = await dependencies.download(reference);
        if (!/^image\/(?:jpeg|png|webp|gif|heic|heif|avif)$/.test(file.contentType) || !file.bytes.length || file.bytes.length > PROTECTED_MEDIA_MAX_BYTES) throw Error("media_invalid");
        return new Response(new Uint8Array(file.bytes).buffer, { headers: { ...cors, "Content-Type": file.contentType, "Content-Length": String(file.bytes.length), "Content-Security-Policy": "default-src 'none'; sandbox", "Content-Disposition": "inline" } });
      }
      if(!token)return json({error:"authentication_required"},401);
      if(!await dependencies.rateLimit(request))return json({error:"media_rate_limited"},429);
      if (!token || !await dependencies.authenticate(token)) return json({ error: "authentication_required" }, 401);
      const requests = requestReferences(await body(request));
      const refs = requests.map(item => protectedMediaReference(item.value, dependencies.storageUrl, item.defaultBucket));
      if (refs.some(item => !item)) return json({ error: "request_invalid" }, 400);
      const assets = [];
      // Bounded sequential authorization avoids a request becoming a database burst.
      for (let index = 0; index < refs.length; index++) {
        if (Date.now() > deadline) throw Error("media_request_timeout");
        const reference = refs[index]!;
        let accessUrl: string | null = null;
        if (await dependencies.readable(reference, token)) {
          accessUrl = await dependencies.mint(reference, token, PRIVATE_MEDIA_TTL_SECONDS);
          const signed = protectedMediaReference(accessUrl, dependencies.storageUrl);
          const signedTransport = new URL(accessUrl);
          if (!signed || signed.bucket !== reference.bucket || signed.path !== reference.path || signedTransport.pathname !== "/functions/v1/content-media" || signedTransport.searchParams.getAll("cap").length !== 1 || !signedTransport.searchParams.get("cap")) throw Error("signed_media_invalid");
        }
        assets.push({ requested: requests[index].value, accessUrl });
      }
      return json({ ok: true, expiresInSeconds: PRIVATE_MEDIA_TTL_SECONDS, assets });
    } catch (error) {
      const code = error instanceof Error ? error.message : "media_unavailable";
      if(code === "media_rate_limited")return json({error:code},429);
      if (["request_invalid", "request_too_large"].includes(code)) return json({ error: code }, code === "request_too_large" ? 413 : 400);
      // No raw object path, token, provider response or user identity enters the response/log.
      return json({ error: "media_unavailable" }, 503);
    }
  };
}
