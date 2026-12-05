import {protectedMediaReference,protectedMediaUrl} from "../../packages/shared/src/protected-media";
export type SpotGalleryPhoto = { id: number; url: string };
/** Additional source-bound gallery images never replace the selected cover. */
export function normalizeSpotGallery(input: unknown, publicBucketUrl: string): SpotGalleryPhoto[] {
  if (!Array.isArray(input)) return [];
  let origin:string;
  try{origin=new URL(publicBucketUrl).origin;}catch{return [];}
  const seen = new Set<string>();
  return input.slice(0,30).flatMap((row: unknown) => {
    if (!row || typeof row !== "object" || !("id" in row) || !("url" in row) || typeof row.id !== "number" || !Number.isSafeInteger(row.id) || row.id <= 0 || typeof row.url !== "string") return [];
    const reference=protectedMediaReference(row.url,origin,"spot-photos");
    if(!reference||reference.bucket!=="spot-photos"||seen.has(reference.path))return [];
    seen.add(reference.path);
    return [{id:row.id,url:protectedMediaUrl(reference,origin)}];
  });
}
