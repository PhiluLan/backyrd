import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const source = fs.readFileSync(path.resolve("lib/spot-images.ts"), "utf8");
const artwork = fs.readFileSync(path.resolve("components/spot/SpotArtwork.tsx"), "utf8");
const googlePhoto = fs.readFileSync(path.resolve("lib/google-place-photo.ts"), "utf8");
const photoPolicy = fs.readFileSync(path.resolve("lib/spot-photo-policy.ts"), "utf8");
const decision = fs.readFileSync(path.resolve("app/(tabs)/wohin.tsx"), "utf8");
const detail = fs.readFileSync(path.resolve("app/spot/[id].tsx"), "utf8");
const sharedSurfaceSources = [
  "components/HomeSpotRail.tsx", // Shared Home nearby/new/last-search cards
  "app/(tabs)/map.tsx", // Orte list + Map preview
  "components/decision/DecisionResults.tsx", // Both Decision views
  "app/(tabs)/profile.tsx", // Favorites
  "app/(tabs)/journey.tsx", // additional Spot cards
  "app/spot/[id].tsx", // Spot Detail + Nearby rail
].map((file) => ({ file, source: fs.readFileSync(path.resolve(file), "utf8") }));
let headerRows = [];
let headerError = null;
const headerRequests = [];
const contractModule={exports:{}};
new Function('exports',ts.transpileModule(fs.readFileSync(path.resolve('../packages/shared/src/protected-media.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(contractModule.exports);
const mediaContract=contractModule.exports;
const module = { exports: {} };
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

new Function("exports", "require", "module", compiled)(module.exports, (specifier) => {
  if (specifier === "./storage") return {protectedImageUrl:(value,bucket)=>mediaContract.protectedMediaDisplayUrl(value,"https://project.invalid",bucket)};
  if (specifier === "./supabase") {
    return { supabase: { rpc: (name, args) => {
      assert.equal(name, "backyrd_web_canonical_spot_image_headers_v1");
      const record = { ids: args.p_spot_ids, signal: null }; headerRequests.push(record);
      const result = Promise.resolve({ data: headerRows, error: headerError });
      result.abortSignal = signal => { record.signal = signal; return result; };
      return result;
    }, storage: { from: () => ({ getPublicUrl: (value) => ({ data: { publicUrl: `https://project.invalid/storage/v1/object/public/spot-photos/${value}` } }) }) } } };
  }
  throw new Error(`Unexpected dependency: ${specifier}`);
}, module);

const { deduplicatePhysicalDiscoverySpots, resolveCanonicalSpotImage } = module.exports;

const discoverySpot = (id, name, address, lat, lng) => ({ id, name, address, lat, lng, city:"Basel", category_id:null, category_name:null, status:"approved", created_at:"2026-11-21T00:00:00Z", header_photo_url:null, distribution_priority:0, hours:[] });
assert.deepEqual(deduplicatePhysicalDiscoverySpots([
  discoverySpot("old","Chez Grisoni",null,47.5519093,7.5904225),
  discoverySpot("canonical"," Chez  Grisoni ","Klosterberg 15",47.5519093,7.5904225),
  discoverySpot("branch","Chez Grisoni","Another address",47.56,7.6),
]).map(spot=>spot.id),["canonical","branch"],"the same physical venue uses its richer canonical row while a real second branch remains distinct");

const storedGooglePhotos = new Map();
let googleInvokeCount = 0;
let failGoogleInvoke = false;
const googleMocks = {
  asyncStorage: {
    getItem: async (key) => storedGooglePhotos.get(key) ?? null,
    setItem: async (key, value) => { storedGooglePhotos.set(key, value); },
    removeItem: async (key) => { storedGooglePhotos.delete(key); },
  },
  supabase: {
    auth: { getSession: async () => ({ data: { session: { access_token: "token-a" } } }) },
    functions: {
      invoke: async () => {
        googleInvokeCount += 1;
        return failGoogleInvoke
          ? { data: null, error: new Error("temporary") }
          : { data: { ok: true, source: "google", imageUrl: "https://lh3.googleusercontent.com/place-photo", imageIdentity: "places/test/photos/one" }, error: null };
      },
    },
  },
};

function loadPhotoPolicyModule(googlePlacePhotosEnabled = false) {
  const target = { exports: {} };
  const output = ts.transpileModule(photoPolicy, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  new Function("exports", "require", "module", output)(target.exports, () => {
    throw new Error("Photo policy must not have runtime dependencies");
  }, target);
  if (googlePlacePhotosEnabled) {
    target.exports.SPOT_PHOTO_POLICY = Object.freeze({ googlePlacePhotosEnabled: true });
  }
  return target.exports;
}

function loadGooglePhotoModule({ googlePlacePhotosEnabled = false } = {}) {
  const target = { exports: {} };
  const output = ts.transpileModule(googlePhoto, {
    compilerOptions: { esModuleInterop: true, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  new Function("exports", "require", "module", output)(target.exports, (specifier) => {
    if (specifier === "@react-native-async-storage/async-storage") return { __esModule: true, default: googleMocks.asyncStorage };
    if (specifier === "./spot-photo-policy") return loadPhotoPolicyModule(googlePlacePhotosEnabled);
    if (specifier === "./supabase") return { supabase: googleMocks.supabase };
    throw new Error(`Unexpected Google photo dependency: ${specifier}`);
  }, target);
  return target.exports;
}

const owner = "https://images.example/owner-admin.jpg";
const resolve = (input) => resolveCanonicalSpotImage(input);

// A + B: Owner/Admin always wins and is also valid on its own.
assert.deepEqual(resolve({ headerPhotoUrl: owner, photoUrl: "https://images.example/gallery.jpg" }), {
  imageUrl: owner,
  provenance: "OWNER_ADMIN",
  identity: `owner-admin:${owner}`,
});
assert.equal(resolve({ headerPhotoPath: "owner/header.jpg" }).provenance, "OWNER_ADMIN");
assert.equal(
  resolve({ headerPhotoUrl: "https://images.example/hero%20photo.jpg" }).imageUrl,
  "https://images.example/hero%20photo.jpg",
  "already encoded Owner/Admin URLs must not be encoded a second time",
);

// C + D: without a verified header, the renderer asks the authenticated Google
// resolver; failing that, it renders Backyrd's designed fallback.
assert.deepEqual(resolve({ photoUrl: "https://images.example/unverified-gallery.jpg" }), {
  imageUrl: null,
  provenance: "BACKYRD_FALLBACK",
  identity: "backyrd:fallback",
});
assert.equal(resolve({}).provenance, "BACKYRD_FALLBACK");
assert.equal(loadPhotoPolicyModule().SPOT_PHOTO_POLICY.googlePlacePhotosEnabled, false, "Google Place Photos must be globally disabled for the Founder/Basel test phase");
assert.equal((fs.readFileSync(path.resolve("app/(tabs)/index.tsx"), "utf8").match(/<HomeSpotRail /g) ?? []).length, 3, "all three Home place rails use the same canonical image/card renderer");
assert.match(decision, /<DecisionResults[\s\S]*?candidates=\{candidates\}/, "Decision must delegate both views to the canonical result renderer");
for (const surface of sharedSurfaceSources) {
  assert.match(surface.source, /<SpotArtwork/, `${surface.file} must use the shared canonical Spot artwork renderer`);
  assert.doesNotMatch(surface.source, /getGooglePlacePhotoFallback/, `${surface.file} must not bypass the central Photo policy`);
}

// E + F are covered at the renderer boundary: owner <Image onError> requests
// Google with preferredOwnerImageFailed, and a missing/broken Google response
// leaves this fallback identity in place.
const surfaceInputs = ["Home", "List", "Map Preview", "Decision", "Spot Detail", "Moment reference"];
const canonical = surfaceInputs.map(() => resolve({ headerPhotoUrl: owner }));
assert.ok(canonical.every((image) => image.identity === canonical[0].identity && image.provenance === canonical[0].provenance));
assert.match(source, /backyrd_web_canonical_spot_image_headers_v1/, "Home catalog must project the authoritative header, not a gallery row");
assert.match(artwork, /SPOT_PHOTO_POLICY\.googlePlacePhotosEnabled/, "all Spot surfaces must follow the central Google photo policy");
assert.match(googlePhoto, /if \(!SPOT_PHOTO_POLICY\.googlePlacePhotosEnabled\) return null;/, "the resolver must fail closed before Auth or network work");
assert.match(artwork, /preferredOwnerImageFailed/, "the dormant broken Owner/Admin fallback path must remain available for a controlled re-enable");
assert.match(artwork, /Google Maps/, "Google display must retain visible attribution");
assert.match(googlePhoto, /supabase\.auth\.getSession\(\)/, "Google fallback must wait for the native session restoration");
assert.match(googlePhoto, /Authorization:\s*`Bearer \$\{accessToken\}`/, "Google fallback must bind the restored session token explicitly");
assert.match(googlePhoto, /cached\.accessToken === accessToken/, "Google fallback cache must not reuse an older auth token");
assert.match(googlePhoto, /GOOGLE_PHOTO_FAILURE_TTL_MS/, "failed Google requests must be briefly deduplicated instead of creating a retry storm");
assert.match(googlePhoto, /GOOGLE_PHOTO_REQUEST_TTL_MS/, "successful Google metadata may only be retained for the existing short response lifetime");
assert.match(artwork, /cacheNamespace: user\?\.id \?\? null/, "persistent resolver cache must remain isolated to the authenticated user");
assert.match(googlePhoto, /stored\.result\?\.source !== "google"/, "only successful canonical Google results may enter the short persistent cache");
assert.match(artwork, /useAuth\(\)/, "Spot artwork must use the canonical AuthProvider session");
assert.match(artwork, /session\?\.access_token \?\? null/, "missing-image fallback must follow the concrete canonical auth token");
assert.doesNotMatch(artwork, /supabase\.auth\.(?:getSession|onAuthStateChange)/, "Spot cards must not create a parallel auth lifecycle");
assert.doesNotMatch(decision, /photo_url: selectSpotImageUrl\(\{ photoUrl/, "Decision must not select a generic gallery cover");
assert.doesNotMatch(detail, /getGooglePlacePhotoFallback/, "Spot Detail must use the shared renderer resolver");

// Disabled production policy: rendering ten missing-image cards, remounting,
// re-entering, Nearby, and Spot Detail must never invoke the Edge resolver.
const disabledResolver = loadGooglePhotoModule();
for (let index = 0; index < 10; index += 1) {
  await disabledResolver.getGooglePlacePhotoFallback(`visible-spot-${index}`, { accessToken: "token-a", cacheNamespace: "user-a" });
}
await disabledResolver.getGooglePlacePhotoFallback("visible-spot-0", { accessToken: "token-a", cacheNamespace: "user-a" });
const disabledResolverAfterReentry = loadGooglePhotoModule();
await disabledResolverAfterReentry.getGooglePlacePhotoFallback("visible-spot-0", { accessToken: "token-a", cacheNamespace: "user-a" });
await disabledResolverAfterReentry.getGooglePlacePhotoFallback("nearby-spot", { accessToken: "token-a", cacheNamespace: "user-a" });
await disabledResolverAfterReentry.getGooglePlacePhotoFallback("spot-detail", { accessToken: "token-a", cacheNamespace: "user-a" });
assert.equal(googleInvokeCount, 0, "disabled Google photos must produce zero Edge resolver calls across surfaces and re-entry");

// The dormant resolver/cache implementation remains regression-covered so a
// future reviewed re-enable does not require rebuilding the infrastructure.
const googleResolverA = loadGooglePhotoModule({ googlePlacePhotosEnabled: true });
await googleResolverA.getGooglePlacePhotoFallback("spot-a", { accessToken: "token-a", cacheNamespace: "user-a" });
await googleResolverA.getGooglePlacePhotoFallback("spot-a", { accessToken: "token-a", cacheNamespace: "user-a" });
assert.equal(googleInvokeCount, 1, "concurrent/remounted artwork must share one successful resolver request");

const googleResolverAfterRestart = loadGooglePhotoModule({ googlePlacePhotosEnabled: true });
await googleResolverAfterRestart.getGooglePlacePhotoFallback("spot-a", { accessToken: "token-a", cacheNamespace: "user-a" });
assert.equal(googleInvokeCount, 1, "a short user-isolated cache must prevent immediate cold-restart fan-out");

failGoogleInvoke = true;
await googleResolverAfterRestart.getGooglePlacePhotoFallback("spot-b", { accessToken: "token-a", cacheNamespace: "user-a" });
await googleResolverAfterRestart.getGooglePlacePhotoFallback("spot-b", { accessToken: "token-a", cacheNamespace: "user-a" });
assert.equal(googleInvokeCount, 2, "a failed resolver request must be negatively cached briefly instead of retrying on every remount");

console.log("Canonical Spot image resolver and cross-surface identity tests passed.");

// Gallery remains secondary and accepts only validated images from our public bucket.
const galleryModule = { exports: {} };
new Function("exports", "module", "require", ts.transpileModule(fs.readFileSync(path.resolve("lib/spot-gallery.ts"), "utf8"), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(galleryModule.exports,galleryModule,specifier=>{if(specifier.includes("packages/shared/src/protected-media"))return mediaContract;throw Error("Unexpected gallery dependency");});
const {normalizeSpotGallery}=galleryModule.exports;
const bucket="https://project.supabase.co/storage/v1/object/public/spot-photos/";
assert.deepEqual(normalizeSpotGallery([{id:1,url:"gallery.png"},{id:2,url:bucket+"gallery.png"},{id:3,url:"https://other.example/image.png"},{id:4,url:"../private.png"},{id:5,url:"https://user:pass@project.supabase.co/storage/v1/object/public/spot-photos/x.png"},{id:"6",url:"x.png"},null],bucket),[{id:1,url:mediaContract.protectedMediaUrl(mediaContract.protectedMediaReference("gallery.png",new URL(bucket).origin,"spot-photos"),new URL(bucket).origin)}]);
assert.deepEqual(normalizeSpotGallery(null,bucket),[]);
const aliasedGallery=mediaContract.protectedMediaUrl(mediaContract.protectedMediaReference(bucket+'alias.jpg',new URL(bucket).origin,'spot-photos'),new URL(bucket).origin);
assert.equal(normalizeSpotGallery([{id:1,url:aliasedGallery},{id:2,url:bucket+'alias.jpg'}],bucket).length,1,'transport aliases do not duplicate a gallery asset');
assert.equal(mediaContract.protectedMediaReference(normalizeSpotGallery([{id:1,url:aliasedGallery+'&cap=old-viewer'}],bucket)[0].url,new URL(bucket).origin).path,'alias.jpg');
assert.ok(!normalizeSpotGallery([{id:1,url:aliasedGallery+'&cap=old-viewer'}],bucket)[0].url.includes('cap='),'public gallery never inherits a private capability');

assert.equal(normalizeSpotGallery(Array.from({length:40},(_,i)=>({id:i+1,url:`${i}.png`})),bucket).length,30);
console.log("Secondary spot gallery validation passed.");

// The search presentation may have no photo even though the public header exists.
const { loadCanonicalSpotHeaders } = module.exports;
headerRows = [
 {spot_id:"spot-a",header_photo_path:"owner/header.jpg"},
 {spot_id:"spot-b",header_photo_path:null},
 {spot_id:"unrequested",header_photo_path:"owner/other.jpg"},
 {spot_id:"spot-a",header_photo_path:42}, null,
];
const abort = new AbortController();
const covers = await loadCanonicalSpotHeaders(["spot-a","spot-a","spot-b"], abort.signal);
assert.equal(covers.get('spot-b'),null);
assert.equal(mediaContract.protectedMediaReference(covers.get('spot-a'),'https://project.invalid').path,'owner/header.jpg');
assert.equal(new URL(covers.get('spot-a')).pathname,'/functions/v1/content-media');
assert.deepEqual(headerRequests.at(-1).ids,["spot-a","spot-b"]);
assert.equal(headerRequests.at(-1).signal,abort.signal);
const count = headerRequests.length;
assert.equal((await loadCanonicalSpotHeaders([])).size,0);
assert.equal(headerRequests.length,count,"empty results perform no image request");
headerError = new Error("header service unavailable");
await assert.rejects(loadCanonicalSpotHeaders(["spot-a"]),/header service unavailable/);
console.log("Canonical search cover batch: PASS");
