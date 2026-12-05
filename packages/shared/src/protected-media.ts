/** Storage references stay canonical; transport URLs never become evidence. */
export const PROTECTED_MEDIA_BUCKETS = ["profile-photos", "review-photos", "spot-photos", "social-post-media"] as const;
export type ProtectedMediaBucket = typeof PROTECTED_MEDIA_BUCKETS[number];
export type ProtectedMediaReference = { bucket: ProtectedMediaBucket; path: string; original: string };
export const PRIVATE_MEDIA_TTL_SECONDS = 30 * 60;
export const PRIVATE_MEDIA_BATCH_LIMIT = 20;
export const PROTECTED_MEDIA_MAX_BYTES = 15 * 1024 * 1024;
const gateway = "/functions/v1/content-media";
const bucketIsValid = (bucket: unknown): bucket is ProtectedMediaBucket =>
  typeof bucket === "string" && (PROTECTED_MEDIA_BUCKETS as readonly string[]).includes(bucket);
function safePath(path: string): boolean {
  return path.length > 0 && path.length <= 2048 && !/[\\:\x00-\x1f\x7f?#]/.test(path)
    && !path.split("/").some(part => !part || part === "." || part === "..");
}
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
// No Node/browser-specific codec: this contract also runs on iOS Hermes.
function decode(value: string): unknown {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 12000 || value.length % 4 === 1) return null;
  try {
    let bits = 0, count = 0; const bytes: number[] = [];
    for (const char of value.replace(/-/g, "+").replace(/_/g, "/")) {
      bits = (bits << 6) | alphabet.indexOf(char); count += 6;
      if (count >= 8) { count -= 8; bytes.push((bits >>> count) & 255); }
    }
    if (count && (bits & ((1 << count) - 1))) return null;
    return JSON.parse(decodeURIComponent(bytes.map(byte => `%${byte.toString(16).padStart(2, "0")}`).join("")));
  } catch { return null; }
}
function encode(value: unknown): string {
  const escaped = encodeURIComponent(JSON.stringify(value)); const bytes: number[] = [];
  for (let index = 0; index < escaped.length; index++) {
    if (escaped[index] === "%") { bytes.push(parseInt(escaped.slice(index + 1, index + 3), 16)); index += 2; }
    else bytes.push(escaped.charCodeAt(index));
  }
  let result = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const bits = (bytes[index] << 16) | ((bytes[index + 1] ?? 0) << 8) | (bytes[index + 2] ?? 0);
    result += alphabet[(bits >>> 18) & 63] + alphabet[(bits >>> 12) & 63];
    if (index + 1 < bytes.length) result += alphabet[(bits >>> 6) & 63];
    if (index + 2 < bytes.length) result += alphabet[bits & 63];
  }
  return result.replace(/\+/g, "-").replace(/\//g, "_");
}
function rawReference(value: string, origin: string, defaultBucket?: ProtectedMediaBucket): ProtectedMediaReference | null {
  let bucket = defaultBucket;
  let path = value;
  if (/^https?:\/\//i.test(value)) {
    let url: URL;
    try { url = new URL(value); } catch { return null; }
    if (url.origin !== origin || url.username || url.password || url.hash) return null;
    const rawPath = /^https?:\/\/[^/]+(\/[^?#]*)(?:\?[^#]*)?$/i.exec(value)?.[1];
    const match = rawPath ? /^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/.exec(rawPath) : null;
    if (!match || !bucketIsValid(match[1])) return null;
    bucket = match[1];
    try { path = decodeURIComponent(match[2]); } catch { return null; }
  }
  if (!bucketIsValid(bucket) || !safePath(path)) return null;
  return { bucket, path, original: value };
}
/** Never accepts a foreign origin, path traversal, or a forged transport/evidence pair. */
export function protectedMediaReference(value: unknown, storageUrl: string, defaultBucket?: ProtectedMediaBucket): ProtectedMediaReference | null {
  if (typeof value !== "string" || !value.trim() || value.length > 16000) return null;
  const input = value.trim();
  let origin: string;
  try { origin = new URL(storageUrl).origin; } catch { return null; }
  if (/^https?:\/\//i.test(input)) {
    let url: URL;
    try { url = new URL(input); } catch { return null; }
    if (url.origin !== origin || url.username || url.password || url.hash) return null;
    if (url.pathname === gateway) {
      if ([...url.searchParams.keys()].some(key => !["ref", "cap"].includes(key)) || url.searchParams.getAll("ref").length !== 1 || url.searchParams.getAll("cap").length > 1 || (url.searchParams.has("cap") && !/^[A-Za-z0-9_-]{1,8192}$/.test(url.searchParams.get("cap") ?? ""))) return null;
      const payload = decode(url.searchParams.get("ref") ?? "");
      if (!Array.isArray(payload) || payload.length !== 3 || !bucketIsValid(payload[0]) || typeof payload[1] !== "string" || typeof payload[2] !== "string") return null;
      const original = rawReference(payload[2], origin, payload[0]);
      if (!original || original.bucket !== payload[0] || original.path !== payload[1]) return null;
      return original;
    }
  }
  return rawReference(input, origin, defaultBucket);
}
export function protectedMediaUrl(reference: ProtectedMediaReference, storageUrl: string): string {
  const verified = protectedMediaReference(reference.original, storageUrl, reference.bucket);
  if (!verified || verified.bucket !== reference.bucket || verified.path !== reference.path) throw new Error("invalid_media_reference");
  return `${new URL(storageUrl).origin}${gateway}?ref=${encode([reference.bucket, reference.path, reference.original])}`;
}

export type PrivateMediaRequest = { value: string; defaultBucket?: ProtectedMediaBucket };
/** A 200 response is not proof that each requested asset was actually authorized. */
export function validatePrivateMediaBatch(payload: unknown, requests: readonly PrivateMediaRequest[], storageUrl: string): ReadonlyMap<string, string | null> {
  if (!payload || typeof payload !== "object" || !("ok" in payload) || payload.ok !== true
    || !("expiresInSeconds" in payload) || payload.expiresInSeconds !== PRIVATE_MEDIA_TTL_SECONDS
    || !("assets" in payload) || !Array.isArray(payload.assets) || payload.assets.length !== requests.length
    || requests.length < 1 || requests.length > PRIVATE_MEDIA_BATCH_LIMIT) throw new Error("media_response_invalid");
  const result = new Map<string, string | null>();
  for (let index = 0; index < requests.length; index++) {
    const asset: unknown = payload.assets[index]; const request = requests[index];
    if (!asset || typeof asset !== "object" || !("requested" in asset) || asset.requested !== request.value || !("accessUrl" in asset)
      || (asset.accessUrl !== null && typeof asset.accessUrl !== "string")) throw new Error("media_response_invalid");
    const expected = protectedMediaReference(request.value, storageUrl, request.defaultBucket);
    if (!expected) throw new Error("media_response_invalid");
    if (typeof asset.accessUrl === "string") {
      const actual = protectedMediaReference(asset.accessUrl, storageUrl);
      let transport: URL;
      try { transport = new URL(asset.accessUrl); } catch { throw new Error("media_response_invalid"); }
      if (!actual || actual.bucket !== expected.bucket || actual.path !== expected.path || transport.pathname !== gateway || transport.searchParams.getAll("cap").length !== 1 || !transport.searchParams.get("cap")) throw new Error("media_response_invalid");
    }
    result.set(request.value, asset.accessUrl);
  }
  return result;
}

/** Pure display normalization, usable by SSR and native clients without an SDK. */
export function protectedMediaDisplayUrl(value: string | null | undefined, storageUrl: string, defaultBucket?: ProtectedMediaBucket): string | null {
  const input=value?.trim();if(!input)return null;
  const reference=protectedMediaReference(input,storageUrl,defaultBucket);
  if(reference){
    try{if(new URL(input).searchParams.has("cap"))return input;}catch{/* relative Storage key */}
    return protectedMediaUrl(reference,storageUrl);
  }
  try{const url=new URL(input);return ["https:","http:"].includes(url.protocol)&&!url.username&&!url.password&&url.origin!==new URL(storageUrl).origin?url.href:null;}catch{return null;}
}
