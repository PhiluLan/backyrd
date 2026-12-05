type MediaBucket = "social-post-media" | "review-photos";
type Reference = { bucket: MediaBucket; path: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function momentSafetyMediaReference(
  value: string,
  input: { actorId: string; reviewId: string | null; storageOrigin: string },
): Reference {
  if (!UUID.test(input.actorId)) throw new Error("invalid_media_actor");
  let path = value.trim();
  let bucket: MediaBucket | null = null;
  if (/^https?:\/\//i.test(path)) {
    const url = new URL(path);
    if (url.origin !== new URL(input.storageOrigin).origin) {
      throw new Error("untrusted_media_origin");
    }
    const match =
      /^\/storage\/v1\/object\/(?:sign|public)\/(social-post-media|review-photos)\/(.+)$/
        .exec(url.pathname);
    if (!match) throw new Error("invalid_media_bucket");
    bucket = match[1] as MediaBucket;
    path = decodeURIComponent(match[2]);
  }
  if (
    path.includes("\\") ||
    path.split("/").some((p) => !p || p === "." || p === "..")
  ) throw new Error("invalid_media_path");
  if (
    path.startsWith(`${input.actorId}/`) &&
    (!bucket || bucket === "social-post-media")
  ) return { bucket: "social-post-media", path };
  if (
    input.reviewId && UUID.test(input.reviewId) &&
    path.startsWith(`${input.reviewId}/`) &&
    (!bucket || bucket === "review-photos")
  ) return { bucket: "review-photos", path };
  throw new Error("media_outside_source");
}
export async function resolveMomentSafetyImages(
  values: readonly string[],
  input: { actorId: string; reviewId: string | null; storageOrigin: string },
  sign: (bucket: MediaBucket, path: string, expires: number) => Promise<string>,
): Promise<string[]> {
  const refs = values.slice(0, 4).map((value) =>
    momentSafetyMediaReference(value, input)
  );
  return Promise.all(refs.map(async (ref) => {
    const url = await sign(ref.bucket, ref.path, 300);
    const parsed = new URL(url);
    if (parsed.origin !== new URL(input.storageOrigin).origin) {
      throw new Error("invalid_signed_media_origin");
    }
    return url;
  }));
}

/** Model retries never reopen a human decision or an appeal. */
export function canAutomaticallyEvaluateCase(status: string): boolean {
  return ["queued", "evaluating", "needs_review", "failed"].includes(status);
}

/** Resolve media only from our Storage, with source-bound private Review/Profile paths.
 * Unrecognized external URLs require human review; a worker must never fetch them.
 */
export function safetyStorageReference(value: string, input: {
  entityType: string;
  entityId: string;
  actorId: string;
  reviewId: string | null;
  storageOrigin: string;
}): { bucket: string; path: string } {
  if (input.entityType === "social_post") {
    return momentSafetyMediaReference(value, input);
  }
  const buckets: Record<string, string> = {
    review: "review-photos",
    profile: "profile-photos",
    spot: "spot-photos",
    spot_photo: "spot-photos",
    spot_owner_change: "spot-photos",
  };
  const bucket = buckets[input.entityType];
  if (!bucket) throw new Error("unsupported_media_source");
  let path = value.trim();
  if (/^https?:\/\//i.test(path)) {
    const url = new URL(path);
    if (url.origin !== new URL(input.storageOrigin).origin) {
      throw new Error("untrusted_media_origin");
    }
    const match =
      /^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/
        .exec(url.pathname);
    if (!match || match[1] !== bucket) throw new Error("invalid_media_bucket");
    path = decodeURIComponent(match[2]);
  }
  if (
    !path || /[\\:?#\x00-\x1f]/.test(path) ||
    path.split("/").some((p) => !p || p === "." || p === "..")
  ) throw new Error("invalid_media_path");
  const owner = input.entityType === "review"
    ? input.entityId
    : input.entityType === "profile"
    ? input.actorId
    : null;
  if (
    owner &&
    (!UUID.test(owner) ||
      !(path.startsWith(`${owner}/`) ||
        (input.entityType === "profile" &&
          path.startsWith(`avatar_${owner}_`))))
  ) {
    throw new Error("media_outside_source");
  }
  return { bucket, path };
}

export async function boundedSafetyImage(
  response: Response,
  maxBytes = 8 * 1024 * 1024,
): Promise<Uint8Array> {
  if (!response.ok || !response.body) {
    throw new Error("storage_download_failed");
  }
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body.cancel();
    throw new Error("image_too_large");
  }
  const reader = response.body.getReader(), chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw new Error("image_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export async function resolveSafetyImages(
  values: readonly string[],
  input: Parameters<typeof safetyStorageReference>[1],
  sign: (bucket: string, path: string, expires: number) => Promise<string>,
): Promise<string[]> {
  const refs = values.slice(0, 4).map((value) =>
    safetyStorageReference(value, input)
  );
  return Promise.all(refs.map(async (ref) => {
    const url = await sign(ref.bucket, ref.path, 300);
    if (new URL(url).origin !== new URL(input.storageOrigin).origin) {
      throw new Error("untrusted_signed_media_origin");
    }
    return url;
  }));
}
