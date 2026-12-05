import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ACCEPTED_SOURCE_POLICY, REGISTRY_V2_4_PLACE_TYPES as PLACE_TYPES, PRIMARY_CATEGORIES, PRIMARY_VISIT_PURPOSES, WORLD_KNOWLEDGE_PORT_VERSION, buildWorldKnowledgeSnapshot, parseBuildWorldKnowledgeInput, resolutionRequest, resolveWorldKnowledge } from "@backyrd/world-knowledge-core";
import { canonicalBytes as userCanonicalBytes, contentHash as userContentHash, parseRelevantUserProjection, projectionHashBody } from "@backyrd/user-intelligence-vnext-core";
import {
  DECISION_PRODUCT_EVALUATION_POLICY, DECISION_PRODUCT_EVALUATION_RELEASE, DECISION_PRODUCT_INTENT_POLICY, DECISION_PRODUCT_RANKING_POLICY, PRODUCT_V1_INTENT_MAPPINGS,
  DecisionProductCandidateAssessmentSchema, DecisionProductContextSchema, DecisionProductEvaluationSchema, DecisionProductRequestSchema, DecisionProductWorldCohortSchema, PRODUCT_DECISION_VERSIONS,
  buildDecisionInteractionLearningEvent, buildDecisionProductExecution,
  canonicalJson, contentHash, createDecisionProductHttpHandler,
  createDecisionProductEvaluator, evaluateProductV1IntentClassification, inferProductV1Intent, PRODUCT_INTENT_DOMAINS, PRODUCT_INTENT_LEXICON, PRODUCT_INTENT_ONTOLOGY, productRetrievalIntent, resolveDecisionProductContext, resolveProductV1Intent, validateDecisionProductReplay, validateDecisionProductExecution, withContentHash,
} from "../dist/index.js";

const ACTOR = Object.freeze({ userId: "product-user", subjectBindingHash: "2".repeat(64), authenticationContextHash: "3".repeat(64), sessionBindingHash: "4".repeat(64), sessionId: "product-session" });
const SERVER_TIME = "2026-09-18T18:00:00.000Z";

function productRequest(text, suffix = "base", overrides = {}) {
  return DecisionProductRequestSchema.parse({
    contractVersion: PRODUCT_DECISION_VERSIONS.request,
    requestId: `product-request-${suffix}`,
    idempotencyKey: `product-idempotency-${suffix}`,
    naturalLanguage: text,
    explicit: {},
    alternativeRequested: false,
    previouslyPresentedCandidateIds: [],
    rejectedCandidateIds: [],
    ...overrides,
  });
}

test("free-text Sunday coffee resolves the next Zurich Sunday without guided intent", () => {
  const request = productRequest("Sonntag gemütlich Kaffee trinken", "sunday-coffee");
  const context = resolveDecisionProductContext(request, { authorizedCity: "Basel", serverTime: "2026-09-19T19:52:00.000Z" });
  assert.equal(context.primaryIntent, "COFFEE");
  assert.equal(context.dateTime.localDate, "2026-09-20");
  assert.deepEqual(context.softPreferences, ["ATMOSPHERE_QUIET"]);
  const localMidnight = resolveDecisionProductContext(productRequest("Kaffee trinken", "local-midnight"), { authorizedCity: "Basel", serverTime: "2026-09-19T22:30:00.000Z" });
  assert.equal(localMidnight.dateTime.localDate, "2026-09-20");
});

test("semantic request context keeps the Swiss day, evening and family signals separate", () => {
  const rainy = productRequest("Ausflug mit meiner 4 jährigen Tochter bei Regen heute Abend", "rainy-family", {
    explicit: { primaryIntent: "ACTIVITY_EXPERIENCE", hardConstraints: ["INDOOR_REQUIRED"], softPreferences: ["WK:context.visit_situations:FAMILY"] },
  });
  const context = resolveDecisionProductContext(rainy, { authorizedCity: "Basel", serverTime: "2026-10-03T12:00:00.000Z" });
  assert.equal(context.dateTime.localDate, "2026-10-03");
  assert.equal(context.dateTime.dayPhase, "EVENING");
  assert.equal(context.group.minimumAge, 4);
  assert.equal(context.group.companionType, "FAMILY");
  assert.ok(context.hardConstraints.includes("OPEN_ON_REQUESTED_DAY"));
  assert.ok(context.hardConstraints.includes("INDOOR_REQUIRED"));
  const tomorrow = resolveDecisionProductContext(productRequest("morgen Abend mit den homies", "tomorrow-friends", {
    explicit: { primaryIntent: "DRINKS", softPreferences: ["WK:context.visit_situations:FRIENDS_GROUP"] },
  }), { authorizedCity: "Basel", serverTime: "2026-10-03T12:00:00.000Z" });
  assert.equal(tomorrow.dateTime.localDate, "2026-10-04");
  assert.equal(tomorrow.dateTime.dayPhase, "EVENING");
  assert.equal(tomorrow.group.companionType, "FRIENDS_GROUP");
  const requiredContext = resolveDecisionProductContext(productRequest("Date in einer Bar", "required-context", {
    explicit: { primaryIntent: "DRINKS", hardConstraints: [
      "WK_REQUIRED:G1:context.visit_situations:DATE_PAIR",
      "WK_REQUIRED:G2:context.typical_dayparts:EVENING",
    ] },
  }), { authorizedCity: "Basel", serverTime: "2026-10-03T12:00:00.000Z" });
  assert.equal(requiredContext.group.companionType, "DATE_PAIR");
  assert.equal(requiredContext.dateTime.dayPhase, "EVENING");
});

test("the Product intent lexicon recognizes concrete food, drink, sport, culture, nature and activity requests", () => {
  const examples = [
    ["Bier trinken in Basel", "DRINKS"],
    ["Lust auf ein IPA", "DRINKS"],
    ["Tacos essen", "EAT"],
    ["Ramen in Basel", "EAT"],
    ["Ping Pong spielen", "SPORT_MOVEMENT"],
    ["Badminton trainieren", "SPORT_MOVEMENT"],
    ["ins Museum", "CULTURE_ART"],
    ["im Wald spazieren", "NATURE_ANIMAL_EXPERIENCE"],
    ["Escape Room", "ACTIVITY_EXPERIENCE"],
    ["Espresso trinken", "COFFEE"],
  ];
  for (const [text, expected] of examples) {
    const request = productRequest(text, text.replaceAll(" ", "-").toLowerCase());
    assert.equal(inferProductV1Intent(text), expected, text);
    assert.equal(productRetrievalIntent(request), expected, text);
    assert.equal(resolveDecisionProductContext(request, { authorizedCity: "Basel", serverTime: SERVER_TIME }).primaryIntent, expected, text);
  }
});

test("the Product intent lexicon respects negation and does not invent a winner for equally strong mixed intents", () => {
  assert.equal(inferProductV1Intent("Kein Bier, sondern Ramen"), "EAT");
  assert.equal(inferProductV1Intent("Bier und Tacos"), null);
  assert.equal(inferProductV1Intent("Einfach irgendwo sitzen"), null);
  assert.equal(inferProductV1Intent("Das ist wunderbar"), null);
});

test("an explicit unresolved model intent is not replaced by a lexical guess", () => {
  const request = productRequest("Kaffee und etwas erleben in Basel", "model-unsure", { explicit: { primaryIntent: null } });
  assert.equal(productRetrievalIntent(request), null);
  const context = resolveDecisionProductContext(request, { authorizedCity: "Basel", serverTime: SERVER_TIME });
  assert.equal(context.primaryIntent, null);
  assert.deepEqual(context.limitations, ["CORE_INTENT_REQUIRES_CLARIFICATION"]);
});

test("an unresolved main wish never turns a random catalog slice into recommendations", async () => {
  const input = await fixture(productRequest("Familienausflug in Basel", "unresolved-family"), "NO_CONSENT");
  const { interpretationHash: _interpretationHash, ...interpretationBody } = input.evaluation.interpretation;
  const interpretation = DecisionProductContextSchema.parse(withContentHash({
    ...interpretationBody, primaryIntent: null, intentCompatibility: "UNKNOWN",
    unresolvedTerms: ["CORE_INTENT"], limitations: ["CORE_INTENT_REQUIRES_CLARIFICATION"],
  }, "interpretationHash"));
  const { evaluationHash: _evaluationHash, ...evaluationBody } = input.evaluation;
  const evaluation = DecisionProductEvaluationSchema.parse(withContentHash({
    ...evaluationBody, interpretation,
  }, "evaluationHash"));
  const built = buildDecisionProductExecution({ ...input, evaluation });
  assert.equal(built.response.primaryCandidateId, null);
  assert.equal(built.response.candidates.filter((candidate) => candidate.rank !== null).length, 0);
});

test("a verified social context cannot override unconfirmed core eligibility", async () => {
  const input = await fixture(productRequest("Ein schöner Ort für unser erstes Date", "situation-only"), "NO_CONSENT");
  const { interpretationHash: _interpretationHash, ...context } = input.evaluation.interpretation;
  const interpretation = DecisionProductContextSchema.parse(withContentHash({
    ...context, primaryIntent: null, intentCompatibility: "UNKNOWN", occasion: "DATE",
    group: { ...context.group, companionType: "DATE_PAIR" },
    softPreferences: ["WK:context.visit_situations:DATE_PAIR"],
    unresolvedTerms: ["CORE_INTENT"], limitations: ["CORE_INTENT_REQUIRES_CLARIFICATION"],
  }, "interpretationHash"));
  const candidates = input.evaluation.candidates.map((candidate) => {
    const { assessmentHash: _assessmentHash, ...body } = candidate;
    return DecisionProductCandidateAssessmentSchema.parse(withContentHash({
      ...body, tier: "UNCONFIRMED_FALLBACK",
      coreIntentCoverage: { ...body.coreIntentCoverage, intentId: null, state: "NOT_APPLICABLE" },
      visitSituation: { ...body.visitSituation, state: candidate.candidateId === "product-spot-cafe" || candidate.candidateId === "product-spot-bar" ? "CONFIRMED" : "UNKNOWN" },
      worldClassification: candidate.candidateId === "product-spot-bar"
        ? { ...body.worldClassification, primaryCategory: "STAY", placeTypes: ["HOTEL"] }
        : body.worldClassification,
    }, "assessmentHash"));
  });
  const { evaluationHash: _evaluationHash, ...evaluationBody } = input.evaluation;
  const evaluation = DecisionProductEvaluationSchema.parse(withContentHash({ ...evaluationBody, interpretation, candidates }, "evaluationHash"));
  const built = buildDecisionProductExecution({ ...input, evaluation });
  assert.equal(built.response.primaryCandidateId, null);
  assert.deepEqual(built.response.candidates.filter((candidate) => candidate.rank !== null).map((candidate) => candidate.spotId), []);
  assert.equal(built.response.candidates.find((candidate) => candidate.spotId === "product-spot-cafe")?.tier, "UNCONFIRMED_FALLBACK");
  const noSituation = DecisionProductContextSchema.parse(withContentHash({ ...context,
    primaryIntent: null, intentCompatibility: "UNKNOWN", occasion: "DATE",
    group: { ...context.group, companionType: "DATE_PAIR" },
    unresolvedTerms: ["CORE_INTENT"], limitations: ["CORE_INTENT_REQUIRES_CLARIFICATION"],
  }, "interpretationHash"));
  const noSituationEvaluation = DecisionProductEvaluationSchema.parse(withContentHash({ ...evaluationBody, interpretation: noSituation, candidates }, "evaluationHash"));
  assert.equal(buildDecisionProductExecution({ ...input, evaluation: noSituationEvaluation }).response.primaryCandidateId, null);
});

test("every released Product-v1 lexicon term resolves to its declared broad intent", () => {
  for (const [intent, signals] of Object.entries(PRODUCT_INTENT_LEXICON)) {
    for (const { term } of signals) assert.equal(inferProductV1Intent(term), intent, `${term} -> ${intent}`);
  }
});

test("the versioned ontology covers more than ten thousand representative German request forms", () => {
  const wrappers = [
    (term) => term,
    (term) => `Ich möchte ${term}`,
    (term) => `Ich habe Lust auf ${term}`,
    (term) => `Wo kann ich ${term}`,
    (term) => `Heute gerne ${term}`,
    (term) => `Morgen möchte ich ${term}`,
    (term) => `Am Wochenende ${term}`,
    (term) => `${term} in Basel`,
    (term) => `Gemütlich ${term}`,
    (term) => `${term} mit Freunden`,
    (term) => `Bitte etwas mit ${term}`,
    (term) => `Jetzt ${term}`,
  ];
  const aliases = PRODUCT_INTENT_ONTOLOGY.flatMap((row) => row.aliases.map((term) => ({ term, intent: row.intent })));
  assert.ok(PRODUCT_INTENT_ONTOLOGY.length >= 100);
  assert.ok(PRODUCT_INTENT_DOMAINS.length >= 20);
  assert.ok(aliases.length >= 900);
  assert.ok(aliases.length * wrappers.length >= 10_000);
  for (const { term, intent } of aliases) {
    for (const wrap of wrappers) assert.equal(inferProductV1Intent(wrap(term)), intent, `${wrap(term)} -> ${intent}`);
  }
});

test("specific sub-intents remain explainable while mixed broad intents fail closed", () => {
  assert.deepEqual(resolveProductV1Intent("Lust auf eine Sushi Bar").matchedConceptIds, ["sushi"]);
  assert.deepEqual(resolveProductV1Intent("Ramen in Basel").matchedDomains, ["JAPANESE"]);
  assert.deepEqual(resolveProductV1Intent("Chli go pingpöngle").matchedConceptIds, ["table-tennis"]);
  assert.equal(resolveProductV1Intent("Bier und Tacos").primaryIntent, null);
  assert.deepEqual(resolveProductV1Intent("Bier und Tacos").ambiguousIntents, ["DRINKS", "EAT"]);
});

async function fixture(request, mode = "NO_CONSENT", options = {}) {
  const decisionId = `decision-${contentHash({ requestId: request.requestId, idempotencyKey: request.idempotencyKey }).slice(0, 32)}`;
  const interpretation = DecisionProductContextSchema.parse(withContentHash({
    contractVersion: PRODUCT_DECISION_VERSIONS.context, resolverVersion: "decision-vnext-product-context-resolver-v1", inputHash: contentHash(request),
    primaryIntent: "COFFEE", secondaryIntent: null, intentCompatibility: "COMPATIBLE", occasion: null, moods: [], targetCity: "Zurich",
    dateTime: { state: "KNOWN", localDate: "2026-09-18", dayPhase: "EVENING", timeZone: "Europe/Zurich" },
    group: { size: null, minimumAge: null, adultPresent: false, companionType: null }, budget: { state: "UNKNOWN", amount: null, currency: null, perPerson: false, calibrationLabel: null },
    stayDuration: null, hardConstraints: [], softPreferences: [], unresolvedTerms: [], locationAuthority: { explicitTargetWins: true, authorizedCity: "Zurich", deviceCityUsed: false, state: "KNOWN" }, limitations: [], rawTextPersisted: false,
  }, "interpretationHash"));
  const neutral = mode !== "ACTIVE";
  const projectionBody = {
    contractVersion: "backyrd.user-intelligence.projection@1.0", projectionId: `product-projection-${request.requestId}`, decisionId,
    subjectBindingHash: neutral ? userContentHash("backyrd.user-intelligence.neutral-subject-binding@1.0") : ACTOR.subjectBindingHash,
    snapshot: neutral ? null : { snapshotId: "product-snapshot", snapshotHash: "5".repeat(64) },
    manifest: { manifestId: "product-user-manifest", manifestHash: "6".repeat(64) }, status: neutral ? "NEUTRAL" : "ACTIVE",
    neutralReason: neutral ? mode : null, taste: neutral ? [] : (options.taste ?? []), practical: [], directSpot: neutral ? [] : (options.directSpot ?? []), domainSufficiency: [], knowledgeLevel: neutral ? "UNKNOWN" : "PARTIAL",
    suppression: { total: 0, byReason: [] },
    boundaries: { rawEventsIncluded: false, reviewTextIncluded: false, rawLocationIncluded: false, privateSocialDataIncluded: false, eligibilityAuthority: false, rankingAuthority: false },
    budgets: { maxItems: 64, maxBytes: 65536, actualItems: neutral ? 0 : (options.taste?.length ?? 0) + (options.directSpot?.length ?? 0), canonicalPayloadBytes: 0 }, technicalMetadata: { createdAt: SERVER_TIME },
  };
  projectionBody.budgets.canonicalPayloadBytes = userCanonicalBytes(projectionHashBody(projectionBody));
  const projection = parseRelevantUserProjection({ ...projectionBody, projectionHash: userContentHash(projectionHashBody(projectionBody)) });
  const evaluatorContractVersion = "decision-vnext-product-evaluator@1.0";
  const candidate = (id, state, tier, purposeState = "CONFIRMED", neutralTieBreakerHash = contentHash({ id, tie: true })) => DecisionProductCandidateAssessmentSchema.parse(withContentHash({
    contractVersion: PRODUCT_DECISION_VERSIONS.assessment, candidateId: id, snapshotHash: contentHash({ id, snapshot: true }), tier,
    coreIntentCoverage: { intentId: "COFFEE", state, mappingIds: ["product-intent-coffee"], worldFactKeys: ["classification.primary_category"], evidenceSourceHash: contentHash({ id, core: state }) },
    secondaryIntentCoverage: { intentId: null, state: "NOT_APPLICABLE", mappingIds: [], worldFactKeys: [], evidenceSourceHash: contentHash({ id, secondary: null }) },
    worldClassification: { primaryVisitPurpose: state === "CONFIRMED" ? "EAT" : "DRINKS", primaryCategory: state === "CONFIRMED" ? "COFFEE_DAYTIME" : "DRINKS", placeTypes: state === "CONFIRMED" ? ["CAFE"] : ["BAR"], evidenceSourceHash: contentHash({ id, classification: state }) },
    primaryVisitPurpose: { state: purposeState, mappingIds: [], evidenceSourceHash: contentHash({ id, purpose: purposeState }) }, specificCoreClassification: { state, mappingIds: ["product-intent-coffee"], evidenceSourceHash: contentHash({ id, specific: state }) },
    onsiteOfferings: { state: "NOT_CONFIGURED", mappingIds: [], availableKinds: [], matchedKinds: [], relationships: [], confirmsCoreIntent: false, evidenceSourceHash: contentHash({ id, onsite: null }) },
    visitSituation: { state: "NOT_CONFIGURED", mappingIds: [], evidenceSourceHash: contentHash({ id, visit: null }) }, atmosphere: { state: "UNKNOWN", mappingIds: [], evidenceSourceHash: contentHash({ id, atmosphere: null }) }, typicalDaypart: { state: "NOT_CONFIGURED", mappingIds: [], evidenceSourceHash: contentHash({ id, daypart: null }) },
    actualAvailability: { status: "not_requested", evidenceSourceHash: contentHash({ id, availability: "not_requested" }) }, confirmedHardConstraints: [], unknownHardConstraints: [], failedHardConstraints: [], matchedSoftPreferences: [], conflicts: [],
    reasons: [{ reasonCode: `core-intent-${state.toLowerCase()}`, domain: "WORLD", sourceHash: contentHash({ id, reason: state }), statementDe: state === "CONFIRMED" ? "Der Hauptzweck bestätigt die Kernabsicht." : "Die Kernabsicht ist nicht bestätigt.", confirmed: state === "CONFIRMED" }], limitations: [],
    userTasteMatches: options.userTasteMatches?.[id] ?? [],
    rejectionClass: request.rejectedCandidateIds.includes(id) ? "SITUATIONAL_REJECT" : "NONE", userIntelligenceInvolved: (options.userTasteMatches?.[id]?.length ?? 0) > 0, userIntelligenceAffectsEligibility: false, neutralTieBreakerHash,
  }, "assessmentHash"));
  const candidates = options.purposeRanking
    ? [candidate("product-spot-purpose-confirmed", "CONFIRMED", "ELIGIBLE_CONFIRMED", "CONFIRMED", "f".repeat(64)), candidate("product-spot-purpose-unknown", "CONFIRMED", "ELIGIBLE_CONFIRMED", "UNKNOWN", "0".repeat(64))]
    : [candidate("product-spot-cafe", "CONFIRMED", "ELIGIBLE_CONFIRMED"), candidate("product-spot-unknown", "UNKNOWN", "UNCONFIRMED_FALLBACK"), candidate("product-spot-bar", "INCOMPATIBLE", "INELIGIBLE")];
  const bindings = candidates.map((row) => ({ spotId: row.candidateId, snapshotHash: row.snapshotHash })).sort((a, b) => a.spotId.localeCompare(b.spotId));
  const worldCohort = DecisionProductWorldCohortSchema.parse(withContentHash({ contractVersion: PRODUCT_DECISION_VERSIONS.cohort, cohortId: "product-world-test", source: "CANONICAL_WORLD_KNOWLEDGE_READER", generatedAt: SERVER_TIME, authorizedCity: "Zurich", worldRegistryVersion: "backyrd.world-knowledge.registry@2.1", worldRegistryHash: "6".repeat(64), sourcePolicyVersion: "backyrd.world-knowledge.source-policy@1.0", sourcePolicyHash: "7".repeat(64), spotBindings: bindings, candidateSetHash: contentHash(bindings.map((row) => row.spotId)), limitations: [], commercialSignalsPresent: false, fixtureSourceUsed: false }, "cohortHash"));
  const evaluation = DecisionProductEvaluationSchema.parse(withContentHash({
    contractVersion: PRODUCT_DECISION_VERSIONS.evaluation,
    evaluationId: `product-evaluation-${request.requestId}`,
    createdAt: SERVER_TIME,
    requestHash: contentHash(request),
    interpretation, worldCohort, userProjectionHash: projection.projectionHash, candidates, limitations: [],
    evaluatorVersion: evaluatorContractVersion,
    evaluationPolicyHash: DECISION_PRODUCT_EVALUATION_POLICY.policyHash,
    evaluationReleaseHash: DECISION_PRODUCT_EVALUATION_RELEASE.releaseHash,
    intentPolicyHash: DECISION_PRODUCT_INTENT_POLICY.policyHash,
    sourceKind: "CANONICAL_PRODUCT_PORTS",
    productSemanticsApproved: true,
    productRankingAuthorized: true,
    fixtureSourceUsed: false,
  }, "evaluationHash"));
  const presentations = evaluation.candidates.map((candidate) => withContentHash({
    contractVersion: PRODUCT_DECISION_VERSIONS.presentation, spotId: candidate.candidateId, name: `Ort ${candidate.candidateId}`,
    locality: evaluation.interpretation.targetCity, categoryLabel: null, imageUrl: null,
    sourceHash: contentHash({ candidateId: candidate.candidateId, assessmentHash: candidate.assessmentHash }),
  }, "presentationHash"));
  return { request, evaluation, projection, presentations, actor: ACTOR, authority: { serverTime: SERVER_TIME, authorizedCity: evaluation.interpretation.targetCity, locationBindingHash: contentHash({ city: evaluation.interpretation.targetCity, subjectBindingHash: ACTOR.subjectBindingHash }) }, evaluatorContractVersion };
}

test("single-route product contract rejects client authority and has one transparent ranking policy", () => {
  assert.deepEqual(DECISION_PRODUCT_RANKING_POLICY.precedence, ["HARD_CONSTRAINTS", "ELIGIBILITY_TIER", "CORE_INTENT_COVERAGE", "PRIMARY_VISIT_PURPOSE", "ACTUAL_AVAILABILITY", "SITUATIONAL_CONTEXT_FIT", "CONSENTED_USER_RELEVANCE", "WORLD_EVIDENCE", "NEUTRAL_IDENTITY"]);
  assert.throws(() => DecisionProductRequestSchema.parse({ ...productRequest("Café in Zürich"), userId: "attacker" }), /unknown field/);
  assert.equal(DECISION_PRODUCT_RANKING_POLICY.commercialSignalsForbidden, true);
  assert.equal(DECISION_PRODUCT_RANKING_POLICY.fixtureOrderForbidden, true);
  assert.equal(DECISION_PRODUCT_RANKING_POLICY.spotNameForbidden, true);
  assert.equal(DECISION_PRODUCT_EVALUATION_POLICY.founderLabAuthorityAccepted, false);
  assert.equal(DECISION_PRODUCT_EVALUATION_RELEASE.runtimeActivated, false);
  assert.equal(DECISION_PRODUCT_EVALUATION_RELEASE.productionExecutionAuthorized, false);
});

test("closed Product-v1 intent matrix is specific, evidence-only and never rescued by embedded offers", () => {
  const evaluate = (intent, purpose, category, placeTypes = []) => evaluateProductV1IntentClassification({ intent, purpose, category, placeTypes, disputed: false, evidenceSourceHash: "8".repeat(64) }).state;
  assert.equal(evaluate("COFFEE", "EAT_DRINK", "COFFEE_DAYTIME", ["CAFE"]), "CONFIRMED");
  assert.equal(evaluate("COFFEE", "EAT_DRINK", "EAT", ["PUB"]), "INCOMPATIBLE");
  assert.equal(evaluate("COFFEE", "EAT_DRINK", "DRINKS", ["WINE_BAR"]), "INCOMPATIBLE");
  assert.equal(evaluate("COFFEE", "SPORT_MOVEMENT", "SPORT_MOVEMENT", ["CLIMBING_GYM"]), "INCOMPATIBLE");
  assert.equal(evaluate("COFFEE", "NATURE_ANIMAL_EXPERIENCE", "OUTDOOR_NATURE", ["PARK"]), "INCOMPATIBLE");
  assert.equal(evaluate("COFFEE", "EAT_DRINK", null, []), "UNKNOWN");
  assert.equal(evaluate("EAT", "EAT_DRINK", null, []), "UNKNOWN", "purpose alone is weaker than category/place type and cannot establish core eligibility");
  assert.equal(evaluate("EAT", "EAT_DRINK", "EAT", []), "CONFIRMED");
  assert.equal(evaluate("SPORT_MOVEMENT", "SPORT_MOVEMENT", "SPORT_MOVEMENT", ["CLIMBING_GYM"]), "CONFIRMED");
  assert.equal(evaluate("NIGHTLIFE", "ENTERTAINMENT", "NIGHTLIFE", ["NIGHTCLUB"]), "CONFIRMED");
  assert.equal(evaluate("NIGHTLIFE", "OVERNIGHT_STAY", "STAY", ["HOTEL"]), "INCOMPATIBLE");
  assert.equal(evaluate("NATURE_ANIMAL_EXPERIENCE", "NATURE_ANIMAL_EXPERIENCE", "OUTDOOR_NATURE", ["ZOO"]), "CONFIRMED");
  assert.equal(evaluateProductV1IntentClassification({ intent: "COFFEE", purpose: "EAT_DRINK", category: "COFFEE_DAYTIME", placeTypes: ["CAFE"], disputed: true, evidenceSourceHash: "8".repeat(64) }).state, "DISPUTED");
  assert.equal(DECISION_PRODUCT_INTENT_POLICY.embeddedOfferingsConfirmPrimaryIntent, false);
});

test("Legacy intent policy retains its accepted type universe and rejects hotels for family activities", () => {
  for (const mapping of DECISION_PRODUCT_INTENT_POLICY.mappings) {
    for (const value of PRIMARY_VISIT_PURPOSES) assert.ok(mapping.acceptedPrimaryPurposes.includes(value) || mapping.incompatiblePrimaryPurposes.includes(value) || ["OTHER", "TEMPORARY_EVENT"].includes(value), `${mapping.intentId}: purpose ${value}`);
    for (const value of PRIMARY_CATEGORIES) assert.ok(mapping.acceptedPrimaryCategories.includes(value) || mapping.incompatiblePrimaryCategories.includes(value) || ["OTHER", "TEMPORARY_PLACES"].includes(value), `${mapping.intentId}: category ${value}`);
    for (const value of PLACE_TYPES) assert.ok(mapping.acceptedPlaceTypes.includes(value) || mapping.incompatiblePlaceTypes.includes(value) || ["OTHER_PLACE", "POP_UP", "EVENT_VENUE", "FESTIVAL_SITE", "SEASONAL_MARKET"].includes(value), `${mapping.intentId}: place type ${value}`);
  }
  const evaluate = (purpose, category, placeTypes) => evaluateProductV1IntentClassification({ intent: "ACTIVITY_EXPERIENCE", purpose, category, placeTypes, disputed: false, evidenceSourceHash: "8".repeat(64) }).state;
  assert.equal(evaluate("ACTIVITY_PLAY", "ACTIVITIES_PLAY", []), "CONFIRMED", "Robi Bachgraben's canonical activity classification is eligible even without a place type");
  assert.equal(evaluate("OVERNIGHT_STAY", "STAY", ["HOTEL"]), "INCOMPATIBLE", "a hotel is not a family outing");
  assert.equal(evaluate("OVERNIGHT_STAY", "STAY", ["HOTEL", "MUSEUM"]), "INCOMPATIBLE", "an ancillary place type cannot rescue a hotel");
  assert.equal(evaluate("ACTIVITY_PLAY", "ACTIVITY_EXPERIENCE", []), "NOT_CONFIGURED", "noncanonical World values fail closed");
});

test("historical SQL categories remain sealed and v5 retrieves the full verified city cohort", async () => {
  const sql = await readFile(new URL("../../../supabase/migrations/20261003130322_align_decision_product_world_taxonomy.sql", import.meta.url), "utf8");
  const priority = sql.split("create function world_knowledge_private.product_intent_category_priority_v1(")[1]?.split("revoke all on function")[0];
  assert.ok(priority, "the migration must install the live catalog priority");
  for (const mapping of PRODUCT_V1_INTENT_MAPPINGS.filter((item) => item.intentId !== "NIGHTLIFE")) {
    const match = priority.match(new RegExp(`when '${mapping.intentId}' then array\\[([^\\]]+)\\]`));
    assert.ok(match, `missing SQL category priority for ${mapping.intentId}`);
    const categories = [...match[1].matchAll(/'([A-Z_]+)'/g)].map((item) => item[1]);
    assert.deepEqual(categories, mapping.acceptedPrimaryCategories, `${mapping.intentId} category drift`);
  }
  assert.match(sql, /order by world_knowledge_private\.product_intent_category_priority_v1\(p_primary_intent,m\.world_snapshot\)/);
  const v5 = await readFile(new URL("../../../supabase/migrations/20261003160310_decision_product_context_full_city_v5.sql", import.meta.url), "utf8");
  assert.match(v5, /case when p_primary_intent='NIGHTLIFE' then 'DRINKS'/);
  assert.match(v5, /limit 1001/);
  assert.match(v5, /v_count=0 or v_count>1000/);
});

test("confirmed primary purpose ranks after core classification but before the neutral tie-breaker", async () => {
  const built = buildDecisionProductExecution(await fixture(productRequest("Café in Zürich", "purpose-ranking"), "NO_CONSENT", { purposeRanking: true }));
  const ranked = built.response.candidates.filter((candidate) => candidate.rank !== null);
  assert.equal(ranked[0].spotId, "product-spot-purpose-confirmed");
  assert.equal(ranked[0].rankVector.primaryVisitPurposeState, "CONFIRMED");
  assert.equal(ranked[1].rankVector.primaryVisitPurposeState, "UNKNOWN");
  assert.match(ranked[0].reasons.find((reason) => reason.code === "product-rank-versus-next-v1")?.statement ?? "", /Hauptzwecks/);
});

test("Product evaluator consumes only canonical World reader snapshots and server-owned candidate selection", async () => {
  const resolution = resolveWorldKnowledge({ ...resolutionRequest([]), sourcePolicy: ACCEPTED_SOURCE_POLICY }, [ACCEPTED_SOURCE_POLICY]);
  const snapshots = ["product-world-a", "product-world-b"].map((spotId) => buildWorldKnowledgeSnapshot(parseBuildWorldKnowledgeInput({ contractVersion: WORLD_KNOWLEDGE_PORT_VERSION, spotId, resolution }, [ACCEPTED_SOURCE_POLICY]), [ACCEPTED_SOURCE_POLICY]));
  const byId = new Map(snapshots.map((row) => [row.spot.spotId, row]));
  const reader = { contractVersion: "backyrd.world-knowledge.reader-port@1.0", async readSnapshot({ spotId }) { const row = byId.get(spotId); if (!row) throw new Error("missing"); return row; } };
  const ids = snapshots.map((row) => row.spot.spotId).reverse();
  const request = productRequest("Etwas erleben", "canonical-world");
  const projection = (await fixture(request, "NO_CONSENT")).projection;
  const evaluate = createDecisionProductEvaluator({ world: reader, async selectCandidates() { return { candidateIds: ids, candidateSetHash: contentHash([...ids].sort()) }; } });
  const one = await evaluate(request, { authorizedCity: "Zurich", serverTime: SERVER_TIME }, projection, new AbortController().signal);
  const two = await evaluate(request, { authorizedCity: "Zurich", serverTime: SERVER_TIME }, projection, new AbortController().signal);
  assert.equal(canonicalJson(one), canonicalJson(two));
  assert.equal(one.evaluation.worldCohort.source, "CANONICAL_WORLD_KNOWLEDGE_READER");
  assert.equal(one.evaluation.fixtureSourceUsed, false);
  assert.deepEqual(one.evaluation.worldCohort.spotBindings.map((row) => row.spotId), [...ids].sort());
  assert.throws(() => DecisionProductEvaluationSchema.parse({ ...one.evaluation, founderCohort: true }), /unknown field/);
});

test("evaluation-only Lab authority cannot be relabeled as Product output", async () => {
  const input = await fixture(productRequest("Café in Zürich", "lab-authority"), "NO_CONSENT");
  assert.throws(() => buildDecisionProductExecution({ ...input, evaluation: { ...input.evaluation, evaluationOnly: true, calibrationOnly: true, productionAuthorized: false, productRankingAuthorized: false } }), /unknown field/);
  const { evaluationHash: _evaluationHash, ...body } = input.evaluation;
  const fullyRehashedRelabel = withContentHash({ ...body, evaluationPolicyHash: "0".repeat(64) }, "evaluationHash");
  assert.throws(() => buildDecisionProductExecution({ ...input, evaluation: fullyRehashedRelabel }), /authority_invalid/);
});

test("hard constraints and core intent always precede consented user relevance", async () => {
  const built = buildDecisionProductExecution(await fixture(productRequest("Rollstuhlgerechtes Café in Zürich", "ranking"), "ACTIVE"));
  const ranked = built.response.candidates.filter((candidate) => candidate.rank !== null);
  assert.ok(ranked.length > 0);
  assert.ok(ranked.every((candidate) => candidate.failedHardConstraints.length === 0 && candidate.unknownHardConstraints.length === 0 && candidate.coreIntentCoverage !== "INCOMPATIBLE"));
  assert.ok(ranked.slice(0, -1).every((candidate) => candidate.reasons.some((reason) => reason.code === "product-rank-versus-next-v1")), "every ranked candidate with a follower has a server-authored comparative reason");
  if (ranked.length > 1) assert.match(ranked[0].reasons.find((reason) => reason.code === "product-rank-versus-next-v1")?.statement ?? "", /Hauptabsicht|Eignungsklasse|World-Gründe|Tie-Breakers/);
  assert.ok(built.response.candidates.filter((candidate) => candidate.tier === "INELIGIBLE").every((candidate) => candidate.rank === null));
  assert.equal(built.response.legacyEngineUsed, false);
  assert.equal(built.response.fallbackUsed, false);
  assert.equal(built.envelope.boundaries.userProjectionEligibilityAuthority, false);
});

test("consented taste and direct-spot signals influence only live ranking after eligibility", async () => {
  const sourceHash = contentHash("taste-source");
  const taste = [{ concept: { contractVersion: "backyrd.user-intelligence.user-concept-reference@1.0", registryVersion: "taste-v1", conceptId: "vibe.quiet" }, scope: { kind: "GLOBAL" }, affinity: 0.8, confidence: 0.9, reason: { code: "PORTABLE_GLOBAL", subjectRef: "taste-quiet", policyRef: "product-test" } }];
  const userTasteMatches = {
    "product-spot-unknown": [{ conceptId: "vibe.quiet", direction: "POSITIVE", affinity: 0.8, confidence: 0.9, evidenceSourceHash: sourceHash }],
  };
  const input = await fixture(productRequest("Ruhiges Café in Zürich", "taste-ranking"), "ACTIVE", { taste, userTasteMatches });
  const built = buildDecisionProductExecution(input);
  const unknown = built.response.candidates.find((candidate) => candidate.spotId === "product-spot-unknown");
  const confirmed = built.response.candidates.find((candidate) => candidate.spotId === "product-spot-cafe");
  assert.equal(unknown?.rankVector.userRelevance.state, "POSITIVE_TASTE");
  assert.ok((confirmed?.rank ?? 99) < (unknown?.rank ?? 99), "taste cannot rescue weaker eligibility/core evidence");

  const direct = [{ relationshipId: "direct-cafe", spotId: "product-spot-cafe", state: "EXCLUDED", confidence: 0.9, reason: { code: "DIRECT_SPOT_RELATIONSHIP", subjectRef: "direct-cafe", policyRef: "product-test" } }];
  const excluded = buildDecisionProductExecution(await fixture(productRequest("Café in Zürich", "direct-negative"), "ACTIVE", { directSpot: direct }));
  const row = excluded.response.candidates.find((candidate) => candidate.spotId === "product-spot-cafe");
  assert.equal(row?.rankVector.userRelevance.state, "NEGATIVE_DIRECT");
  assert.notEqual(row?.rank, null, "personalization is ranking evidence, never an eligibility authority");
});

test("no-consent projection keeps Decision usable and emits no persistent learning event", async () => {
  const built = buildDecisionProductExecution(await fixture(productRequest("Ruhiges Café in Zürich", "no-consent"), "NO_CONSENT"));
  assert.equal(built.response.status, "AVAILABLE");
  assert.equal(built.response.personalization.state, "NEUTRAL");
  assert.equal(built.response.personalization.neutralReason, "NO_CONSENT");
  assert.equal(built.response.learning.mode, "DISABLED_NEUTRAL");
  assert.equal(built.response.learning.acknowledgement, "NOT_APPLICABLE_NEUTRAL");
  assert.deepEqual(built.learningEvents, []);
});

test("an unproven hard constraint cannot enter Product ranking", async () => {
  const input = await fixture(productRequest("Jetzt geöffnetes Café in Zürich", "unknown-hard"), "NO_CONSENT");
  const candidate = input.evaluation.candidates[0];
  const { assessmentHash: _assessmentHash, ...candidateBody } = candidate;
  const guarded = withContentHash({ ...candidateBody, unknownHardConstraints: ["OPEN_NOW"] }, "assessmentHash");
  const { evaluationHash: _evaluationHash, ...evaluationBody } = input.evaluation;
  const evaluation = withContentHash({ ...evaluationBody, candidates: [guarded, ...input.evaluation.candidates.slice(1)] }, "evaluationHash");
  const result = buildDecisionProductExecution({ ...input, evaluation });
  const row = result.response.candidates.find((item) => item.spotId === candidate.candidateId);
  assert.equal(row?.rank, null);
});

test("unknown requested-day hours stay unranked pending verification", async () => {
  const input = await fixture(productRequest("Sonntag ruhig Kaffee trinken", "unknown-sunday-hours"), "NO_CONSENT");
  const candidate = input.evaluation.candidates[0];
  const { assessmentHash: _assessmentHash, ...candidateBody } = candidate;
  const fallback = withContentHash({
    ...candidateBody,
    tier: "UNCONFIRMED_FALLBACK",
    actualAvailability: { status: "unknown", evidenceSourceHash: contentHash({ id: candidate.candidateId, availability: "unknown" }) },
    unknownHardConstraints: ["OPEN_ON_REQUESTED_DAY"],
  }, "assessmentHash");
  const { evaluationHash: _evaluationHash, ...evaluationBody } = input.evaluation;
  const evaluation = withContentHash({ ...evaluationBody, candidates: [fallback, ...input.evaluation.candidates.slice(1)] }, "evaluationHash");
  const result = buildDecisionProductExecution({ ...input, evaluation });
  const row = result.response.candidates.find((item) => item.spotId === candidate.candidateId);
  assert.equal(row?.rank, null);
  assert.equal(row?.actualAvailability, "unknown");
  assert.deepEqual(row?.unknownHardConstraints, ["OPEN_ON_REQUESTED_DAY"]);
});

test("active projection emits minimized consent-bound events; alternative and reject stay contextual", async () => {
  const initialRequest = productRequest("Ruhiges Café in Zürich", "initial");
  const initial = buildDecisionProductExecution(await fixture(initialRequest, "ACTIVE"));
  assert.ok(initial.response.primaryCandidateId);
  const alternativeRequest = productRequest("Ruhiges Café in Zürich", "alternative", { alternativeRequested: true, previouslyPresentedCandidateIds: [initial.response.primaryCandidateId] });
  const alternative = buildDecisionProductExecution(await fixture(alternativeRequest, "ACTIVE"));
  assert.notEqual(alternative.response.alternative.selectedCandidateId, initial.response.primaryCandidateId);
  assert.equal(alternative.response.alternative.negativeSignalProduced, false);
  assert.ok(alternative.learningEvents.some((event) => event.eventType === "alternative_requested"));
  assert.ok(alternative.learningEvents.every((event) => event.feedback === null && event.targetEventId === null));

  const rejectedId = initial.response.primaryCandidateId;
  const rejectRequest = productRequest("Ruhiges Café in Zürich", "reject", { rejectedCandidateIds: [rejectedId] });
  const rejected = buildDecisionProductExecution(await fixture(rejectRequest, "ACTIVE"));
  const row = rejected.response.candidates.find((candidate) => candidate.spotId === rejectedId);
  assert.equal(row.contextualReject, true);
  assert.equal(row.rank, null);
  assert.equal(rejected.response.reject.worldFactProduced, false);
  assert.ok(rejected.learningEvents.some((event) => event.eventType === "candidate_rejected" && event.spotId === rejectedId));

  const interactionBase = { sessionId: ACTOR.sessionId, candidateId: rejectedId, occurredAt: SERVER_TIME, verifiedExecution: initial };
  const impression = buildDecisionInteractionLearningEvent({ ...interactionBase, eventType: "candidate_impression", actionId: "visible-action" });
  const opened = buildDecisionInteractionLearningEvent({ ...interactionBase, eventType: "candidate_opened", actionId: "open-action" });
  assert.equal(impression.eventType, "candidate_impression");
  assert.equal(opened.eventType, "candidate_opened");
  assert.notEqual(impression.idempotencyKey, opened.idempotencyKey);
  assert.throws(() => buildDecisionInteractionLearningEvent({ ...interactionBase, candidateId: "not-presented", eventType: "candidate_opened", actionId: "forged-action" }), /candidate_not_presented/);
});

test("A-D contexts produce deterministic vNext-only product results", async () => {
  const scenarios = [
    ["A", "Ruhiges Restaurant in Zürich für ein erstes Date, höchstens 40 CHF pro Person"],
    ["B", "Familienessen in Zürich mit 12-jährigem Kind und Erwachsenen"],
    ["C", "Rollstuhlgerechtes gemütliches Café in Zürich"],
    ["D", "Ich bin in Basel und suche ein Restaurant in Zürich"],
  ];
  for (const [id, text] of scenarios) {
    const input = await fixture(productRequest(text, id), "NO_CONSENT");
    const one = buildDecisionProductExecution(input); const two = buildDecisionProductExecution(input);
    assert.equal(canonicalJson(one), canonicalJson(two), id);
    assert.equal(one.response.interpretation.targetCity, "Zurich", id);
    assert.equal(one.response.legacyEngineUsed, false, id);
  }
});

test("recursive replay rejects fully rehashed inner manipulation", async () => {
  const input = await fixture(productRequest("Ruhiges Café in Zürich", "replay"), "ACTIVE");
  const built = buildDecisionProductExecution(input);
  assert.equal(validateDecisionProductExecution(input, built).response.resultHash, built.response.resultHash);
  const first = built.response.candidates[0];
  const forgedCandidate = { ...first, presentation: { ...first.presentation, name: "Manipuliert" } };
  forgedCandidate.candidateHash = contentHash(Object.fromEntries(Object.entries(forgedCandidate).filter(([key]) => key !== "candidateHash")));
  const forgedResponse = { ...built.response, candidates: [forgedCandidate, ...built.response.candidates.slice(1)] };
  forgedResponse.resultHash = contentHash(Object.fromEntries(Object.entries(forgedResponse).filter(([key]) => key !== "resultHash")));
  assert.throws(() => validateDecisionProductExecution(input, { ...built, response: forgedResponse }), /recursive_integrity_mismatch/);
});

test("durable replay binds trusted stored bytes, actor, session, payload, privacy and current eligibility", async () => {
  const input = await fixture(productRequest("Ruhiges Café in Zürich", "sealed-replay"), "ACTIVE");
  const built = buildDecisionProductExecution(input); const seal = contentHash(built);
  const later = { ...input, authority: { ...input.authority, serverTime: "2026-09-18T18:00:12.000Z" } };
  assert.equal(validateDecisionProductReplay(later, built, seal).response.resultHash, built.response.resultHash);
  assert.throws(() => validateDecisionProductReplay(later, built, "0".repeat(64)), /replay_hash/);
  assert.throws(() => validateDecisionProductReplay({ ...later, actor: { ...input.actor, sessionBindingHash: "9".repeat(64) } }, built, seal), /replay_binding/);
  const other = productRequest("Ruhiges Café in Zürich", "different-payload");
  const otherInput = await fixture(other, "ACTIVE");
  assert.throws(() => validateDecisionProductReplay(otherInput, built, seal), /replay_binding/);
  const neutral = await fixture(input.request, "NO_CONSENT");
  assert.throws(() => validateDecisionProductReplay(neutral, built, seal), /replay_binding/);
  const candidate = built.response.candidates.find(item => item.rank !== null);
  assert.ok(candidate);
  const evaluation = { ...input.evaluation, candidates: input.evaluation.candidates.map(item => item.candidateId === candidate.spotId
    ? withContentHash(Object.fromEntries(Object.entries({ ...item, tier: "INELIGIBLE" }).filter(([key]) => key !== "assessmentHash")), "assessmentHash") : item) };
  evaluation.evaluationHash = contentHash(Object.fromEntries(Object.entries(evaluation).filter(([key]) => key !== "evaluationHash")));
  assert.throws(() => validateDecisionProductReplay({ ...later, evaluation }, built, seal), /replay_eligibility/);
  const changed = structuredClone(built); changed.response.candidates[0].presentation.name = "forged";
  assert.throws(() => validateDecisionProductReplay(later, changed, seal), /replay_hash/);
  changed.response.resultHash = contentHash(Object.fromEntries(Object.entries(changed.response).filter(([key]) => key !== "resultHash")));
  assert.throws(() => validateDecisionProductReplay(later, changed, contentHash(changed)), /candidateHash|presentationHash/);
});

test("candidate input order, display names and commercial-looking unknown fields cannot influence ranking", async () => {
  const input = await fixture(productRequest("Ruhiges Café in Zürich", "neutrality"), "NO_CONSENT");
  const original = buildDecisionProductExecution(input);
  const { evaluationHash: _evaluationHash, ...evaluationBody } = input.evaluation;
  const reorderedEvaluation = withContentHash({ ...evaluationBody, candidates: [...input.evaluation.candidates].reverse() }, "evaluationHash");
  const reorderedPresentations = [...input.presentations].reverse().map(({ presentationHash: _presentationHash, ...row }) => withContentHash({ ...row, name: `Anzeige ${row.spotId}` }, "presentationHash"));
  const reordered = buildDecisionProductExecution({ ...input, evaluation: reorderedEvaluation, presentations: reorderedPresentations });
  assert.deepEqual(reordered.response.candidates.map((row) => row.spotId), original.response.candidates.map((row) => row.spotId));
  assert.throws(() => buildDecisionProductExecution({ ...input, presentations: input.presentations.map((row, index) => index ? row : { ...row, ownerTier: "PREMIUM" }) }), /unknown field/);
});

test("city-sized canonical cohort fits the durable 64 KiB replay record without client ranking", async () => {
  const input = await fixture(productRequest("Café in Zürich", "city-window"), "NO_CONSENT");
  const template = input.evaluation.candidates[0];
  const candidates = Array.from({ length: 387 }, (_, index) => {
    const candidateId = `product-city-spot-${String(index).padStart(3, "0")}`;
    const { assessmentHash: _assessmentHash, ...body } = template;
    return DecisionProductCandidateAssessmentSchema.parse(withContentHash({
      ...body, candidateId, snapshotHash: contentHash({ candidateId, snapshot: true }),
      neutralTieBreakerHash: contentHash({ candidateId, tie: true }),
    }, "assessmentHash"));
  });
  const bindings = candidates.map((candidate) => ({ spotId: candidate.candidateId, snapshotHash: candidate.snapshotHash }));
  const { cohortHash: _cohortHash, ...cohortBody } = input.evaluation.worldCohort;
  const worldCohort = DecisionProductWorldCohortSchema.parse(withContentHash({
    ...cohortBody, spotBindings: bindings, candidateSetHash: contentHash(bindings.map((row) => row.spotId)),
  }, "cohortHash"));
  const { evaluationHash: _evaluationHash, ...evaluationBody } = input.evaluation;
  const evaluation = DecisionProductEvaluationSchema.parse(withContentHash({ ...evaluationBody, worldCohort, candidates }, "evaluationHash"));
  const presentations = candidates.map((candidate) => withContentHash({
    contractVersion: PRODUCT_DECISION_VERSIONS.presentation, spotId: candidate.candidateId,
    name: `Ort ${candidate.candidateId}`, locality: "Zurich", categoryLabel: null, imageUrl: null,
    sourceHash: contentHash({ candidateId: candidate.candidateId, assessmentHash: candidate.assessmentHash }),
  }, "presentationHash"));
  const largeInput = { ...input, evaluation, presentations };
  const one = buildDecisionProductExecution(largeInput);
  const two = buildDecisionProductExecution(largeInput);
  assert.ok(Buffer.byteLength(canonicalJson(one), "utf8") <= 65_536);
  assert.ok(one.response.candidates.length > 0 && one.response.candidates.length <= 8);
  assert.deepEqual(one.response.candidates.map((candidate) => candidate.rank),
    Array.from({ length: one.response.candidates.length }, (_, index) => index + 1));
  assert.equal(one.response.primaryCandidateId, one.response.candidates[0]?.spotId);
  assert.ok(one.response.limitations.includes("CANDIDATE_WINDOW_LIMITED"));
  assert.equal(canonicalJson(one), canonicalJson(two));
  assert.equal(validateDecisionProductExecution(largeInput, one).response.resultHash, one.response.resultHash);
  assert.equal(one.response.legacyEngineUsed, false);
  assert.equal(one.response.fallbackUsed, false);
});

test("failure diagnostics expose only a stage and static code while response remains unavailable", async () => {
  const failures = [];
  const timingReports = [];
  const handler = createDecisionProductHttpHandler({
    auth: { async authenticate() { return ACTOR; } },
    rateLimit: { async consume() { return true; } },
    control: { timeoutMilliseconds: 2_000, maxRequestBytes: 16_384, async assertBoundary() {} },
    async evaluate() { throw new Error("product_runtime_context_unavailable"); },
    idempotency: { async commit() { throw new Error("should_not_commit"); } },
    interaction: { async resolve() { throw new Error("should_not_resolve"); } },
    learning: { contractVersion: "backyrd.user-intelligence.product-decision-learning-port@1.0", async record() { throw new Error("should_not_write"); } },
    diagnostics: {
      reportFailure(stage, code) { failures.push({ stage, code }); },
      reportTimings(outcome, stages) { timingReports.push({ outcome, stages }); },
    },
  });
  const response = await handler(new Request("https://example.invalid/decision-v13", {
    method: "POST", headers: { authorization: "Bearer synthetic-token" },
    body: JSON.stringify(productRequest("Café in Zürich", "diagnostic")),
  }));
  assert.equal(response.status, 503);
  assert.deepEqual(failures, [{ stage: "EVALUATION", code: "product_runtime_context_unavailable" }]);
  assert.equal(timingReports.length, 1);
  assert.equal(timingReports[0].outcome, "ERROR");
  assert.deepEqual(timingReports[0].stages.map((item) => item.stage), ["REQUEST_START", "AUTH", "RATE_LIMIT", "BODY_PARSE", "EVALUATION"]);
  for (const item of timingReports[0].stages) {
    assert.deepEqual(Object.keys(item).sort(), ["controlAfterMs", "controlBeforeMs", "operationMs", "stage"]);
    for (const key of ["controlBeforeMs", "operationMs", "controlAfterMs"]) assert.ok(Number.isInteger(item[key]) && item[key] >= 0);
  }
  assert.doesNotMatch(JSON.stringify(timingReports), /Café|Zürich|synthetic-token/);
  const body = await response.text();
  assert.doesNotMatch(body, /runtime_context|synthetic-token/);
});

test("AI World-query additions cross the HTTP boundary while unrelated or unsafe rewrites fail closed", async () => {
  const request = productRequest("Ausflug mit meiner Tochter bei Regen", "ai-boundary");
  const interpreted = { ...request, explicit: {
    ...request.explicit, primaryIntent: "ACTIVITY_EXPERIENCE", secondaryIntent: "SPORT_MOVEMENT",
    softPreferences: ["WK:context.visit_situations:FAMILY"], hardConstraints: [
      "INDOOR_REQUIRED", "WK_REQUIRED:G1:context.visit_situations:FAMILY",
      "WK_EXCLUDED:X:classification.primary_category:STAY",
    ], unresolvedTerms: ["PRECISE_TIME_UNVERIFIED"],
  } };
  const probe = async (output, original = request) => {
    const failures = [];
    const handler = createDecisionProductHttpHandler({
      auth: { async authenticate() { return ACTOR; } },
      rateLimit: { async consume() { return true; } },
      control: { timeoutMilliseconds: 2_000, maxRequestBytes: 16_384, async assertBoundary() {} },
      async interpret() { return output; },
      async evaluate() { throw new Error("product_evaluation_probe"); },
      idempotency: { async commit() { throw new Error("must_not_commit"); } },
      interaction: { async resolve() { throw new Error("must_not_resolve"); } },
      learning: { contractVersion: "backyrd.user-intelligence.product-decision-learning-port@1.0", async record() { throw new Error("must_not_write"); } },
      diagnostics: { reportFailure(stage, code) { failures.push({ stage, code }); } },
    });
    const response = await handler(new Request("https://example.invalid/decision-v13", {
      method: "POST", headers: { authorization: "Bearer synthetic-token" }, body: JSON.stringify(original),
    }));
    assert.equal(response.status, 503);
    return failures[0];
  };
  assert.deepEqual(await probe(interpreted), { stage: "EVALUATION", code: "DECISION_UNAVAILABLE" });
  assert.deepEqual(await probe({ ...interpreted, explicit: { ...interpreted.explicit, unresolvedTerms: ["NOT_A_REAL_CODE"] } }),
    { stage: "INTERPRETATION", code: "DECISION_UNAVAILABLE" });
  const withOriginalUnresolved = productRequest("Cocktails und Musik nach 22 Uhr", "ai-unresolved", { explicit: { unresolvedTerms: ["MUSIC_AT_VISIT_UNVERIFIED"] } });
  assert.deepEqual(await probe({ ...withOriginalUnresolved, explicit: { ...withOriginalUnresolved.explicit, unresolvedTerms: [] } }, withOriginalUnresolved),
    { stage: "INTERPRETATION", code: "product_ai_intent_request_boundary_invalid" });
  for (const output of [
    { ...interpreted, explicit: { ...interpreted.explicit, targetCity: "Zurich" } },
    { ...interpreted, explicit: { ...interpreted.explicit, softPreferences: ["UNVERIFIED"] } },
    { ...interpreted, explicit: { ...interpreted.explicit, hardConstraints: ["UNVERIFIED"] } },
    { ...interpreted, explicit: { ...interpreted.explicit, hardConstraints: ["WK_REQUIRED:G1:context.visit_situations:IMAGINARY"] } },
    { ...interpreted, explicit: { ...interpreted.explicit, hardConstraints: ["WK_EXCLUDED:X:identity.name:STAY"] } },
  ]) {
    assert.deepEqual(await probe(output), { stage: "INTERPRETATION", code: "product_ai_intent_request_boundary_invalid" });
  }
  const explicit = productRequest("Date bei Regen", "ai-preserve", { explicit: {
    secondaryIntent: "EAT", softPreferences: ["ATMOSPHERE_QUIET"], hardConstraints: ["WHEELCHAIR_ACCESS"],
  } });
  const augmented = { ...explicit, explicit: { ...explicit.explicit,
    primaryIntent: "ACTIVITY_EXPERIENCE", softPreferences: ["ATMOSPHERE_QUIET", "WK:context.visit_situations:FAMILY"],
    hardConstraints: ["WHEELCHAIR_ACCESS", "INDOOR_REQUIRED"],
  } };
  assert.deepEqual(await probe(augmented, explicit), { stage: "EVALUATION", code: "DECISION_UNAVAILABLE" });
  assert.deepEqual(await probe({ ...augmented, explicit: { ...augmented.explicit, secondaryIntent: "DRINKS" } }, explicit),
    { stage: "INTERPRETATION", code: "product_ai_intent_request_boundary_invalid" });
});

test("HTTP boundary accepts any authenticated account, replays byte-identically, and visibly fails closed", async () => {
  const request = productRequest("Ruhiges Café in Zürich", "http"); const evaluated = await fixture(request, "NO_CONSENT");
  let evaluatedCount = 0; let learningCount = 0;
  const records = new Map();
  const ports = {
    auth: { async authenticate() { return ACTOR; } }, rateLimit: { async consume() { return true; } },
    control: { timeoutMilliseconds: 2_000, maxRequestBytes: 16_384, async assertBoundary() {} },
    async evaluate() { evaluatedCount += 1; const { request: _request, actor: _actor, ...rest } = evaluated; return rest; },
    idempotency: { async commit(value) { const existing = records.get(value.idempotencyKey); if (existing) return { status: "REPLAYED", execution: existing, responseHash: contentHash(existing) }; records.set(value.idempotencyKey, value.execution); return { status: "CREATED" }; } },
    interaction: { async resolve() { throw new Error("interaction_not_expected"); } },
    learning: {
      contractVersion: "backyrd.user-intelligence.product-decision-learning-port@1.0",
      async record() { learningCount += 1; throw new Error("neutral_projection_must_not_write"); },
    },
  };
  const handler = createDecisionProductHttpHandler(ports);
  const response = await handler(new Request("https://example.test/functions/v1/decision-v13", { method: "POST", headers: { authorization: "Bearer valid", "content-type": "application/json" }, body: JSON.stringify(request) }));
  assert.equal(response.status, 200); const body = await response.json(); assert.equal(body.status, "AVAILABLE"); assert.equal(body.legacyEngineUsed, false); assert.equal(evaluatedCount, 1); assert.equal(learningCount, 0);
  const replayResponse = await handler(new Request("https://example.test/functions/v1/decision-v13", { method: "POST", headers: { authorization: "Bearer valid", "content-type": "application/json" }, body: JSON.stringify(request) }));
  assert.equal(replayResponse.status, 200);
  assert.equal(JSON.stringify(await replayResponse.json()), JSON.stringify(body));

  const denied = createDecisionProductHttpHandler({ ...ports, control: { ...ports.control, async assertBoundary(boundary) { if (boundary === "AUTH") throw new Error("kill-switch"); } } });
  const unavailable = await denied(new Request("https://example.test/functions/v1/decision-v13", { method: "POST", headers: { authorization: "Bearer valid", "content-type": "application/json" }, body: JSON.stringify(request) }));
  assert.equal(unavailable.status, 503); const unavailableBody = await unavailable.json(); assert.equal(unavailableBody.status, "UNAVAILABLE"); assert.equal(unavailableBody.legacyFallbackUsed, false);
});

test("HTTP replay preserves the committed response when a later evaluation has a new time", async () => {
  const request = productRequest("Ruhiges Café in Zürich", "time-drift-replay");
  const evaluated = await fixture(request, "ACTIVE");
  let original; let calls = 0;
  const handler = createDecisionProductHttpHandler({
    auth: { async authenticate() { return ACTOR; } },
    rateLimit: { async consume() { return true; } },
    control: { timeoutMilliseconds: 2_000, maxRequestBytes: 16_384, async assertBoundary() {} },
    async evaluate() {
      const { request: _request, actor: _actor, ...rest } = evaluated;
      return { ...rest, authority: { ...rest.authority, serverTime: calls++ ? "2026-09-18T18:00:12.000Z" : rest.authority.serverTime } };
    },
    idempotency: { async commit(value) {
      if (original) return { status: "REPLAYED", execution: original, responseHash: contentHash(original) };
      original = value.execution; return { status: "CREATED" };
    } },
    interaction: { async resolve() { throw new Error("unexpected"); } },
    learning: { contractVersion: "backyrd.user-intelligence.product-decision-learning-port@1.0", async record(event) {
      return { contractVersion: "backyrd.user-intelligence.product-decision-learning-receipt@1.0", status: "REPLAYED", persisted: true, eventId: event.eventId, recordHash: contentHash(event), neutralProjectionRequired: false };
    } },
  });
  const invoke = () => handler(new Request("https://example.test", { method: "POST", headers: { authorization: "Bearer valid" }, body: JSON.stringify(request) }));
  const one = await invoke(); const oneText = await one.text();
  const two = await invoke(); const twoText = await two.text();
  assert.equal(one.status, 200); assert.equal(two.status, 200); assert.equal(twoText, oneText);
});

test("result lookup returns the original response without understanding, evaluation, commit or learning", async () => {
  const request=productRequest("Ruhiges Café in Zürich","result-read");
  const input=await fixture(request,"ACTIVE"); const stored=buildDecisionProductExecution(input);
  let reads=0; let status="PENDING";
  const forbidden=async()=>{throw new Error("result read must not run product work");};
  const ports={auth:{async authenticate(){return ACTOR;}},rateLimit:{async consume(){return true;}},
    control:{timeoutMilliseconds:2000,maxRequestBytes:16384,async assertBoundary(){}},
    understand:forbidden,evaluate:forbidden,idempotency:{commit:forbidden,async lookup(value){
      reads++;assert.equal(value.subjectBindingHash,ACTOR.subjectBindingHash);assert.equal(value.payloadHash,contentHash(request));
      return status==="REPLAYED"?{status,execution:stored,responseHash:contentHash(stored)}:{status};
    }},interaction:{resolve:forbidden},learning:{contractVersion:"backyrd.user-intelligence.product-decision-learning-port@1.0",record:forbidden}};
  const handler=createDecisionProductHttpHandler(ports);
  const invoke=()=>handler(new Request("https://example.test",{method:"POST",headers:{authorization:"Bearer valid","x-backyrd-decision-result":"1"},body:JSON.stringify(request)}));
  const pending=await invoke();assert.equal(pending.status,200);assert.deepEqual(await pending.json(),{contractVersion:"backyrd.decision-vnext.product-result-status@1.0",status:"PENDING",requestId:request.requestId,retryAfterMs:3000});
  status="REPLAYED";const ready=await invoke();assert.equal(ready.status,200);assert.equal(canonicalJson(await ready.json()),canonicalJson(stored.response));
  for(status of ["EXPIRED","CONFLICT","REQUIRES_RECHECK"]){const unavailable=await invoke();assert.equal(unavailable.status,503);assert.equal((await unavailable.json()).status,"UNAVAILABLE");}
  assert.equal(reads,5);
  const unauth=createDecisionProductHttpHandler({...ports,auth:{async authenticate(){return null;}}});
  assert.equal((await unauth(new Request("https://example.test",{method:"POST",headers:{authorization:"Bearer invalid","x-backyrd-decision-result":"1"},body:JSON.stringify(request)}))).status,401);
  assert.equal(reads,5);
});

test("Emergency-OFF during evaluation suppresses output and later writes", async () => {
  const request = productRequest("Ruhiges Café in Zürich", "midflight-off");
  const evaluated = await fixture(request, "ACTIVE");
  let enabled = true; let started; let finish;
  const evaluationStarted = new Promise((resolve) => { started = resolve; });
  const evaluationMayFinish = new Promise((resolve) => { finish = resolve; });
  let commits = 0; let learningWrites = 0;
  const handler = createDecisionProductHttpHandler({
    auth: { async authenticate() { return ACTOR; } },
    rateLimit: { async consume() { return true; } },
    control: { timeoutMilliseconds: 2_000, maxRequestBytes: 16_384, async assertBoundary() { if (!enabled) throw new Error("emergency_off"); } },
    async evaluate() { started(); await evaluationMayFinish; const { request: _request, actor: _actor, ...rest } = evaluated; return rest; },
    idempotency: { async commit() { commits += 1; return { status: "CREATED" }; } },
    interaction: { async resolve() { throw new Error("interaction_not_expected"); } },
    learning: { contractVersion: "backyrd.user-intelligence.product-decision-learning-port@1.0", async record() { learningWrites += 1; throw new Error("learning_not_expected"); } },
  });
  const pending = handler(new Request("https://example.test/functions/v1/decision-v13", { method: "POST", headers: { authorization: "Bearer valid", "content-type": "application/json" }, body: JSON.stringify(request) }));
  await evaluationStarted;
  enabled = false; finish();
  const response = await pending;
  assert.equal(response.status, 503);
  assert.equal((await response.json()).legacyFallbackUsed, false);
  assert.equal(commits, 0);
  assert.equal(learningWrites, 0);
});

test("active learning uses canonical idempotent User receipts on create and replay", async () => {
  const request = productRequest("Ruhiges Café in Zürich", "learning-replay"); const evaluated = await fixture(request, "ACTIVE");
  const records = new Map(); const seen = new Map();
  const ports = {
    auth: { async authenticate() { return ACTOR; } }, rateLimit: { async consume() { return true; } },
    control: { timeoutMilliseconds: 2_000, maxRequestBytes: 16_384, async assertBoundary() {} },
    async evaluate() { const { request: _request, actor: _actor, ...rest } = evaluated; return rest; },
    idempotency: { async commit(value) { const existing = records.get(value.idempotencyKey); if (existing) return { status: "REPLAYED", execution: existing, responseHash: contentHash(existing) }; records.set(value.idempotencyKey, value.execution); return { status: "CREATED" }; } },
    interaction: { async resolve() { throw new Error("interaction_not_expected"); } },
    learning: {
      contractVersion: "backyrd.user-intelligence.product-decision-learning-port@1.0",
      async record(event) {
        const previous = seen.get(event.idempotencyKey); seen.set(event.idempotencyKey, event);
        return { contractVersion: "backyrd.user-intelligence.product-decision-learning-receipt@1.0", status: previous ? "REPLAYED" : "PERSISTED", persisted: true, eventId: event.eventId, recordHash: contentHash(event), neutralProjectionRequired: false };
      },
    },
  };
  const handler = createDecisionProductHttpHandler(ports);
  const invoke = () => handler(new Request("https://example.test/functions/v1/decision-v13", { method: "POST", headers: { authorization: "Bearer valid" }, body: JSON.stringify(request) }));
  const one = await invoke(); const oneText = await one.text(); const firstKeys = [...seen.keys()];
  const two = await invoke(); const twoText = await two.text();
  assert.equal(one.status, 200); assert.equal(two.status, 200); assert.equal(twoText, oneText);
  assert.deepEqual([...seen.keys()], firstKeys);
  assert.ok(firstKeys.length > 0);
});

test("the same endpoint records only server-authorized visible impression and open interactions", async () => {
  const recorded = [];
  const ports = {
    auth: { async authenticate() { return ACTOR; } },
    rateLimit: { async consume() { return true; } },
    control: { timeoutMilliseconds: 2_000, maxRequestBytes: 16_384, async assertBoundary() {} },
    async evaluate() { throw new Error("evaluation_not_expected"); },
    idempotency: { async commit() { throw new Error("idempotency_not_expected"); } },
    interaction: {
      async resolve({ request, actor }) {
        assert.equal(actor.subjectBindingHash, ACTOR.subjectBindingHash);
        if (request.candidateId !== "spot-visible") throw new Error("candidate_not_presented");
        return { status: "AUTHORIZED", sessionId: ACTOR.sessionId, spotId: request.candidateId, contextBindingHash: "c".repeat(64), occurredAt: SERVER_TIME };
      },
    },
    learning: {
      contractVersion: "backyrd.user-intelligence.product-decision-learning-port@1.0",
      async record(event) {
        recorded.push(event);
        return { contractVersion: "backyrd.user-intelligence.product-decision-learning-receipt@1.0", status: "PERSISTED", persisted: true, eventId: event.eventId, recordHash: contentHash(event), neutralProjectionRequired: false };
      },
    },
  };
  const handler = createDecisionProductHttpHandler(ports);
  for (const eventType of ["candidate_impression", "candidate_opened"]) {
    const interaction = {
      contractVersion: PRODUCT_DECISION_VERSIONS.interactionRequest,
      actionId: `action-${eventType}`,
      idempotencyKey: `interaction-${eventType}`,
      decisionId: "decision-visible",
      eventType,
      candidateId: "spot-visible",
    };
    const response = await handler(new Request("https://example.test/functions/v1/decision-v13", { method: "POST", headers: { authorization: "Bearer valid" }, body: JSON.stringify(interaction) }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { contractVersion: PRODUCT_DECISION_VERSIONS.interactionResponse, status: "ACKNOWLEDGED", decisionId: interaction.decisionId, candidateId: interaction.candidateId, eventType, legacyWriteUsed: false, fallbackUsed: false });
  }
  assert.deepEqual(recorded.map((event) => event.eventType), ["candidate_impression", "candidate_opened"]);
  const forged = await handler(new Request("https://example.test/functions/v1/decision-v13", { method: "POST", headers: { authorization: "Bearer valid" }, body: JSON.stringify({ contractVersion: PRODUCT_DECISION_VERSIONS.interactionRequest, actionId: "action-forged", idempotencyKey: "interaction-forged", decisionId: "decision-visible", eventType: "candidate_opened", candidateId: "spot-forged" }) }));
  assert.equal(forged.status, 503);
  assert.equal(recorded.length, 2);

  const noConsent = createDecisionProductHttpHandler({ ...ports, interaction: { async resolve() { return { status: "SUPPRESSED_NO_CONSENT" }; } } });
  const neutralResponse = await noConsent(new Request("https://example.test/functions/v1/decision-v13", { method: "POST", headers: { authorization: "Bearer valid" }, body: JSON.stringify({ contractVersion: PRODUCT_DECISION_VERSIONS.interactionRequest, actionId: "action-neutral", idempotencyKey: "interaction-neutral", decisionId: "decision-visible", eventType: "candidate_impression", candidateId: "spot-visible" }) }));
  assert.equal(neutralResponse.status, 200);
  assert.equal(recorded.length, 2);
});

test("deadline races and aborts hanging auth, evaluation, idempotency and learning stages", async () => {
  for (const stage of ["AUTH", "EVALUATION", "IDEMPOTENCY", "LEARNING"]) {
    const request = productRequest("Ruhiges Café in Zürich", `timeout-${stage.toLowerCase()}`);
    const evaluated = await fixture(request, "ACTIVE"); let aborted = false;
    const hang = (signal) => new Promise((_resolve, reject) => signal.addEventListener("abort", () => { aborted = true; reject(signal.reason); }, { once: true }));
    const handler = createDecisionProductHttpHandler({
      auth: { async authenticate(_token, signal) { return stage === "AUTH" ? hang(signal) : ACTOR; } },
      rateLimit: { async consume() { return true; } },
      control: { timeoutMilliseconds: 20, maxRequestBytes: 16_384, async assertBoundary() {} },
      async evaluate(_request, _actor, signal) { if (stage === "EVALUATION") return hang(signal); const { request: _ignoredRequest, actor: _ignoredActor, ...rest } = evaluated; return rest; },
      idempotency: { async commit(_value, signal) { return stage === "IDEMPOTENCY" ? hang(signal) : { status: "CREATED" }; } },
      interaction: { async resolve() { throw new Error("interaction_not_expected"); } },
      learning: {
        contractVersion: "backyrd.user-intelligence.product-decision-learning-port@1.0",
        async record(event, signal) {
          if (stage === "LEARNING") return hang(signal);
          return { contractVersion: "backyrd.user-intelligence.product-decision-learning-receipt@1.0", status: "PERSISTED", persisted: true, eventId: event.eventId, recordHash: contentHash(event), neutralProjectionRequired: false };
        },
      },
    });
    const response = await handler(new Request("https://example.test/functions/v1/decision-v13", { method: "POST", headers: { authorization: "Bearer valid" }, body: JSON.stringify(request) }));
    assert.equal(response.status, 504, stage); assert.equal(aborted, true, stage);
    assert.equal((await response.json()).legacyFallbackUsed, false, stage);
  }
});

test("active product module has no legacy, founder allowlist, dual-run or fallback channel", async () => {
  const source = await readFile(new URL("../src/product-decision.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /EXISTING_ENGINE|legacyBody|fallbackFunction|invokeExisting|FounderLiveAllowlistPort|createFounderLiveDualRun/);
  const contracts = await readFile(new URL("../src/product-v1-contracts.ts", import.meta.url), "utf8");
  const evaluator = await readFile(new URL("../src/product-v1-evaluator.ts", import.meta.url), "utf8");
  assert.doesNotMatch(contracts + evaluator, /FounderLab|FOUNDER_WORLD_COHORT|SYNTHETIC_FALLBACK|decision-learning-event@1\.0|DecisionLearningEventSchema/);
});

test('final output cannot rank incomplete duties even with a forged confirmed core or tier',async()=>{
 for(const patch of [
  {unknownHardConstraints:['LBR:required-programme']},
  {unknownHardConstraints:['OPEN_ON_REQUESTED_DAY']},
  {failedHardConstraints:['LBR:required-access']},
  {tier:'UNCONFIRMED_FALLBACK'},
 ]){
  const input=await fixture(productRequest('Pflichten bleiben verbindlich','final-duty-gate'),'ACTIVE');
  const original=input.evaluation.candidates[0];const {assessmentHash,...candidate}=original;
  const changed=DecisionProductCandidateAssessmentSchema.parse(withContentHash({...candidate,tier:'ELIGIBLE_CONFIRMED',coreIntentCoverage:{...candidate.coreIntentCoverage,state:'CONFIRMED'},unknownHardConstraints:[],failedHardConstraints:[],...patch},'assessmentHash'));
  const {evaluationHash,...evaluation}=input.evaluation;
  const altered=DecisionProductEvaluationSchema.parse(withContentHash({...evaluation,candidates:[changed]},'evaluationHash'));
  const built=buildDecisionProductExecution({...input,evaluation:altered,presentations:input.presentations.filter(p=>p.spotId===changed.candidateId)});
  assert.equal(built.response.primaryCandidateId,null);assert.ok(built.response.candidates.every(c=>c.rank===null));
 }
});

test("NukNuk beta route passes a usable plan and question through the authenticated Product handler", async () => {
  const { createDecisionProductNuknukProvider } = await import("../dist/product-nuknuk-provider.js");
  const request = productRequest("Ein Café in der Umgebung, das ich am Samstag besuchen kann.", "nuknuk-beta", {
    explicit: { targetCity: "Zurich", targetCityRole: "SEARCH_CONTEXT" },
  });
  const evaluated = await fixture(request);
  const question = "Möchtest du lieber draussen sitzen oder spielt das keine Rolle?";
  let remote = {
    meaning: { facts: [{ id: "cafe", key: "offer.kind", value: { text: "CAFE" }, modality: "REQUIRED", basis: "EXPLICIT", subjectIds: [] }] },
    clarification: { question, dimension: "OTHER", options: ["Draussen", "Spielt keine Rolle"] },
  };
  let finishReason = "stop";
  let calls = 0;
  let evaluations = 0;
  let commits = 0;
  const handler = createDecisionProductHttpHandler({
    auth: { async authenticate(token) { return token === "valid" ? ACTOR : null; } },
    rateLimit: { async consume() { return true; } },
    control: { timeoutMilliseconds: 2_000, maxRequestBytes: 16_384, assertBoundary() {} },
    understand: createDecisionProductNuknukProvider({
      endpoint: "https://nuknuk.example.test/v1/chat/completions", apiKey: "test-service-key", model: "nuknuk-test",
      now: () => new Date(SERVER_TIME),
      async fetchImpl(url, options) {
        calls++;
        assert.equal(new URL(url).pathname, "/v1/chat/completions");
        assert.equal(options.redirect, "error");
        assert.equal(options.headers.authorization, "Bearer test-service-key");
        const payload = JSON.parse(options.body);
        assert.deepEqual(JSON.parse(payload.messages[1].content), { request: request.naturalLanguage });
        assert.doesNotMatch(options.body, /product-user|product-session/u);
        assert.equal(payload.response_format.type, "json_schema");
        return Response.json({ model: "nuknuk-test", choices: [{ finish_reason: finishReason, message: { content: JSON.stringify(remote) } }] });
      },
    }),
    async evaluate(_request, _actor, _signal, meaning) {
      evaluations++;
      assert.equal(meaning.source.sourceText, request.naturalLanguage);
      assert.equal(meaning.facts[0].key, "offer.kind");
      return evaluated;
    },
    idempotency: { async commit(input) {
      commits++;
      assert.equal(input.feedbackSnapshot.query, request.naturalLanguage);
      assert.equal(input.feedbackSnapshot.meaning.facts[0].key, 'offer.kind');
      assert.deepEqual(input.feedbackSnapshot.reference, { now: SERVER_TIME, timezone: 'Europe/Zurich' });
      assert.equal(Object.hasOwn(input.execution.response, 'feedbackSnapshot'), false, 'raw query stays out of public Decision contract');
      return { status: "CREATED" };
    } },
    interaction: { async resolve() { throw new Error("unexpected_interaction"); } },
    learning: {
      contractVersion: "backyrd.user-intelligence.product-decision-learning-port@1.0",
      async record() { throw new Error("neutral_evaluation_must_not_write"); },
    },
  });
  const invoke = (token = "valid") => handler(new Request("https://example.test/functions/v1/decision-v13", {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(request),
  }));
  const denied = await invoke("invalid");
  assert.equal(denied.status, 401);
  assert.equal(calls, 0);
  const result = await invoke();
  assert.equal(result.status, 200);
  const available = await result.json();
  assert.equal(available.clarification, question);
  assert.ok(available.candidates.some(candidate => candidate.rank !== null));
  assert.equal(evaluations, 1);
  assert.equal(commits, 1);

  remote = { meaning: { facts: [{ id: "size", key: "people.count", value: { amount: 2, operator: "EQ", unit: "PEOPLE" }, modality: "REQUIRED", basis: "EXPLICIT", subjectIds: [] }] }, clarification: remote.clarification };
  const clarification = await invoke();
  assert.equal(clarification.status, 422);
  assert.deepEqual((await clarification.json()).error, { code: "DECISION_NEEDS_CLARIFICATION", message: question });
  finishReason = "length";
  assert.equal((await invoke()).status, 502);
  assert.equal(evaluations, 1);
  assert.equal(commits, 1);
});
