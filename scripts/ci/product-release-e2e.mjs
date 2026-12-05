#!/usr/bin/env node
// Browser journey through the exported, existing Expo app. All remote requests
// are intercepted with synthetic fixtures; this never contacts Production.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, lstatSync, mkdtempSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { DECISION_PRODUCT_CONTRACT, validateDecisionProductRequest } from "../../mobile/packages/product-decision-contract/src/index.mjs";

const root = resolve(new URL("../..", import.meta.url).pathname);
const suppliedBundle = process.env.BACKYRD_PRODUCT_MOBILE_BUNDLE;
const output = suppliedBundle ? resolve(suppliedBundle) : mkdtempSync(join(tmpdir(), "backyrd-product-mobile-"));
const endpoint = "https://example.invalid";
// Valid own-project Storage sources; public rendering must use the protected
// transport. Direct Storage requests remain unexpected and fail the journey.
const fixtureStorageImage = name => `${endpoint}/storage/v1/object/public/spot-photos/${name}`;
const fixtureProtectedImage = name => `${endpoint}/functions/v1/content-media?ref=${Buffer.from(JSON.stringify(["spot-photos",name,fixtureStorageImage(name)])).toString("base64url")}`;

const publicKey = "ci-public-placeholder-key-000000000000";
const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".png": "image/png", ".ttf": "font/ttf", ".woff": "font/woff", ".woff2": "font/woff2" };

if (!suppliedBundle) {
  execFileSync("npx", ["expo", "export", "--platform", "web", "--output-dir", output], {
    cwd: resolve(root, "mobile"),
    env: { ...process.env, EXPO_PUBLIC_SUPABASE_URL: endpoint, EXPO_PUBLIC_SUPABASE_ANON_KEY: publicKey },
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 100 * 1024 * 1024,
  });
}
if (!existsSync(resolve(output, "index.html"))) throw new Error("product_mobile_bundle_missing");

const server = http.createServer((request, response) => {
  const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
  const requested = resolve(output, `.${pathname}`);
  const file = requested.startsWith(output) && existsSync(requested) && lstatSync(requested).isFile() ? requested : resolve(output, "index.html");
  response.writeHead(200, { "content-type": mime[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  createReadStream(file).pipe(response);
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const address = server.address();
if (!address || typeof address === "string") throw new Error("mobile_server_unavailable");

const subject = randomUUID();
const now = Math.floor(Date.now() / 1000);
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "none", typ: "JWT" })}.${encode({ sub: subject, exp: now + 3600, role: "authenticated", aud: "authenticated" })}.synthetic-only`;
const user = { id: subject, aud: "authenticated", role: "authenticated", is_anonymous: false, user_metadata: {}, app_metadata: {}, created_at: new Date(now * 1000).toISOString() };
const session = { access_token: token, refresh_token: "synthetic-refresh", expires_in: 3600, expires_at: now + 3600, token_type: "bearer", user };
const state = { modelOutputFailure: false, legalUnavailable: false, locked: false, favoriteFail: false, visibilityFail: false, placeUnavailable: false, favoriteWrites: 0, reviewCountsFail: false, visitTimeUnknown: false, consent: false, unavailable: false, allowSyntheticMoment: false, publicationStatus: "PUBLISHED", publicationReadFail: false, savedReviewId: null, worldName: "Café Vorher", worldVersion: 1, decisions: [], interactions: [], unexpectedRemote: [] };
const spots = [
  { spotId: "22222222-2222-4222-a222-000000000001", name: () => state.worldName, rank: 1 },
  { spotId: "22222222-2222-4222-a222-000000000002", name: () => "Café Alternative", rank: 2 },
  { spotId: "22222222-2222-4222-a222-000000000003", name: () => "Café Dritte Wahl", rank: 3 },
  { spotId: "22222222-2222-4222-a222-000000000004", name: () => "Café Vierte Wahl", rank: 4 },
  { spotId: "22222222-2222-4222-a222-000000000005", name: () => "Café Fünfte Wahl", rank: 5 },
];
const candidate = (spot) => {
  const sourceHash = hash({ spotId: spot.spotId, worldVersion: state.worldVersion });
  return {
    spotId: spot.spotId,
    presentation: { contractVersion: "backyrd.decision-vnext.product-presentation@1.0", spotId: spot.spotId, name: spot.name(), locality: "Bern", categoryLabel: "Café", imageUrl: null, sourceHash, presentationHash: hash({ spotId: spot.spotId, sourceHash }) },
    tier: "ELIGIBLE_CONFIRMED", rank: spot.rank, coreIntentCoverage: "CONFIRMED", actualAvailability: state.visitTimeUnknown && spot.rank === 1 ? "unknown" : "open",
    confirmedHardConstraints: [], unknownHardConstraints: [], failedHardConstraints: [], rankVector: { hardConstraintState: "PASS", userRelevance: { state: "NEUTRAL" }, contextFit: { secondaryIntentConfirmed: false, visitSituationConfirmed: false, atmosphereConfirmed: false, typicalDaypartConfirmed: false, matchedSoftPreferenceCount: 0 }, worldEvidence: { confirmedReasonCount: 1 }, vectorHash: hash({ rank: spot.rank }) },
    reasons: [{ code: "core-intent-confirmed", domain: "WORLD", sourceHash, statement: `Bestätigter Café-Fit aus World-Version ${state.worldVersion}.`, confirmed: true }],
    limitations: [], contextualReject: false, candidateHash: hash({ spotId: spot.spotId, sourceHash }),
  };
};
const responseFor = (request) => {
  const available = spots.find((spot) => !request.previouslyPresentedCandidateIds.includes(spot.spotId)) ?? null;
  return {
    contractVersion: DECISION_PRODUCT_CONTRACT.response, status: "AVAILABLE", decisionId: `decision-${state.decisions.length}`,
    requestHash: hash(request), envelopeHash: hash({ request, worldVersion: state.worldVersion }),
    rankingPolicyVersion: "backyrd.decision-vnext.product-ranking-policy@1.0", rankingPolicyHash: hash("synthetic-policy"),
    interpretation: { interpretationHash: hash(request.explicit), targetCity: "Bern", primaryIntent: "COFFEE", dateTime: { localDate: "2026-09-20" } },
    primaryCandidateId: available?.spotId ?? null, candidates: spots.map(candidate), limitations: [],
    alternative: { requested: request.alternativeRequested, selectedCandidateId: request.alternativeRequested ? available?.spotId ?? null : null, negativeSignalProduced: false },
    reject: { candidateIds: request.rejectedCandidateIds, contextualOnly: true, worldFactProduced: false },
    personalization: { state: state.consent ? "ACTIVE" : "NEUTRAL", neutralReason: state.consent ? null : "NO_CONSENT", projectionHash: hash({ consent: state.consent }) },
    learning: { mode: state.consent ? "CONSENT_BOUND_EVENTS" : "DISABLED_NEUTRAL", acknowledgement: state.consent ? "CONSENT_BOUND_IDEMPOTENT" : "NOT_APPLICABLE_NEUTRAL", eventCount: state.consent ? 1 : 0, rawTextIncluded: false },
    productOutputAuthorized: true, legacyEngineUsed: false, fallbackUsed: false, resultHash: hash({ request, worldVersion: state.worldVersion }),
  };
};

const betaFeedback = { fail: false, consent: false, historyEnabled: false, historyAvailable: false, receipts: [], submissions: [] };
const betaFeedbackRow = () => ({ decision_id: 'decision-beta-feedback', created_at: '2026-11-30T10:00:00Z', expires_at: '2026-12-30T10:00:00Z',
  snapshot: { version: 1, query: 'Mit em Zug nach Zug zum Zmittag', meaning: { entities: [], facts: [{ id: 'place', key: 'location.destination', value: { text: 'Zug' }, modality: 'REQUIRED', basis: 'EXPLICIT', subjectIds: [] }, { id: 'meal', key: 'food.meal', value: { text: 'lunch' }, modality: 'REQUIRED', basis: 'EXPLICIT', subjectIds: [] }], logic: null, bindings: [], extensions: [], uncertainties: [], weatherConditions: [] },
    reference: { now: '2026-11-30T10:00:00Z', timezone: 'Europe/Zurich' }, interpretation: { targetCity: 'Zug', primaryIntent: 'EAT' },
    candidates: [{ presentation: { name: 'Synthetisches Restaurant', locality: 'Zug' } }] }, feedback: betaFeedback.receipts });

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await context.addInitScript((injected) => window.localStorage.setItem("sb-example-auth-token", JSON.stringify(injected)), session);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => process.stderr.write(`browser page error: ${error.message}\n`));
  let passwordLogins = 0;
  let fixturePhotoRequests = 0;
  let releaseStartupPhoto;
  const startupPhotoPending = new Promise(resolve => { releaseStartupPhoto = resolve; });
  let momentPublishes = 0;
  const chatSends = [];
  let chatLoadFail = true;
  let weatherUnavailable = true;
  let finishChatRequest;
  const pendingDecisionResponses = new Map();
  const holdDecisionResponse = (wish) => {
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    pendingDecisionResponses.set(wish, pending);
    return () => {
      pendingDecisionResponses.delete(wish);
      release();
    };
  };
  const remoteFixture = async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === '/rest/v1/rpc/my_product_decision_feedback_history_v1') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ history_enabled: betaFeedback.historyEnabled, model_improvement_enabled: betaFeedback.consent, rows: betaFeedback.historyEnabled && betaFeedback.historyAvailable ? [betaFeedbackRow()] : [] }) });
    if (path === '/rest/v1/rpc/has_active_consent_v1') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(request.postDataJSON()?.p_purpose_key === 'model_improvement' ? betaFeedback.consent : state.consent) });
    if (path === '/rest/v1/rpc/set_my_consent_v1' && request.postDataJSON()?.p_purpose_key === 'decision_feedback_history') {
      betaFeedback.historyEnabled = request.postDataJSON().p_granted;
      if (!betaFeedback.historyEnabled) { betaFeedback.historyAvailable = false; betaFeedback.receipts.forEach(r => r.training_allowed = false); }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ purpose_key: 'decision_feedback_history', status: betaFeedback.historyEnabled ? 'granted' : 'withdrawn' }]) });
    }
    if (path === '/rest/v1/rpc/set_my_consent_v1' && request.postDataJSON()?.p_purpose_key === 'model_improvement') {
      betaFeedback.consent = request.postDataJSON().p_granted;
      if (!betaFeedback.consent) betaFeedback.receipts.forEach(r => r.training_allowed = false);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ purpose_key: 'model_improvement', status: betaFeedback.consent ? 'granted' : 'withdrawn' }]) });
    }
    if (path === '/rest/v1/rpc/submit_product_decision_correction_v1') {
      if (betaFeedback.fail) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Synthetic feedback outage' }) });
      const body = request.postDataJSON(); betaFeedback.submissions.push(body);
      const id = `23000000-0000-4000-8000-00000000000${betaFeedback.submissions.length}`;
      betaFeedback.receipts.unshift({ id, message: body.p_message, correction: body.p_correction, sentiment: body.p_sentiment,
        kind: body.p_kind, created_at: '2026-11-30T10:01:00Z', review_status: 'new', training_allowed: body.p_training_allowed });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(id) });
    }
    if (path === '/rest/v1/rpc/withdraw_product_feedback_training_v1') {
      const id = request.postDataJSON().p_id; betaFeedback.receipts.find(r => r.id === id).training_allowed = false;
      return route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
    }
    if (path === "/functions/v1/weather-context") {
      const body = JSON.parse(request.postData() ?? "{}");
      assert.deepEqual(Object.keys(body), ["city"]);
      assert.ok(["Basel", "Bern"].includes(body.city));
      const stamp = new Date().toISOString();
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(weatherUnavailable
        ? {version:"backyrd.weather@1",state:"UNKNOWN",reason:"UNAVAILABLE"}
        : {version:"backyrd.weather@1",state:"KNOWN",provider:"apple-weather",city:body.city,targetTime:stamp,fetchedAt:stamp,sourceUpdatedAt:stamp,validUntil:new Date(Date.now()+300000).toISOString(),observation:{kind:"current",time:stamp,temperatureC:12,condition:"Cloudy",precipitationChance:null,windKph:4},attribution:{name:"Apple Weather",logoUrl:"https://weatherkit.apple.com/fixture-weather-logo.png",legalUrl:"https://developer.apple.com/weatherkit/data-source-attribution/"}})});
    }
    if (path === "/rest/v1/rpc/safety_my_actions_v1") {
      return route.fulfill({json:state.publicationStatus === "PENDING_REVIEW" ? [{case_id:"a5100000-0000-4000-8000-000000000040",entity_id:state.savedReviewId,content_type:"review",lifecycle_status:"hidden",final_action:"temporary_hide",explanation_code:"DIRECT_PERSONAL_ABUSE_PREPUBLICATION",explanation_public:"Unser Team prüft den Text.",text_content:"Synthetischer zurückgehaltener Beitrag",image_urls:[],decided_at:null,appeal_status:null}] : []});
    }
    if (path === "/rest/v1/rpc/safety_review_publication_status_v1") {
      if (state.publicationReadFail) return route.fulfill({status:503,json:{message:"synthetic status outage"}});
      return route.fulfill({json:{reviewId:request.postDataJSON().p_review_id,status:state.publicationStatus,reason:state.publicationStatus === "PENDING_REVIEW" ? "POSSIBLE_PERSONAL_ABUSE" : null}});
    }
    if (/\/rpc\/(reserve_review_media_upload_v2|finalize_review_with_media_v2|finalize_review_without_media_v1)$/.test(path)) {
      momentPublishes++;
      if (state.allowSyntheticMoment && path.endsWith("/finalize_review_without_media_v1")) {
        const body=JSON.parse(request.postData()??"{}");
        assert.equal(body.p_mood_a,"Gemütlich");
        state.savedReviewId=body.p_review_id;
        return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(body.p_review_id)});
      }
      return route.abort("blockedbyclient");
    }
    if (path === "/rest/v1/messages" && chatLoadFail) return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"synthetic chat load outage"})});
    if (path === "/rest/v1/rpc/distribution_trust_spot_catalog_v1") {
      const term = request.postDataJSON()?.p_query;
      const rows = term === "Club" ? [
        { id: spots[1].spotId, name: "Testclub", category_name: "Nachtleben", city: "Bern" },
        { id: spots[2].spotId, name: "Zoo mit Club im Namen", category_name: "Zoo", city: "Bern" },
      ] : term === "Café" || term == null ? [
        { id: spots[0].spotId, name: "Katalogort Bern", category_name: "Café", city: "Bern" },
      ] : [];
      return route.fulfill({status: 200, contentType: "application/json", body: JSON.stringify(rows)});
    }
    if (path === "/rest/v1/spot_hours") return route.fulfill({status:200,contentType:"application/json",body:"[]"});
    if (path === "/rest/v1/spots" && url.searchParams.get("select") === "id,lat,lng") return route.fulfill({status:200,contentType:"application/json",body:"[]"});
    if (path === "/rest/v1/rpc/get_my_direct_chats_v1") return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify([{chat_id:"55555555-5555-4555-a555-555555555555",other_user_id:"66666666-6666-4666-a666-666666666666",other_display_name:"Chat Test",unread_count:0}])});
    if (path === "/rest/v1/rpc/send_message_v2") {
      const body=JSON.parse(request.postData()??"{}");
      chatSends.push(body);
      const success=await new Promise(resolve=>{finishChatRequest=resolve;});
      return route.fulfill({status:success?200:503,contentType:"application/json",body:JSON.stringify(success?[{id:body.p_client_request_id,chat_id:body.p_chat_id,sender_id:subject,text:body.p_text,created_at:new Date().toISOString()}]:{message:"synthetic send outage"})});
    }
    if (path === "/rest/v1/rpc/get_social_feed_v2") return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify([{post_id:"moment-visible",user_id:subject,spot_id:"22222222-2222-4222-a222-000000000001",spot_name:state.worldName,spot_city:"Bern",category_name:"Café",mood_tags:["Gemütlich","Ruhig"],caption:"Ein Kaffee am Fenster",created_at:new Date().toISOString(),media:[]},{post_id:"moment-hidden",user_id:subject,spot_id:"22222222-2222-4222-a222-000000000002",spot_name:"Verborgener Ort",spot_city:"Bern",mood_tags:["Laut"],created_at:new Date().toISOString(),media:[]}])});
    if (path === "/rest/v1/rpc/safety_visible_social_post_ids_v1") return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(["moment-visible"])});
    if (path === "/rest/v1/rpc/safety_visible_entity_ids_v1") {
      if (state.visibilityFail && JSON.parse(request.postData() ?? "{}").p_entity_type === "review") return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ message: "synthetic safety outage" }) });
      const body=JSON.parse(request.postData()??"{}");
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(body.p_entity_type === "profile" ? [subject] : [])});
    }
    if (path === "/rest/v1/reviews" && state.visibilityFail) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ id: "unsafe-moment", text: "MUST NEVER BE DISPLAYED", created_at: new Date().toISOString(), profiles: { id: subject, first_name: "Fixture" }, review_photos: [] }]) });
    if (path === "/rest/v1/rpc/backyrd_public_spot_review_counts_v1") {
      if(state.reviewCountsFail)return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"synthetic count outage"})});
      const { p_spot_ids: ids } = JSON.parse(request.postData() ?? "{}");
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(ids.map(spot_id=>({spot_id,review_count:12})))});
    }
    if (path === "/rest/v1/backyrd_spot_mood_profile_public_v1") return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(spots.map(spot=>({spot_id:spot.spotId,concept_key:"cozy",label:"Gemütlich",rank:1,concept_contributors:4,evidence_state:"ESTABLISHED"})))});
    if (path === "/rest/v1/favorites") {
      if (["POST", "DELETE"].includes(request.method())) { state.favoriteWrites++; return route.fulfill({ status: state.favoriteFail ? 403 : 201, contentType: "application/json", body: state.favoriteFail ? JSON.stringify({ message: "synthetic denied write" }) : "[]" }); }
      return route.fulfill({ status: 200, contentType: "application/json", body: url.searchParams.get("select") === "spot_id" ? "[]" : "null" });
    }
    if (path === "/rest/v1/spots" && (url.searchParams.get("select")?.includes("categories(name)") || url.searchParams.get("select")?.includes("spot_hours"))) {
      const ids = url.searchParams.get("id");
      const rows = spots.filter(spot => !ids || ids.includes(spot.spotId)).map((spot,index)=>({id:spot.spotId,name:spot.name(),city:"Bern",address:"Testgasse 1",lat:46.94,lng:7.44,status:"approved",created_at:new Date(Date.UTC(2026,0,index+1)).toISOString(),categories:{name:"Café"},spot_photos:[],spot_hours:[]}));
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(rows.reverse())});
    }
    if (path === "/rest/v1/spots" && url.searchParams.get("id")?.startsWith("eq.")) return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({id:url.searchParams.get("id").replace("eq.",""),name:state.worldName,address:"Testgasse 1",city:"Bern",lat:46.94,lng:7.44})});
    if (path === "/rest/v1/rpc/spot_detail_product_profile_v1") {
      const { p_spot_id: id } = JSON.parse(request.postData() ?? "{}");
      if (state.placeUnavailable) return route.fulfill({status:200,contentType:"application/json",body:"null"});
      const place=spots.find(spot=>spot.spotId===id);
      const regularHours=["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY","SUNDAY"].map(day=>({day,intervals:id===spots[0].spotId?[]:[{start:"00:00",end:"23:59"}]}));
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({contractVersion:"backyrd.spot-detail-product-profile@1.0",surface:"MOBILE",worldManifestHash:"canonical-hours-fixture",spot:{spotId:id,name:place?.name()??state.worldName,addressLine1:"Testgasse 1",locality:"Bern",countryCode:"CH",latitude:46.94,longitude:7.44,regularHours,source:"WORLD_KNOWLEDGE",headerPhotoPath:null},fields:[{attributeKey:"hours.regular",sectionKey:"hours",sortOrder:1,scope:"SPOT",knowledgeState:"KNOWN_VALUE",value:regularHours,trust:"CONFIRMED",freshness:"CURRENT"}]})});
    }
    if (path === "/rest/v1/rpc/backyrd_search_mood_concepts_v1") return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(["Gemütlich","Urban"].map(label=>({concept_key:label,label,matched_expression:label})))});
    if (path === "/rest/v1/rpc/distribution_trust_filter_entities_v1") {
      const body=JSON.parse(request.postData()??"{}");
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify((body.p_entity_ids??[]).map(entity_id=>({entity_id,eligible:true,distribution_priority:0})))});
    }
    if (path === "/rest/v1/spots" && url.searchParams.get("select") === "id,name,address,lat,lng,status") {
      assert.equal(url.searchParams.get("status"),"eq.approved");
      assert.equal(url.searchParams.get("limit"),"20");
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify([{id:"11111111-1111-4111-a111-111111111111",name:"Café Moment",address:"Testgasse 1",lat:46.94,lng:7.44,status:"approved"}])});
    }
    if (request.url() === fixtureProtectedImage("fixture-startup-photo.jpg")) {
      await startupPhotoPending;
      return route.fulfill({status:200,contentType:"image/jpeg",path:resolve(root,"mobile/assets/headers/bern_day.jpg")});
    }
    if (request.url() === fixtureProtectedImage("fixture-spot-photo.jpg")) { fixturePhotoRequests++; return route.fulfill({status:200,contentType:"image/jpeg",path:resolve(root,"mobile/assets/headers/bern_day.jpg")}); }
    if (path === "/rest/v1/rpc/backyrd_web_canonical_spot_image_headers_v1") {
      const {p_spot_ids: ids} = JSON.parse(request.postData() ?? "{}");
      assert.ok(Array.isArray(ids) && ids.length <= 5, "covers are a bounded batch for visible candidates");
      const photos = new Map([[spots[0].spotId, "fixture-startup-photo.jpg"], [spots[1].spotId, "fixture-spot-photo.jpg"]]);
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(ids.map(id=>({spot_id:id,header_photo_path:photos.has(id) ? fixtureStorageImage(photos.get(id)) : null})))});
    }
    if (path === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      passwordLogins += 1;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(session) });
    }
    if (path === "/auth/v1/user") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(user) });
    if (path.includes("/rest/v1/rpc/safety_user_enforcement_summary_v1")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ active_points: 0, confirmed_violations: 0, active_measure_type: state.locked ? "account_restricted" : null, active_measure_ends_at: null, can_write: !state.locked, requires_account_review: false }]) });
    if (path.includes("/rest/v1/rpc/get_my_legal_gate_status_v1") && state.legalUnavailable) return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"synthetic legal status outage"})});
    if (path.includes("/rest/v1/rpc/get_my_legal_gate_status_v1")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ gate_required: false }]) });
    if (path.includes("/rest/v1/rpc/get_my_product_entry_status_v1")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ loggedIn: true, userId: subject, profileBasicsComplete: true, tasteOnboardingComplete: true, personalizationConsentValid: true, canEnterDecision: true, needsProfileOnboarding: false, needsDecisionOnboarding: false, semanticContractVersion: "synthetic", nextRoute: "/(tabs)" }]) });
    if (path === "/rest/v1/event_discovery_v1") {
      const detail = url.searchParams.get("event_id") === "eq.33333333-3333-4333-a333-333333333333" && !url.searchParams.has("start_at");
      const event = {event_id:"33333333-3333-4333-a333-333333333333",occurrence_id:"44444444-4444-4444-a444-444444444444",source:"MANUAL",source_event_id:"fixture",title:"Open Court Testevent",short_description:"Ein synthetischer abgesagter Termin.",category:"COMMUNITY",categories:["COMMUNITY"],event_status:"CANCELLED",occurrence_status:"CANCELLED",start_at:"2026-10-24T16:00:00Z",end_at:"2026-10-24T18:00:00Z",venue_name:"Testhalle",address_line:"Testgasse 2",city:"Basel",country_code:"CH",latitude:47.56,longitude:7.59,matched_spot_id:null,is_free:true,source_url:"https://example.org/event",ticket_url:"https://example.org/ticket",updated_at:"2026-10-20T10:00:00Z"};
      return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(detail ? event : [])});
    }
    if (path === "/rest/v1/profiles") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ id:subject, city: "Bern", first_name: "Lea", last_name:"Test", username:"lea.test", display_name: "Lea", is_private:false }]) });
    if (state.accountUtilityUnavailable && ["/rest/v1/rpc/get_my_consent_state_v1","/rest/v1/rpc/get_my_consent_history_v1","/rest/v1/rpc/get_my_legal_documents_overview_v1","/rest/v1/rpc/get_my_data_rights_requests_v1","/rest/v1/safety_account_measures"].includes(path)) return route.fulfill({status:503,contentType:"application/json",body:JSON.stringify({message:"synthetic account read outage"})});
    if (path === "/rest/v1/rpc/get_my_consent_state_v1") return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(["personalized_recommendations","optional_product_analytics","precise_location","push_notifications","marketing_messages","photo_ai_processing","model_improvement"].map(purpose_key=>({purpose_key,title_de:"fixture optional purpose",description_de:"fixture description",category:"optional",legal_basis:"consent",requires_consent:true,is_required:false,current_status:"not_set",granted_at:null,withdrawn_at:null,document_id:null,document_version:null,document_title:null})))});
    if (path === "/rest/v1/rpc/get_my_legal_documents_overview_v1") return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify([{document_id:"77777777-7777-4777-a777-777777777777",document_type:"privacy",version:"fixture-1",locale:"de-CH",title:"Test-Datenschutzhinweis",summary:"Synthetischer Hinweis für den Darstellungstest.",content_markdown:"# Deine Daten\n\nDieser **Testtext** bleibt vollständig erhalten.\n- Deine erste Information\n- Deine zweite Information",content_hash:"synthetic-only",requires_acceptance:true,accepted:true,accepted_at:new Date().toISOString(),effective_at:new Date().toISOString()}])});
    if (path === "/functions/v1/decision-v13") {
      assert.match(request.headers().authorization ?? "", /^Bearer\s+\S+$/);
      if (state.unavailable) return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({contractVersion:"backyrd.decision-vnext.product-error@1.0",status:"UNAVAILABLE",legacyFallbackUsed:false,error:{code:"DECISION_UNAVAILABLE",message:"Synthetic outage"}}) });
      const body = JSON.parse(request.postData() ?? "{}");
      if (body.contractVersion === "backyrd.decision-vnext.product-interaction-request@1.0") {
        state.interactions.push(body);
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ contractVersion: "backyrd.decision-vnext.product-interaction-response@1.0", status: "ACKNOWLEDGED", decisionId: body.decisionId, candidateId: body.candidateId, eventType: body.eventType, legacyWriteUsed: false, fallbackUsed: false }) });
      }
      const productRequest = validateDecisionProductRequest(body);
      state.decisions.push(productRequest);
      await pendingDecisionResponses.get(productRequest.naturalLanguage);
      if (state.modelOutputFailure) return route.fulfill({status:502,contentType:"application/json",body:JSON.stringify({contractVersion:"backyrd.decision-vnext.product-error@1.0",status:"UNAVAILABLE",legacyFallbackUsed:false,error:{code:"DECISION_NUKNUK_OUTPUT_INVALID",message:"private provider text must never render",referenceId:"11111111-1111-4111-8111-111111111111"}})});
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(responseFor(productRequest)) });
    }
    if (path.startsWith("/rest/v1/")) return route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    state.unexpectedRemote.push(path);
    return route.abort("blockedbyclient");
  };
  await context.route(`${endpoint}/**`, remoteFixture);
  await context.route("https://weatherkit.apple.com/fixture-weather-logo.png", route => route.fulfill({status:200,contentType:"image/png",path:resolve(root,"mobile/assets/icon.png")}));

  const appUrl = `http://127.0.0.1:${address.port}`;
  const startupPhotoRequest = page.waitForRequest(request => request.url() === fixtureProtectedImage("fixture-startup-photo.jpg"));
  await page.goto(appUrl, { waitUntil: "domcontentloaded" });
  await startupPhotoRequest;
  // Hold the cover past the full splash animation to check that content controls the handoff.
  await page.waitForTimeout(3_400);
  assert.equal(await page.getByTestId("startup-splash").isVisible(), true);
  releaseStartupPhoto();
  await page.getByTestId("startup-splash").waitFor({ state: "hidden", timeout: 3_000 });
  await page.getByRole("textbox", { name: "Was willst du machen?", exact: true }).waitFor({ timeout: 30000 }).catch(async (error) => {
    throw new Error(`Authenticated home did not appear at ${page.url()}: ${(await page.locator("body").innerText()).slice(0, 1200)}`, { cause: error });
  });
  const startupRail = page.getByLabel("Orte entdecken", { exact: true });
  assert.equal(await startupRail.getByLabel("Bild wird geladen", { exact: true }).count(), 0);
  // The prominent Plus opens the draft directly; location refusal does not block manual entry.
  assert.equal(await page.getByRole("button", { name: "Wetter aktualisieren", exact: true }).count(), 0, "accepted Home does not show a weather block");
  // Home now uses native single-line adjustsFontSizeToFit. React Native Web
  // does not implement that native font fitting; do not override its font with
  // the retired wrapping-heading stress test. Check the browser layout here;
  // native large-text fitting remains a device acceptance item.
  for (const width of [320, 430]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 932 });
    const title = page.getByTestId("home-daypart-title");
    assert.match(await title.textContent(), /^Heute .+ schon was\s+vor\?$/);
    const bounds = await title.boundingBox();
    const searchBounds = await page.getByRole("textbox", {name:"Was willst du machen?",exact:true}).boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width);
    assert.ok(searchBounds && bounds.y + bounds.height <= searchBounds.y, "Home title and input do not overlap");
    if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/home-heading-${width}.png`});
  }
  await page.setViewportSize({width:390,height:844});
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/weather-home.png`});
  await page.getByRole("button",{name:"Moment mit Foto festhalten",exact:true}).click();
  await page.getByText("Dein Moment",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Gemütlich",exact:true}).click();
  await page.getByRole("button",{name:"Urban",exact:true}).click();
  await page.getByText("2/2",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Ort selbst wählen",exact:true}).click();
  await page.getByRole("textbox",{name:"Ort für deinen Moment suchen",exact:true}).fill("Café");
  await page.getByRole("button",{name:"Café Moment · Testgasse 1",exact:true}).click();
  await page.getByText("Café Moment",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Gemütlich entfernen",exact:true}).count(),1,"place choice preserves first Mood");
  assert.equal(await page.getByRole("button",{name:"Urban entfernen",exact:true}).count(),1,"place choice preserves second Mood");
  assert.equal(await page.getByRole("button",{name:"Moment teilen",exact:true}).isEnabled(),true);
  assert.equal(momentPublishes,0,"two Mood selections and place matching never publish automatically");
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("button",{name:"Moment schließen",exact:true}).click();
  await page.getByRole("button",{name:"Gemütlich entfernen",exact:true}).waitFor();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button",{name:"Moment schließen",exact:true}).click();
  await page.getByRole("textbox",{name:"Was willst du machen?",exact:true}).waitFor();
  await page.getByRole("tab", { name: "Wohin", exact: true }).click();
  await page.getByRole("textbox", { name: "Dein Suchwunsch", exact: true }).waitFor({ timeout: 30000 });
  assert.equal(await page.getByRole("button", { name: "Datenschutz zur KI-Suche öffnen", exact: true }).count(), 0, "Wohin keeps its AI notice out of the discovery interface");
  assert.equal(await page.getByText(/Suchangaben an OpenAI/).count(), 0);
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/wohin-search-390.png`});
  assert.equal(await page.getByTestId("nuknuk-motion-figure").count(), 0, "Beta welcome does not mount the deferred character");
  await page.getByRole("button", { name:/Bern mal anders/ }).click();
  assert.equal(await page.getByRole("textbox", { name:"Dein Suchwunsch", exact:true }).inputValue(),"Zeig mir etwas Besonderes in Bern.");
  assert.equal(await page.getByRole("button", { name:/Erst mal Kaffee|Zeit für was Feines|Heute noch was erleben|Auf einen Drink|Noch auf einen Drink/ }).count(),1,"one idea uses the current daypart");
  assert.equal(state.decisions.length,0,"an idea fills the draft so the user can edit before sending");
  const wishComposer = page.getByRole("textbox", { name: "Dein Suchwunsch", exact: true });
  await wishComposer.fill("");
  const compactComposer = await wishComposer.boundingBox();
  await wishComposer.fill("Morgen mit meiner vierjährigen Tochter etwas machen.\nAm besten drinnen.\nWir haben den ganzen Nachmittag Zeit.");
  await page.waitForFunction(() => {
    const field = document.querySelector('textarea[aria-label="Dein Suchwunsch"]');
    return field && field.getBoundingClientRect().height >= 92;
  });
  const expandedComposer = await wishComposer.boundingBox();
  assert.ok(compactComposer && expandedComposer && expandedComposer.height > compactComposer.height + 24 && expandedComposer.height <= 120,
    "a longer wish expands the existing composer within its height limit");
  await wishComposer.fill("Ein weiterer Gedanke zu unserem Nachmittag.\n".repeat(10));
  await page.waitForFunction(() => document.querySelector('textarea[aria-label="Dein Suchwunsch"]')?.getBoundingClientRect().height === 120);
  await wishComposer.fill("Kurz");
  await page.waitForFunction(() => document.querySelector('textarea[aria-label="Dein Suchwunsch"]')?.getBoundingClientRect().height === 44);
  await wishComposer.fill("");
  await page.waitForFunction(() => document.querySelector('textarea[aria-label="Dein Suchwunsch"]')?.getBoundingClientRect().height === 44);
  const firstWish = "Wo kann ich heute Vormittag in Basel gemütlich Kaffee trinken?";
  await page.getByRole("textbox", { name: "Dein Suchwunsch", exact: true }).fill(firstWish);
  await page.getByText("Mit NukNuk · Bern", { exact: true }).waitFor();
  const releaseFirstDecision = holdDecisionResponse(firstWish);
  state.modelOutputFailure = true;
  try {
    await page.getByRole("button", { name:"Orte finden", exact: true }).click();
    await page.getByRole("progressbar", { name: "NukNuk denkt über passende Orte nach." }).waitFor();
    assert.equal(await page.getByTestId("nuknuk-motion-figure").count(), 1, "one connected character is shown only during the search");
    const thinkingCanvas = page.getByTestId("nuknuk-rive-canvas");
    await page.waitForFunction(() => document.querySelector('[data-testid="nuknuk-rive-canvas"]')?.getAttribute('data-ready') === 'true');
    await page.waitForTimeout(12_100);
    await page.getByText("Noch einen Moment …", { exact: true }).waitFor();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForTimeout(500);
    const stillThinking = await thinkingCanvas.screenshot();
    await page.waitForTimeout(1_000);
    assert.deepEqual(await thinkingCanvas.screenshot(), stillThinking, "Reduce Motion settles into a genuinely static thinking pose");
    await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "dark" });
    await page.getByText("Ich schau mich für dich um.", { exact: true }).evaluate(async node => {
      for (let attempt = 0; attempt < 30; attempt++) {
        if (getComputedStyle(node).color === "rgb(245, 245, 247)") return;
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      throw new Error("the loading heading must remain readable in dark appearance");
    });
    for (const [width, height] of [[320, 568], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
      const figureBottom = await thinkingCanvas.evaluate(canvas => {
        const context = canvas.getContext("2d");
        if (!context) throw new Error("the Rive canvas must be measurable");
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let y = canvas.height - 1; y >= 0; y--) for (let x = 0; x < canvas.width; x++) {
          if (pixels[(y * canvas.width + x) * 4 + 3] > 16) return y / canvas.height;
        }
        return 0;
      });
      assert.ok(figureBottom > .75 && figureBottom < .95, "Rive resizes the complete figure with the available space");
      const cancelAction = await page.getByRole("button", { name: "Wunsch anpassen", exact: true }).boundingBox();
      const pendingComposer = await page.getByRole("textbox").boundingBox();
      assert.ok(cancelAction && pendingComposer && cancelAction.y >= 0 && cancelAction.y + cancelAction.height <= pendingComposer.y,
        `cancel remains visible above the composer at ${width} pixels`);
      if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/gedankenblitz-dark-${width}.png`});
    }
    assert.equal(await page.getByText(firstWish, { exact: true }).count(), 1, "the loading view shows the wish once");
    if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/wohin-search-progress-390.png`});
  } finally {
    releaseFirstDecision();
  }
  const malformedReport = page.waitForRequest(request => request.url().includes("/rpc/analytics_report_error_v1") && JSON.parse(request.postData() ?? "{}").p_context?.reference_id === "11111111-1111-4111-8111-111111111111");
  await page.getByText("Da hat sich NukNuk kurz verheddert. Probieren wir’s noch einmal?",{exact:true}).waitFor();
  assert.equal(await page.getByText("private provider text must never render",{exact:true}).count(),0);
  assert.equal(await page.getByTestId("wohin-result-card").count(),0);
  assert.equal(JSON.parse((await malformedReport).postData()).p_context.code,"decision_nuknuk_output_invalid");
  await page.waitForTimeout(300);
  assert.equal(state.decisions.length,1,"a model-output error never automatically resends the wish");
  state.modelOutputFailure = false;
  await page.getByRole("button",{name:"Noch einmal versuchen",exact:true}).click();
  await page.getByTestId("wohin-result-card").filter({hasText:"Café Vorher"}).first().waitFor();
  assert.equal(await page.getByTestId("nuknuk-motion-figure").count(), 0, "results immediately unmount the loader");
  const cards = page.getByTestId("wohin-result-card");
  const dock = page.getByTestId("wohin-composer-dock");
  await dock.waitFor();
  const appearanceSession = await context.newCDPSession(page);
  await appearanceSession.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  try {
    for (const [mode, expected] of [["light", "rgb(242, 242, 247)"], ["dark", "rgb(0, 0, 0)"]]) {
      await page.emulateMedia({ colorScheme: mode });
      await page.getByTestId("wohin-results").evaluate(async (node, background) => {
        for (let tick = 0; tick < 30; tick++) {
          if (getComputedStyle(node).backgroundColor === background) return;
          await new Promise(resolve => setTimeout(resolve, 30));
        }
        throw new Error("Wohin did not adopt the system appearance");
      }, expected);
    }
  } finally {
    await appearanceSession.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await appearanceSession.detach();
  }
  await cards.first().getByText("12 Bewertungen",{exact:true}).waitFor();
  await cards.first().getByText("Gemütlich",{exact:true}).waitFor();
  await cards.first().getByText("Geschlossen",{exact:true}).waitFor();
  for(let attempt=0;attempt<40&&!state.interactions.some(row=>row.eventType==="candidate_impression"&&row.candidateId===spots[0].spotId);attempt++)await page.waitForTimeout(100);
  if(!state.interactions.some(row=>row.eventType==="candidate_impression"&&row.candidateId===spots[0].spotId)) {
    const list=await page.getByTestId("wohin-result-list").evaluate(node=>{
      const key=Object.getOwnPropertyNames(node).find(k=>k.startsWith('__reactFiber$'));
      let fiber=key?node[key]:null;const viewability=[],refs=[];
      for(let depth=0;fiber&&depth<80;depth++,fiber=fiber.return){
        const instance=fiber.stateNode;
        if(instance?._viewabilityTuples)viewability.push({frame0:instance._getFrameMetrics(0,instance.props),computed:instance._viewabilityTuples.map(t=>t.viewabilityHelper.computeViewableItems(instance.props,instance._scrollMetrics.offset,instance._scrollMetrics.visibleLength,instance._getFrameMetrics,instance.state.cellsAroundViewport)),metrics:instance._scrollMetrics,cells:instance.state?.cellsAroundViewport,
          helpers:instance._viewabilityTuples.map(t=>({indices:t.viewabilityHelper._viewableIndices,items:[...t.viewabilityHelper._viewableItems.keys()],timers:t.viewabilityHelper._timers.size}))});
        let hook=fiber.memoizedState;
        for(let i=0;hook&&i<100;i++,hook=hook.next){const current=hook.memoizedState?.current;
          if(current instanceof Set)refs.push({setSize:current.size});
          else if(current?.contractVersion?.includes('product-response'))refs.push({decisionRef:true});
        }
      }
      return {width:node.clientWidth,height:node.clientHeight,scrollLeft:node.scrollLeft,scrollWidth:node.scrollWidth,viewability,refs};
    });
    assert.fail(JSON.stringify({interactions:state.interactions,firstCard:await cards.first().boundingBox(),list}));
  }
  assert.equal(state.interactions.some(row=>row.eventType==="candidate_impression"&&row.candidateId===spots.at(-1).spotId),false,"offscreen pages must not record impressions");
  const hero=await cards.first().boundingBox();
  assert.ok(hero&&hero.height>650,"the swipe presentation fills the available screen");
  for(let attempt=0;attempt<40&&!fixturePhotoRequests;attempt++)await page.waitForTimeout(100);
  assert.ok(fixturePhotoRequests>0,"the cover uses canonical artwork");
  if(process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR)await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/wohin-swipe-390.png`});
  const initialFavoriteWrites=state.favoriteWrites;
  state.favoriteFail=true;
  const [failedResultFavorite]=await Promise.all([
    page.waitForResponse(r=>r.url().includes("/rest/v1/favorites")&&r.request().method()==="POST"),
    cards.first().getByRole("button",{name:"Café Vorher zu Favoriten hinzufügen",exact:true}).click(),
  ]);
  assert.equal(failedResultFavorite.status(),403);
  await cards.first().getByRole("button",{name:"Café Vorher zu Favoriten hinzufügen",exact:true}).waitFor();
  state.favoriteFail=false;
  await cards.first().getByRole("button",{name:"Café Vorher zu Favoriten hinzufügen",exact:true}).click();
  await cards.first().getByRole("button",{name:"Café Vorher aus Favoriten entfernen",exact:true}).waitFor();
  assert.equal(state.favoriteWrites,initialFavoriteWrites+2);
  await cards.first().getByRole("button",{name:"Café Vorher aus Favoriten entfernen",exact:true}).click();
  await cards.first().getByRole("button",{name:"Café Vorher zu Favoriten hinzufügen",exact:true}).waitFor();
  assert.equal(state.favoriteWrites,initialFavoriteWrites+3);
  await page.getByRole("button",{name:"Nächster Vorschlag",exact:true}).click();
  await page.getByText("2 von 5 Ideen",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Vorheriger Vorschlag",exact:true}).click();
  await page.getByText("1 von 5 Ideen",{exact:true}).waitFor();
  const swipeSession=await context.newCDPSession(page);
  try {
    await swipeSession.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:310,y:320}]});
    for(const x of [270,220,170,120,65]){await swipeSession.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x,y:320}]});await page.waitForTimeout(20);}
    await swipeSession.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    await page.getByText("2 von 5 Ideen",{exact:true}).waitFor();
  } finally {await swipeSession.detach();}
  await page.getByRole("button",{name:"Vorheriger Vorschlag",exact:true}).click();
  await page.getByText("1 von 5 Ideen",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Feedback zu den Vorschlägen",exact:true}).click();
  await page.getByText("Haben dir diese Vorschläge geholfen?",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Feedback schliessen",exact:true}).click();
  await page.getByRole("button",{name:"Kartenansicht",exact:true}).click();
  assert.deepEqual(await cards.getByRole("heading").allTextContents(),spots.map(spot=>spot.name()),"both views retain the server order");
  if(process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR)await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/wohin-cards-390.png`});
  const dockAtTop=await dock.boundingBox();
  await cards.last().scrollIntoViewIfNeeded();
  assert.equal((await dock.boundingBox()).y,dockAtTop.y);
  await cards.last().getByRole("button",{name:/Vor deinem Besuch/}).click();
  await page.getByRole("dialog").getByText(spots.at(-1).name(),{exact:true}).waitFor();
  await page.getByRole("button",{name:"Hinweise schliessen",exact:true}).click();
  assert.equal(state.decisions.length,2,"view switches do not invoke the model");
  assert.equal(state.interactions.some(row=>row.eventType==="candidate_rejected"),false);
  await page.setViewportSize({width:320,height:568});
  await page.getByRole("button",{name:"Kartenansicht",exact:true}).getByText("Karten",{exact:true}).waitFor({state:"hidden"});
  await page.getByTestId("wohin-result-list").evaluate(node=>node.scrollTo({top:0,behavior:"instant"}));
  await cards.filter({hasText:"Café Vorher"}).first().waitFor();
  const compactAction=cards.filter({hasText:"Café Vorher"}).first().getByRole("button",{name:"Café Vorher: Ort ansehen",exact:true});
  await compactAction.scrollIntoViewIfNeeded();
  const compactBounds=await compactAction.boundingBox();
  assert.ok(compactBounds&&compactBounds.x>=0&&compactBounds.x+compactBounds.width<=320);
  if(process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR)await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/wohin-cards-320.png`});
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"Kartenansicht",exact:true}).getByText("Karten",{exact:true}).waitFor();
  await page.getByTestId("wohin-result-list").evaluate(node=>node.scrollTo({top:0,behavior:"instant"}));
  await cards.filter({hasText:"Café Vorher"}).first().waitFor();
  await cards.first().getByRole("button",{name:/Vor deinem Besuch/}).click();
  await page.getByText("Zur gewünschten Besuchszeit laut Angaben geöffnet",{exact:true}).waitFor();
  assert.equal(await page.getByText("Auswahl ohne persönliche Vorlieben",{exact:true}).count(),0);
  await page.getByRole("button",{name:"Hinweise schliessen",exact:true}).click();
  assert.equal(state.decisions[0].explicit.targetCity,"Bern");
  assert.equal(state.decisions[0].explicit.primaryIntent,undefined);
  assert.equal(state.decisions[0].alternativeRequested,false);
  await cards.first().getByText("Das Angebot hier passt zu deinem Plan.",{exact:true}).waitFor();
  assert.equal(await page.getByText(/World-Version 1/).count(),0);
  assert.equal(state.decisions.every(item=>item.contractVersion===DECISION_PRODUCT_CONTRACT.request),true);
  assert.equal(state.decisions.length,2);

  // A recommendation keeps its grounded context only when opened from this search.
  await page.getByRole("button", {name:"Café Vorher: Ort ansehen",exact:true}).click();
  await page.getByText("DEIN PLAN MIT NUKNUK",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Dein Plan & Hinweise",exact:true}).click();
  await page.getByText("Das Angebot hier passt zu deinem Plan.",{exact:true}).filter({visible:true}).last().waitFor();
  state.reviewCountsFail=true;
  await page.getByRole("button",{name:"Zurück zu deinen Vorschlägen",exact:true}).click();
  await page.getByRole("heading",{name:"Wie wär’s hier?",exact:true}).waitFor();
  await cards.first().getByText("Bewertungen nicht verfügbar",{exact:true}).waitFor();
  state.reviewCountsFail=false;
  const modelCallsBeforeMetadataRetry=state.decisions.length;
  await page.getByRole("button",{name:"Zusatzinfos fehlen, erneut laden",exact:true}).click();
  await cards.first().getByText("12 Bewertungen",{exact:true}).waitFor();
  assert.equal(state.decisions.length,modelCallsBeforeMetadataRetry,"metadata retry does not invoke NukNuk");

  const openWishEditor=async()=>{
    const refine=page.getByRole("button",{name:"Wunsch verfeinern",exact:true});
    if(await refine.isVisible())await refine.click();
    await page.getByRole("button",{name:"Suche ändern",exact:true}).click();
  };
  state.consent = true;
  state.worldName = "Café Aktualisiert";
  state.worldVersion = 2;
  state.visitTimeUnknown=true;
  await openWishEditor();
  await page.getByRole("button", { name:"Orte finden", exact: true }).click();
  await page.getByTestId("wohin-result-card").filter({hasText:"Café Aktualisiert"}).first().waitFor();
  assert.equal(await page.getByText(/World-Version 2/).count(), 0);
  await cards.first().getByText("Zeiten für deinen Besuch noch offen",{exact:true}).waitFor();
  await cards.first().getByRole("button",{name:/Vor deinem Besuch/}).click();
  await page.getByText("Die Öffnungszeiten kennen wir noch nicht",{exact:true}).waitFor();
  assert.equal(await page.getByText("Nach deinen Vorlieben ausgewählt",{exact:true}).count(),0);
  await page.getByRole("button",{name:"Hinweise schliessen",exact:true}).click();
  state.visitTimeUnknown=false;
  await page.reload({ waitUntil: "domcontentloaded" });
  // A refresh now preserves the current route instead of remounting Home.
  await page.getByRole("button",{name:`Anfrage übernehmen: ${firstWish}`,exact:true}).waitFor();
  await page.getByRole("textbox", { name: "Dein Suchwunsch", exact: true }).waitFor();
  await page.getByRole("textbox", { name: "Dein Suchwunsch", exact: true }).fill("ruhiges Café nach Reload");
  await page.getByText("Mit NukNuk · Bern", { exact: true }).waitFor();
  await page.getByRole("button", { name:"Orte finden", exact: true }).click();
  await page.getByTestId("wohin-result-card").filter({hasText:"Café Aktualisiert"}).first().waitFor();
  await page.getByLabel("Vorschläge als Karten",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Wunsch verfeinern",exact:true}).click();
  const persistentComposer = await page.getByRole("textbox", {name:"Nachricht an NukNuk",exact:true}).elementHandle();
  await page.getByRole("textbox", {name:"Nachricht an NukNuk",exact:true}).fill("Lieber mit Terrasse");
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/wohin-conversation-390.png`});
  const refinedWish = "ruhiges Café nach Reload Ergänzung: Lieber mit Terrasse";
  const refinedResponse = page.waitForResponse(result => result.url().endsWith("/functions/v1/decision-v13")
    && result.request().method() === "POST" && result.request().postDataJSON()?.naturalLanguage === refinedWish);
  const releaseRefinedDecision = holdDecisionResponse(refinedWish);
  try {
    await page.getByRole("button", {name:"Nachricht senden",exact:true}).click();
    await page.getByText("Alles klar. Ich schau noch einmal.", {exact:true}).waitFor();
    await page.getByText("Lieber mit Terrasse", {exact:true}).waitFor();
  } finally {
    releaseRefinedDecision();
  }
  assert.equal((await refinedResponse).status(),200);
  await page.getByTestId("wohin-result-card").filter({hasText:"Café Aktualisiert"}).first().waitFor();
  await page.getByRole("button",{name:"Wunsch verfeinern",exact:true}).click();
  assert.equal(await page.getByRole("textbox").evaluate((node,original)=>node===original,persistentComposer),true,"the same composer survives full-screen results, loading and refinements");
  assert.equal(state.decisions.at(-1).naturalLanguage, refinedWish);
  await page.getByText("Lieber mit Terrasse", {exact:true}).waitFor();
  const countBeforeChatChoices = state.decisions.length;
  const searchChatInput = page.getByRole("textbox", {name:"Nachricht an NukNuk",exact:true});
  const sendSearchChat = page.getByRole("button", {name:"Nachricht senden",exact:true});
  await searchChatInput.fill("Erklär mir Quantenphysik");
  await sendSearchChat.click();
  await page.getByText(/Ich helfe dir, einen Ort für deinen nächsten Moment zu finden/).waitFor();
  assert.equal(state.decisions.length, countBeforeChatChoices);
  const tomorrow = "Morgen möchte ich mit meiner Tochter eine Aktivität haben";
  await searchChatInput.fill(tomorrow);
  await sendSearchChat.click();
  await page.getByRole("button", {name:"Bei dieser Suche bleiben",exact:true}).click();
  assert.equal(state.decisions.length, countBeforeChatChoices);
  await searchChatInput.fill(tomorrow);
  await sendSearchChat.click();
  await page.getByRole("button", {name:"Für den neuen Plan suchen",exact:true}).click();
  await page.getByTestId("wohin-result-card").filter({hasText:"Café Aktualisiert"}).first().waitFor();
  assert.equal(state.decisions.at(-1).naturalLanguage, tomorrow);
  await openWishEditor();
  await page.getByRole("textbox", {name:"Dein Suchwunsch",exact:true}).fill("ruhiges Café nach Reload");
  await page.getByRole("button", {name:"Orte finden",exact:true}).click();
  await page.getByTestId("wohin-result-card").filter({hasText:"Café Aktualisiert"}).first().waitFor();
  state.unavailable = true;
  const failureReport = page.waitForRequest(request => request.url().includes("/rpc/analytics_report_error_v1") && JSON.parse(request.postData() ?? "{}").p_error_type === "wohin_request_failed", {timeout:15000});
  await openWishEditor();
  await page.getByRole("button", { name:"Orte finden", exact: true }).click();
  await page.getByText("Bei der Suche hat’s gerade gehakt. Dein Wunsch bleibt hier – versuchen wir’s noch einmal?",{exact:true}).waitFor();
  await page.getByText("Orte zum Entdecken", {exact:true}).waitFor();
  await page.getByRole("button", {name:/Katalogort Bern/}).waitFor();
  assert.equal(await page.getByTestId("wohin-result-card").count(), 0, "a general catalog spot is never presented as a Decision match");
  const diagnostic = JSON.parse((await failureReport).postData());
  assert.equal(diagnostic.p_context.phase,"LOAD");
  assert.equal(diagnostic.p_context.http_status,503);
  assert.equal(diagnostic.p_message,"decision_service_unavailable");
  assert.equal(JSON.stringify(diagnostic).includes("ruhiges Café nach Reload"),false,"handled diagnostics never send the search text");
  assert.equal(state.unexpectedRemote.length, 0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(overflow, 0);

  await openWishEditor();
  await page.getByRole("textbox", {name:"Dein Suchwunsch",exact:true}).fill("Teriyaki essen in Bern, es muss aber ein Club in der Nacht sein");
  await page.getByRole("button", {name:"Orte finden",exact:true}).click();
  await page.getByRole("button", {name:/Testclub/}).waitFor();
  await page.getByRole("button", {name:"Asiatisch essen",exact:true}).waitFor();
  assert.equal(await page.getByText("Zoo mit Club im Namen",{exact:true}).count(), 0);
  await openWishEditor();
  state.unavailable = false;
  await page.getByRole("textbox", {name:"Dein Suchwunsch",exact:true}).fill("XYZ");
  const placeholderRequests = [];
  const recordPlaceholderRequest = request => {
    if (request.method() === "POST" && request.url().endsWith("/functions/v1/decision-v13")) placeholderRequests.push(request);
  };
  page.on("request", recordPlaceholderRequest);
  await page.getByRole("button", {name:"Orte finden",exact:true}).click();
  await page.getByRole("button", {name:"Kultur",exact:true}).waitFor();
  await page.getByText("Da brauche ich noch eine kleine Idee von dir. Worauf hast du Lust?",{exact:true}).waitFor();
  page.off("request", recordPlaceholderRequest);
  assert.equal(placeholderRequests.length, 0, "placeholder must reach the category chooser before any Decision request");
  assert.equal(await page.getByTestId("wohin-result-card").count(), 0);
  assert.equal(await page.getByRole("button", {name:/Testclub|Katalogort Bern/}).count(), 0);
  await page.getByRole("button", {name:"Kultur",exact:true}).click();
  assert.match(await page.getByRole("textbox", {name:"Dein Suchwunsch",exact:true}).inputValue(), /Kulturelles/);

  state.unavailable = false;
  await page.getByRole("button",{name:"Neue Suche",exact:true}).click();
  await page.getByRole("button",{name:"Letzte Anfragen öffnen",exact:true}).click();
  await page.getByText("Deine Ideen",{exact:true}).waitFor();
  const historySheet = page.getByRole("dialog");
  await historySheet.getByRole("button",{name:"Anfrage übernehmen: XYZ",exact:true}).waitFor();
  await historySheet.getByRole("button",{name:`Anfrage übernehmen: ${firstWish}`,exact:true}).waitFor();
  assert.ok(await historySheet.getByRole("button",{name:/^Anfrage übernehmen:/}).count() >= 3,"history retains several requests, including unsuccessful ones");
  const decisionsBeforeReuse = state.decisions.length;
  await historySheet.getByRole("button",{name:`Anfrage übernehmen: ${firstWish}`,exact:true}).click();
  await page.getByRole("textbox",{name:"Dein Suchwunsch",exact:true}).waitFor();
  assert.equal(await page.getByRole("textbox",{name:"Dein Suchwunsch",exact:true}).inputValue(),firstWish);
  assert.equal(state.decisions.length,decisionsBeforeReuse,"history only restores an editable wish; it never submits automatically");
  await page.getByRole("button",{name:"Letzte Anfragen öffnen",exact:true}).click();
  await page.getByRole("button",{name:"Anfrage löschen: XYZ",exact:true}).click();
  await page.getByRole("button",{name:"Abbrechen",exact:true}).click();
  assert.equal(await page.getByRole("dialog").getByRole("button",{name:"Anfrage übernehmen: XYZ",exact:true}).count(),1,"cancelling deletion keeps the request");
  await page.getByRole("button",{name:"Anfrage löschen: XYZ",exact:true}).click();
  await page.getByRole("button",{name:"Löschen bestätigen",exact:true}).click();
  await page.getByRole("button",{name:"Anfragen schliessen",exact:true}).click();
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Letzte Anfragen öffnen",exact:true}).click();
  await page.getByText("Deine Ideen",{exact:true}).waitFor();
  assert.equal(await page.getByRole("dialog").getByRole("button",{name:"Anfrage übernehmen: XYZ",exact:true}).count(),0,"removed requests stay removed after reload");
  await page.getByRole("button",{name:"Anfragen schliessen",exact:true}).click();
  await page.goto(appUrl, {waitUntil:"domcontentloaded"});
  await page.getByRole("textbox",{name:"Was willst du machen?",exact:true}).waitFor();
  assert.equal(await page.getByText("backyrd Momente,",{exact:true}).count(),0,"Home moments remain parked");
  assert.equal(await page.getByRole("button",{name:/Moment bei Café Aktualisiert/}).count(),0);
  assert.equal(await page.getByText("Verborgener Ort",{exact:true}).count(),0,"Home never displays safety-hidden Moments");
  await page.getByText("ackyrd",{exact:true}).waitFor({state:"detached"});
  await page.getByText("Deine letzte Suche",{exact:true}).waitFor();
  await page.getByText("ruhiges Café nach Reload",{exact:true}).waitFor();
  const recentRail = page.getByLabel("Deine letzte Suche: ruhiges Café nach Reload",{exact:true});
  await recentRail.getByRole("button",{name:/Café Aktualisiert öffnen/}).first().waitFor();
  await recentRail.getByText("Geschlossen",{exact:true}).first().waitFor();
  assert.equal(await recentRail.getByText("Öffnungszeiten unbekannt",{exact:true}).count(),0,"Home must use confirmed canonical hours even when old spot_hours is empty");
  const recentLabels = await recentRail.getByRole("button").evaluateAll(nodes=>nodes.map(node=>node.getAttribute("aria-label")));
  assert.match(recentLabels[0],/Café Aktualisiert/);
  assert.match(recentLabels[1],/Café Alternative/);
  const newRail = page.getByLabel("Neu auf Backyrd",{exact:true});
  const newLabels = await newRail.getByRole("button").evaluateAll(nodes=>nodes.map(node=>node.getAttribute("aria-label")));
  assert.match(newLabels[0],/Café Fünfte Wahl/);
  assert.match(newLabels.at(-1),/Café Aktualisiert/);
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) {
    for (const [width,height] of [[320,568],[430,932]]) {
      await page.setViewportSize({width,height});
      await newRail.getByRole("button").first().scrollIntoViewIfNeeded();
      await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/home-new-and-recent-${width}.png`,fullPage:true});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),0);
      await recentRail.getByRole("button").first().scrollIntoViewIfNeeded();
      await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/home-last-search-${width}.png`});
    }
    await page.setViewportSize({width:390,height:844});
  }
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/connected-home-390.png`,fullPage:true});
  await page.getByRole("tab",{name:"Momente",exact:true}).click();
  await page.getByRole("button",{name:"Momentdetails anzeigen",exact:true}).first().click();
  await page.getByRole("button",{name:"Ähnliche Orte finden",exact:true}).first().click();
  await page.getByRole("heading",{name:"Wie wär’s hier?",exact:true}).waitFor();
  assert.equal(state.decisions.at(-1).naturalLanguage,"Ich suche einen Ort (Café) mit dieser Atmosphäre: Gemütlich, Ruhig in Bern.");
  await page.getByRole("button",{name:"Café Aktualisiert: Ort ansehen",exact:true}).click();
  await page.getByText("DEIN PLAN MIT NUKNUK",{exact:true}).waitFor();
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/connected-place-390.png`});
  // A direct visit has no personalized rationale, even for the same place.
  await page.goto(`${appUrl}/spot/22222222-2222-4222-a222-000000000001`,{waitUntil:"domcontentloaded"});
  await page.getByText("Café Aktualisiert",{exact:true}).first().waitFor();
  assert.equal(await page.getByText("DEIN PLAN MIT NUKNUK",{exact:true}).count(),0);

  await page.getByText("ackyrd",{exact:true}).waitFor({state:"detached"});
  assert.match(page.url(), /\/spot\/22222222/);
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/direct-place-390.png`});
  // A failed write never turns the save heart into a successful state.
  const detailFavoriteWrites=state.favoriteWrites;
  state.favoriteFail = true;
  const [deniedFavorite] = await Promise.all([
    page.waitForResponse(response => response.url().includes("/rest/v1/favorites") && response.request().method() === "POST"),
    page.getByRole("button",{name:"Ort speichern",exact:true}).click(),
  ]);
  assert.equal(deniedFavorite.status(),403);
  await page.getByRole("button",{name:"Ort speichern",exact:true}).waitFor();
  state.favoriteFail = false;
  await page.getByRole("button",{name:"Ort speichern",exact:true}).click();
  await page.getByRole("button",{name:"Ort nicht mehr speichern",exact:true}).waitFor();
  assert.equal(state.favoriteWrites,detailFavoriteWrites+2);
  state.visibilityFail = true;
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByText("Momente konnten nicht geladen werden",{exact:true}).waitFor();
  assert.equal(await page.getByText("MUST NEVER BE DISPLAYED",{exact:true}).count(),0,"a visibility outage fails closed");
  state.visibilityFail = false;
  state.placeUnavailable = true;
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByText("Ort gerade nicht verfügbar",{exact:true}).waitFor();
  state.placeUnavailable = false;
  await page.getByRole("button",{name:"Erneut laden",exact:true}).first().click();
  await page.getByText("Café Aktualisiert",{exact:true}).first().waitFor();
  await page.goto(`${appUrl}/search?search=Alternative`,{waitUntil:"domcontentloaded"});
  await page.getByRole("textbox",{name:"Orte suchen",exact:true}).waitFor();
  assert.equal(await page.getByRole("textbox",{name:"Orte suchen",exact:true}).inputValue(),"Alternative");
  await page.getByRole("button",{name:"Café Alternative öffnen",exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Café Aktualisiert öffnen",exact:true}).count(),0);

  // Explicit sharing reaches the common confirmation only after successful synthetic finalization.
  await page.goto(appUrl,{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Moment mit Foto festhalten",exact:true}).click();
  await page.getByRole("button",{name:"Gemütlich",exact:true}).click();
  await page.getByRole("button",{name:"Ort selbst wählen",exact:true}).click();
  await page.getByRole("textbox",{name:"Ort für deinen Moment suchen",exact:true}).fill("Café");
  await page.getByRole("button",{name:"Café Moment · Testgasse 1",exact:true}).click();
  assert.equal(momentPublishes,0);
  state.allowSyntheticMoment=true;
  await page.getByRole("button",{name:"Moment teilen",exact:true}).click();
  await page.getByText("Dein Moment ist geteilt.",{exact:true}).waitFor();
  assert.equal(momentPublishes,1);
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) {
    await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/connected-shared-390.png`});
    await page.setViewportSize({width:320,height:568});
    await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/connected-shared-320.png`});
    await page.setViewportSize({width:430,height:932});
    await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/connected-shared-430.png`});
  }
  await page.getByRole("button",{name:"Zur Startseite",exact:true}).click();
  await page.getByRole("textbox",{name:"Was willst du machen?",exact:true}).waitFor();

  // The server's held/unknown states must never show a false publication confirmation.
  for (const status of ["PENDING_REVIEW", "UNKNOWN"]) {
    state.publicationStatus=status;state.publicationReadFail=status === "UNKNOWN";
    const before=momentPublishes;
    await page.getByRole("button",{name:"Moment mit Foto festhalten",exact:true}).click();
    await page.getByRole("button",{name:"Gemütlich",exact:true}).click();
    await page.getByRole("button",{name:"Ort selbst wählen",exact:true}).click();
    await page.getByRole("textbox",{name:"Ort für deinen Moment suchen",exact:true}).fill("Café");
    await page.getByRole("button",{name:"Café Moment · Testgasse 1",exact:true}).click();
    await page.getByRole("button",{name:"Moment teilen",exact:true}).click();
    await page.getByText(status === "PENDING_REVIEW" ? "Dein Beitrag wird geprüft." : "Dein Beitrag ist gespeichert.",{exact:true}).waitFor();
    assert.equal(await page.getByText("Dein Moment ist geteilt.",{exact:true}).count(),0);
    await page.getByRole("button",{name:status === "PENDING_REVIEW" ? "Prüfung ansehen" : "Safety Center öffnen",exact:true}).waitFor();
    assert.equal(momentPublishes,before+1,"status failure must not duplicate the committed review");
    if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/review-${status.toLowerCase()}-390.png`});
    if (status === "PENDING_REVIEW") {
      await page.getByRole("button",{name:"Prüfung ansehen",exact:true}).click();
      await page.getByText("In Prüfung",{exact:true}).waitFor();
      await page.getByText("Noch nicht öffentlich · menschliche Prüfung steht aus",{exact:true}).waitFor();
      assert.equal(await page.getByText("Entschieden",{exact:true}).count(),0);
      if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/review-safety-pending-390.png`});
      await page.goto(appUrl,{waitUntil:"domcontentloaded"});
    } else await page.getByRole("button",{name:"Zur Startseite",exact:true}).click();
    await page.getByRole("textbox",{name:"Was willst du machen?",exact:true}).waitFor();
  }
  state.publicationStatus="PUBLISHED";state.publicationReadFail=false;

  const loginContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await loginContext.route(`${endpoint}/**`, remoteFixture);
  const loginPage = await loginContext.newPage();
  await loginPage.goto(`${appUrl}/auth/login`, { waitUntil: "domcontentloaded" });
  await loginPage.getByLabel("E-Mail", { exact: true }).fill("synthetic@example.invalid");
  await loginPage.getByLabel("Passwort", { exact: true }).fill("synthetic-password");
  await loginPage.getByRole("button",{name:"Passwort anzeigen",exact:true}).click();
  assert.equal(await loginPage.getByLabel("Passwort", { exact: true }).evaluate(node => node.type),"text");
  await loginPage.getByRole("button",{name:"Passwort verbergen",exact:true}).click();
  assert.equal(await loginPage.getByLabel("Passwort", { exact: true }).evaluate(node => node.type),"password");
  await loginPage.getByText("Einloggen", { exact: true }).last().click();
  await loginPage.waitForFunction(() => window.localStorage.getItem("sb-example-auth-token") !== null);
  assert.equal(passwordLogins, 1);
  const recoveryPage = await loginContext.newPage();
  await recoveryPage.goto(`${appUrl}/auth/forgot-password`,{waitUntil:"domcontentloaded"});
  await recoveryPage.getByRole("button",{name:"Link senden",exact:true}).waitFor();
  await recoveryPage.getByText("ackyrd",{exact:true}).waitFor({state:"detached"});
  for (const [width,height] of [[320,568],[430,932]]) {
    await recoveryPage.setViewportSize({width,height});
    assert.equal(await recoveryPage.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),0);
    if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await recoveryPage.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/password-recovery-${width}.png`});
  }
  await loginContext.close();

  await page.goto(`${appUrl}/events/33333333-3333-4333-a333-333333333333`,{waitUntil:"domcontentloaded"});
  await page.getByText("Open Court Testevent",{exact:true}).waitFor();
  await page.getByText("ackyrd",{exact:true}).waitFor({state:"detached"});
  await page.getByRole("button",{name:"Route zum Event",exact:true}).waitFor();
  await page.getByRole("link",{name:"Infos zur Absage",exact:true}).waitFor();
  assert.equal(await page.getByText("Tickets ansehen",{exact:true}).count(),0);
  await page.getByRole("button",{name:"Event teilen",exact:true}).waitFor();
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/cancelled-event-390.png`});

  // A delayed failed send must not replace edits in the live composer.
  await page.goto(`${appUrl}/messages/55555555-5555-4555-a555-555555555555`,{waitUntil:"domcontentloaded"});
  await page.getByText("Chat konnte nicht geladen werden",{exact:true}).waitFor();
  assert.equal(await page.getByPlaceholder("Nachricht schreiben …",{exact:true}).count(),0);
  chatLoadFail=false;
  await page.getByRole("button",{name:"Erneut versuchen",exact:true}).click();
  const chatInput=page.getByPlaceholder("Nachricht schreiben …",{exact:true});
  await chatInput.waitFor();
  await page.getByText("ackyrd",{exact:true}).waitFor({state:"detached"});
  const waitForSend=async count=>{
    for(let attempt=0;attempt<100&&chatSends.length<count;attempt++)await page.waitForTimeout(50);
    assert.equal(chatSends.length,count);
  };
  const sendChat=page.getByRole("button",{name:"Nachricht senden",exact:true});
  await chatInput.fill("Erste Nachricht");await sendChat.click();await waitForSend(1);
  assert.equal(await sendChat.isEnabled(),false);
  assert.equal(await page.getByRole("button",{name:"Foto aufnehmen",exact:true}).isEnabled(),false);
  await chatInput.fill("Neuer Entwurf");finishChatRequest(false);
  await page.waitForFunction(()=>document.querySelector('[aria-label="Nachricht senden"]')?.getAttribute('aria-disabled')!=="true");
  assert.equal(await chatInput.inputValue(),"Neuer Entwurf");
  await sendChat.click();await waitForSend(2);finishChatRequest(false);
  await page.waitForFunction(()=>document.querySelector('[aria-label="Nachricht senden"]')?.getAttribute('aria-disabled')!=="true");
  assert.equal(await chatInput.inputValue(),"Neuer Entwurf");
  await sendChat.click();await waitForSend(3);
  assert.equal(chatSends[1].p_client_request_id,chatSends[2].p_client_request_id,"retry reuses the server idempotency key");
  await chatInput.fill("Schon der nächste");finishChatRequest(true);
  await page.getByText("Neuer Entwurf",{exact:true}).waitFor();
  assert.equal(await chatInput.inputValue(),"Schon der nächste","success preserves the next draft too");
  if(process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR)await page.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/chat-draft-recovery-390.png`});

  // Safety still blocks interaction and screen-reader targets while navigation stays mounted.
  state.locked = true;
  await page.goto(`${appUrl}/spot/22222222-2222-4222-a222-000000000001`,{waitUntil:"domcontentloaded"});
  await page.getByText("Dein Backyrd-Account ist gesperrt",{exact:true}).waitFor();
  await page.getByText("ackyrd",{exact:true}).waitFor({state:"detached"});
  assert.equal(await page.getByRole("button",{name:"Ort speichern",exact:true}).count(),0,"locked content is inaccessible behind the safety overlay");
  state.locked = false;
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Ort speichern",exact:true}).waitFor();

  // Utility screens share readable appearance tokens and keep long titles intact.
  for (const [path, title] of [
    ["/settings", "Einstellungen"],
    ["/settings/privacy", "Sichtbarkeit"],
    ["/profile/history", "Deine Entdeckungen"],
    ["/safety-notifications", "Mitteilungen"],
    ["/privacy-consent", "Datenschutz"],
    ["/privacy-consents", "Deine Freigaben"],
    ["/privacy-history", "Deine Entscheidungen"],
    ["/privacy-legal-documents", "Dokumente"],
    ["/privacy-data-rights", "Meine Daten"],
    ["/safety-center", "Sicherheit & Support"],
    ["/safety/account-status", "Dein Konto-Status"],
    ["/users/search", "Leute entdecken"],
    ["/messages", "Nachrichten"],
    ["/achievements", "Deine Erfolge"],
  ]) {
    await page.goto(`${appUrl}${path}`, {waitUntil:"domcontentloaded"});
    const heading = page.getByRole("heading", {name:title,exact:true});
    await heading.waitFor();
    await page.getByTestId("startup-splash").waitFor({state:"hidden"});
    for (const width of [320, 430]) {
      await page.setViewportSize({width,height:844});
      for (const mode of ["light", "dark"]) {
        await page.emulateMedia({colorScheme:mode});
        const expected = mode === "light" ? "rgb(242, 242, 247)" : "rgb(0, 0, 0)";
        await page.waitForFunction(background => {
          let node = document.elementFromPoint(2,400);
          while (node) {
            const color = getComputedStyle(node).backgroundColor;
            if (color !== "rgba(0, 0, 0, 0)" && color !== "transparent") return color === background;
            node = node.parentElement;
          }
          return false;
        }, expected);
        const headingColor = mode === "light" ? "rgb(17, 17, 20)" : "rgb(245, 245, 247)";
        await page.waitForFunction(({title,color}) => [...document.querySelectorAll('[role="heading"]')].some(node => node.textContent === title && getComputedStyle(node).color === color), {title,color:headingColor});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),0,`${path}: no horizontal overflow`);
        const metrics = await heading.evaluate(node => {
          const style = getComputedStyle(node);
          const measure = document.createElement("canvas").getContext("2d");
          measure.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          return {font:style.fontFamily, color:style.color, available:node.getBoundingClientRect().width,
            longest:Math.max(...node.textContent.split(/\s+/).map(word=>measure.measureText(word).width))};
        });
        assert.ok(!metrics.font.includes("DMSerif"),`${path}: canonical sans-serif heading`);
        assert.equal(metrics.color,mode === "light" ? "rgb(17, 17, 20)" : "rgb(245, 245, 247)");
        assert.ok(metrics.longest <= metrics.available+2,`${path}: words remain whole at ${width}px`);
      }
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:"dark"});
  await page.goto(`${appUrl}/profile`,{waitUntil:"domcontentloaded"});
  await page.getByRole('button', { name: 'NukNuk Feedback öffnen', exact: true }).click();
  await page.getByRole('switch', { name: 'Beta-Suchverlauf erlauben', exact: true }).waitFor();
  assert.equal(await page.getByRole('switch', { name: 'Beta-Suchverlauf erlauben', exact: true }).isChecked(), false);
  await page.getByRole('switch', { name: 'Beta-Suchverlauf erlauben', exact: true }).click();
  await page.getByText('Deine nächsten Suchen erscheinen hier. Frühere Anfragen werden nicht nachträglich gespeichert.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Suche prüfen: Mit em Zug nach Zug zum Zmittag', exact: true }).count(), 0);
  // A new synthetic Decision arrives after consent, not a backfilled old query.
  betaFeedback.historyAvailable = true;
  await page.reload();
  await page.getByRole('button', { name: 'Suche prüfen: Mit em Zug nach Zug zum Zmittag', exact: true }).click();
  await page.getByText('Suchort: Zug', { exact: true }).waitFor();
  await page.getByText('Wichtig: Mahlzeit: Mittagessen', { exact: true }).waitFor();
  await page.getByText('1. Synthetisches Restaurant · Zug', { exact: true }).waitFor();
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/beta-feedback-understanding-390.png` });
  const feedbackShortcut = page.getByRole('button', { name: 'Feedback geben', exact: true });
  assert.equal(await feedbackShortcut.isVisible(), true, 'feedback has a visible entry point');
  assert.equal(await page.getByRole('textbox', { name: 'Dein detailliertes Feedback', exact: true }).count(), 0, 'no sentiment is preselected');
  await feedbackShortcut.click();
  await page.getByRole('button', { name: 'Falsch verstanden', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Feedback senden', exact: true }).isDisabled(), true, 'a negative rating needs an explanation');
  const betaMessage = page.getByRole('textbox', { name: 'Dein detailliertes Feedback', exact: true });
  const betaCorrection = page.getByRole('textbox', { name: 'Deine Korrektur', exact: true });
  await betaMessage.fill('Der Ort ist Zug, keine Fahrt nach Zürich.');
  await betaCorrection.fill('Restaurant in Zug');
  betaFeedback.fail = true;
  await page.getByRole('button', { name: 'Feedback senden', exact: true }).click();
  await page.getByText('Nicht gespeichert. Deine Eingaben bleiben erhalten. Bitte prüfe die Verbindung und versuche es erneut.', { exact: true }).waitFor();
  assert.equal(await betaCorrection.inputValue(), 'Restaurant in Zug', 'feedback failures preserve the correction');
  betaFeedback.fail = false;
  await page.getByRole('button', { name: 'Feedback senden', exact: true }).click();
  await page.getByText('Danke. Deine Rückmeldung ist gespeichert und wird geprüft.', { exact: true }).waitFor();
  assert.equal(betaFeedback.submissions[0].p_training_allowed, false, 'training is opt-in');
  await page.getByRole('switch', { name: 'Einwilligung zur Modellverbesserung', exact: true }).click();
  await page.getByRole('switch', { name: 'Diese Rückmeldung zum Training freigeben', exact: true }).click();
  await betaMessage.fill('Diese korrigierte Anfrage darf geprüft werden.');
  await betaCorrection.fill('Restaurant in Zug');
  await page.getByRole('button', { name: 'Feedback senden', exact: true }).click();
  await page.getByRole('button', { name: 'Trainingsfreigabe widerrufen', exact: true }).waitFor();
  assert.equal(betaFeedback.submissions[1].p_training_allowed, true);
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/beta-feedback-390.png`, fullPage: true });
  await page.getByRole('button', { name: 'Trainingsfreigabe widerrufen', exact: true }).click();
  await page.getByText('Die Freigabe für künftige Trainings wurde entfernt.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Trainingsfreigabe widerrufen', exact: true }).count(), 0);
  await page.getByRole('button', { name: 'Zurück zum Feedback-Verlauf', exact: true }).click();
  await page.getByRole('switch', { name: 'Beta-Suchverlauf erlauben', exact: true }).click();
  await page.getByText('Suchprotokolle und offene Trainingsfreigaben wurden entfernt.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Suche prüfen: Mit em Zug nach Zug zum Zmittag', exact: true }).count(), 0);

  await page.goto(`${appUrl}/profile`, { waitUntil: 'domcontentloaded' });
  await page.getByRole("button",{name:"Profil bearbeiten",exact:true}).click();
  const publicName = page.getByRole("textbox",{name:"Öffentlicher Name",exact:true});
  await publicName.waitFor();
  assert.equal(await publicName.inputValue(),"Lea");
  for(const field of ["Vorname","Nachname","Benutzername","Deine Stadt","Local seit","Über dich","Deine Interessen","Deine Moods","Instagram","Website"]){
    assert.equal(await page.getByRole("textbox",{name:field,exact:true}).count(),1,`persistent labelled profile field: ${field}`);
  }
  await publicName.fill("Lea mit neuem Namen");
  page.once("dialog",dialog=>dialog.dismiss());
  await page.getByRole("button",{name:"Profilbearbeitung schliessen",exact:true}).click();
  assert.equal(await publicName.inputValue(),"Lea mit neuem Namen","cancelled discard preserves edits");
  page.once("dialog",dialog=>dialog.accept());
  await page.getByRole("button",{name:"Profilbearbeitung schliessen",exact:true}).click();
  await publicName.waitFor({state:"hidden"});
  await page.goto(`${appUrl}/privacy-legal-documents`,{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Test-Datenschutzhinweis, Version fixture-1",exact:true}).click();
  await page.getByRole("heading",{name:"Deine Daten",exact:true}).waitFor();
  assert.equal(await page.getByText("Testtext",{exact:true}).count(),1,"document emphasis keeps its exact words");
  assert.equal(await page.getByText("• Deine erste Information",{exact:true}).count(),1,"document list keeps its exact text");
  assert.equal(await page.getByText("# Deine Daten",{exact:true}).count(),0,"document headings render without raw Markdown syntax");
  state.accountUtilityUnavailable = true;
  for(const [path,errorTitle,retryLabel,loadingTitle] of [
    ["/privacy-consents","Einwilligungen nicht verfügbar","Noch einmal","Einwilligungen werden geladen"],
    ["/privacy-history","Verlauf nicht verfügbar","Noch einmal","Verlauf wird geladen"],
    ["/privacy-legal-documents","Dokumente nicht verfügbar","Noch einmal","Dokumente werden geladen"],
    ["/privacy-data-rights","Meine Daten nicht geladen","Noch einmal versuchen","Deine Daten werden geladen"],
    ["/safety/account-status","Konto-Status nicht verfügbar","Erneut versuchen","Account-Status wird geladen"],
  ]) {
    state.accountUtilityUnavailable = true;
    await page.goto(`${appUrl}${path}`,{waitUntil:"domcontentloaded"});
    await page.getByText(errorTitle,{exact:true}).waitFor();
    if(path==="/safety/account-status")assert.equal(await page.getByText("Keine Einträge im Verlauf",{exact:true}).count(),0,"a failed status read never claims an empty enforcement history");
    state.accountUtilityUnavailable = false;
    await page.getByRole("button",{name:retryLabel,exact:true}).click();
    await page.getByText(errorTitle,{exact:true}).waitFor({state:"hidden"});
    await page.getByText(loadingTitle,{exact:true}).waitFor({state:"hidden"});
  }
  let releaseFeed;
  const heldFeed = new Promise(resolve=>{releaseFeed=resolve;});
  const feedPath = `${endpoint}/rest/v1/rpc/get_social_feed_v2`;
  await context.route(feedPath,async route=>{await heldFeed;await remoteFixture(route);});
  await page.goto(`${appUrl}/feed`,{waitUntil:"domcontentloaded"});
  const momentModes = page.getByRole("tablist").filter({has:page.getByRole("tab",{name:"Dein Kreis",exact:true})});
  await momentModes.getByRole("tab",{name:"Entdecken",exact:true}).waitFor();
  await page.getByTestId("startup-splash").waitFor({state:"hidden"});
  const loadingHeader = await momentModes.boundingBox();
  releaseFeed();
  await page.getByRole("button",{name:"Momentdetails anzeigen",exact:true}).first().waitFor();
  const readyHeader = await momentModes.boundingBox();
  assert.ok(Math.abs(loadingHeader.y-readyHeader.y)<1,"Moments keeps one header across loading and content");
  await context.unroute(feedPath);

  state.legalUnavailable = true;
  await page.goto(`${appUrl}/settings`,{waitUntil:"domcontentloaded"});
  await page.getByRole("alert").getByText("Verbindung unterbrochen",{exact:true}).waitFor();
  await page.getByTestId("startup-splash").waitFor({state:"hidden"});
  assert.equal(await page.getByRole("button",{name:"Zurück zum Profil",exact:true}).count(),0,"failed legal checks keep protected content inaccessible");
  const retryLegal=page.getByRole("button",{name:"Erneut versuchen",exact:true});
  const recoveryBounds=await retryLegal.boundingBox();
  assert.ok(recoveryBounds.y>44 && recoveryBounds.y+recoveryBounds.height<844,"legal recovery stays in the safe viewport");
  state.legalUnavailable=false;
  await retryLegal.click();
  await page.getByRole("textbox",{name:"Was willst du machen?",exact:true}).waitFor();
  assert.equal(await page.getByRole("alert").getByText("Verbindung unterbrochen",{exact:true}).count(),0,"retry restores the app after a successful legal check");

  await page.goto(`${appUrl}/wohin`,{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Letzte Anfragen öffnen",exact:true}).click();
  await page.getByRole("button",{name:"Verlauf leeren",exact:true}).click();
  await page.getByRole("button",{name:"Abbrechen",exact:true}).click();
  assert.ok(await page.getByRole("dialog").getByRole("button",{name:/^Anfrage übernehmen:/}).count()>0,"clearing history also requires confirmation");
  await page.getByRole("button",{name:"Verlauf leeren",exact:true}).click();
  await page.getByRole("button",{name:"Löschen bestätigen",exact:true}).click();
  await page.getByText("Platz für deine nächsten Ideen.",{exact:true}).waitFor();
  await page.getByRole("button",{name:"Anfragen schliessen",exact:true}).click();
  await page.reload({waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Letzte Anfragen öffnen",exact:true}).click();
  await page.getByText("Platz für deine nächsten Ideen.",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:/^Anfrage übernehmen:/}).count(),0,"cleared history remains empty across reload");
  await page.getByRole("button",{name:"Anfragen schliessen",exact:true}).click();
  await page.getByTestId("wohin-recent-requests").waitFor({state:"hidden"});

  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await guestContext.route(`${endpoint}/**`, remoteFixture);
  const guestPage = await guestContext.newPage();
  await guestPage.goto(appUrl, { waitUntil: "domcontentloaded" });
  await guestPage.getByText("Erst einmal Orte entdecken", { exact: true }).click();
  const guestSearch = guestPage.getByRole("textbox", { name: "Was willst du machen?", exact: true });
  await guestSearch.waitFor();
  await guestSearch.fill("Café");
  await guestSearch.press("Enter");
  await guestPage.getByRole("textbox", { name: "Orte suchen", exact: true }).waitFor();
  assert.equal(await guestPage.getByRole("tab", { name: "Wohin", exact: true }).count(), 0, "personalized Decision tab is unavailable to guests");
  await guestContext.close();

  // Aborting a slow search removes playback immediately; its late answer cannot return.
  await page.goto(`${appUrl}/wohin`, { waitUntil: "domcontentloaded" });
  const cancelledWish = "Nur für den lokalen Abbruchtest Kaffee trinken";
  await page.getByRole("textbox", { name: "Dein Suchwunsch", exact: true }).fill(cancelledWish);
  const releaseCancelled = holdDecisionResponse(cancelledWish);
  try {
    await page.getByRole("button", { name: "Orte finden", exact: true }).click();
    await page.getByRole("progressbar", { name: "NukNuk denkt über passende Orte nach." }).waitFor();
    await page.getByRole("button", { name: "Wunsch anpassen", exact: true }).click();
    assert.equal(await page.getByTestId("nuknuk-motion-figure").count(), 0);
  } finally { releaseCancelled(); }
  await page.waitForTimeout(500);
  assert.equal(await page.getByRole("textbox", { name: "Dein Suchwunsch", exact: true }).inputValue(), cancelledWish);
  assert.equal(await page.getByTestId("wohin-result-card").count(), 0, "a cancelled response never replaces the edited wish");

  process.stdout.write(`${JSON.stringify({ suite: "product-wohin-web-bundle", canonicalRiveLoading: true, staticReduceMotion: true, animationAbortCleanup: true, status: "PASS", realExistingApp: true, localSyntheticTransport: true, passwordLogin: true, authenticatedSession: true, guestDiscovery: true, cameraFirstDraft: true, manualPlaceWithoutLocation: true, moodsPreservedOnPlaceChoice: true, noAutomaticMomentPublishing: true, explicitMomentConfirmation: true, heldPublicationAndStatusOutage: true, pendingHumanReviewInSafetyCenter: true, connectedMomentDiscovery: true, groundedPlaceContext: true, directPlaceHasNoPersonalClaim: true, homeSafetyVisibility: true, protectedDraftDiscard: true, favoriteWriteRecovery: true, placeSafetyFailClosed: true, unavailablePlaceRetry: true, forwardedPlaceSearch: true, passwordVisibility: true, safetyLockPreserved: true, passwordRecoverySmallLarge: true, cancelledEventActions: true, chatLoadRecovery: true, chatDraftFailureRecovery: true, chatRetryIdempotency: true, chatPendingEditPreserved: true, decisionRequests: state.decisions.length, fiveServerRankedCandidates: true, verticalSpotList: true, fullScreenSwipe: true, touchSwipeVerified: true, viewPreferencePersists: true, resultFavoriteRecovery: true, currentOpeningAndVisitTimeSeparate: true, preciseModelFailureRecovery: true, manualRetryOnly: true, persistentConversation: true, requestHistory: true, requestReuseRequiresSend: true, requestDeletionPersists: true, composerGrowsAndShrinks: true, compactViewport: true, offscreenImpressionsSuppressed: true, noGuidedIntentLeak: true, consentTransition: true, reload: true, worldReaderVisibilityFixture: true, unavailableShowsCatalogWithoutDecisionMatch: true, utilityAppearanceSmallLarge: true, wholeUtilityTitleWords: true, stableMomentHeader: true, profileFeedback: true, feedbackRetryPreservesCorrection: true, explicitTrainingPermission: true, feedbackWithdrawal: true, historyOptIn: true, historyWithdrawal: true, productionActions: 0 })}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  if (process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR) {
    for (const ctx of browser.contexts()) for (const [index, tab] of ctx.pages().entries()) await tab.screenshot({path:`${process.env.BACKYRD_PRODUCT_SCREENSHOT_DIR}/failure-${index}.png`,timeout:5000}).catch(()=>undefined);
  }
  throw error;
} finally {
  await browser.close();
  await new Promise((closed) => server.close(closed));
}
