import { runtimeFailure, safeFailureCause, type DecisionFailureCause, type DecisionFailureReport } from "./product-failure-diagnostics.js";
import { projectMobileDecisionCandidatesV1, MOBILE_DECISION_FEEDBACK_PROJECTION_VERSION } from '../../shared/src/decision-feedback-candidates.mjs';
import { LIBRARIAN_EVALUATOR_VERSIONS } from "./product-librarian-language.js";
import { isEventCandidateId } from "./product-event-candidates.js";
import { prepareLibrarianRequest, LUNA_LIBRARIAN_CONTRACT_VERSION, type LibrarianRequest } from "./product-luna-librarian.js";
import { Buffer } from "node:buffer";
import {
  CONTRACT_VERSIONS,
  ProductDecisionLearningInputSchema,
  ProductDecisionLearningReceiptSchema,
  parseRelevantUserProjection,
  type ProductDecisionLearningInput,
  type RelevantUserProjection,
} from "@backyrd/user-intelligence-vnext-core";
import { assertContentHash, canonicalJson, contentHash, deepFreeze, withContentHash } from "./canonical.js";
import {
  DecisionProductCandidateSchema,
  DecisionProductEvaluationSchema, DecisionProductExecutionEnvelopeSchema, DecisionProductExecutionSchema,
  DecisionProductInteractionRequestSchema, DecisionProductInteractionResponseSchema,
  DecisionProductPresentationSchema, DecisionProductRankVectorSchema, DecisionProductRequestSchema,
  DecisionProductResponseSchema, PRODUCT_DECISION_VERSIONS,
  type DecisionProductCandidateAssessment, type DecisionProductEvaluation, type DecisionProductExecution,
  type DecisionProductInteractionRequest, type DecisionProductPresentation, type DecisionProductRequest,
  type DecisionProductResponse,
} from "./product-v1-contracts.js";
import { DECISION_PRODUCT_EVALUATION_POLICY, DECISION_PRODUCT_EVALUATION_RELEASE, DECISION_PRODUCT_INTENT_POLICY, DECISION_PRODUCT_RANKING_POLICY } from "./product-v1-authority.js";
import { decodeWorldPreference, decodeWorldQueryConstraint, PRODUCT_INDOOR_CONSTRAINT } from "./product-query-semantics.js";

const tierScore = { ELIGIBLE_CONFIRMED: 3, UNCONFIRMED_FALLBACK: 2, NOT_CONFIGURED: 1, INELIGIBLE: 0 } as const;
const coreScore = { CONFIRMED: 5, UNKNOWN: 3, NOT_CONFIGURED: 2, NOT_APPLICABLE: 1, DISPUTED: 0, INCOMPATIBLE: -1 } as const;
const availabilityScore = { open: 6, not_requested: 5, unknown: 4, not_authorized: 3, expired: 2, disputed: 1, closed: 0 } as const;
const positiveDirectStates = new Set(["SAVED", "REPEATEDLY_SELECTED", "VISITED"]);
const negativeDirectStates = new Set(["EXCLUDED"]);
const PRODUCT_PRESENTATION_WINDOW = 8;
const situationalExperienceCategories = new Set([
  "EAT", "DRINKS", "COFFEE_DAYTIME", "NIGHTLIFE", "CULTURE_ARTS",
  "ENTERTAINMENT", "ACTIVITIES_PLAY", "OUTDOOR_NATURE", "ATTRACTIONS_LANDMARKS",
]);

type RankableCandidate = DecisionProductResponse["candidates"][number];
type ProductReason = RankableCandidate["reasons"][number];
type CandidateForRanking = Pick<RankableCandidate, "spotId" | "tier" | "coreIntentCoverage" | "actualAvailability" | "unknownHardConstraints" | "failedHardConstraints" | "contextualReject" | "rankVector">;
type RankedCandidate = CandidateForRanking & {
  readonly assessment: DecisionProductCandidateAssessment;
  readonly presentation: DecisionProductPresentation;
  readonly rank: number | null;
  readonly comparativeReason: ProductReason | null;
};

const reasonDomain = (domain: DecisionProductCandidateAssessment["reasons"][number]["domain"]): ProductReason["domain"] =>
  domain === "LIMITATION" ? "LIMITATION" : domain;

function userRelevance(candidate: DecisionProductCandidateAssessment, projection: RelevantUserProjection) {
  const direct = projection.status === "ACTIVE"
    ? projection.directSpot.filter((item) => item.spotId === (candidate.relatedSpotId ?? candidate.candidateId) && (positiveDirectStates.has(item.state) || negativeDirectStates.has(item.state))).sort((a, b) => b.confidence - a.confidence)[0]
    : undefined;
  const matches = projection.status === "ACTIVE" ? candidate.userTasteMatches : [];
  const weighted = matches.reduce((sum, item) => sum + item.affinity * item.confidence, 0);
  const weight = matches.reduce((sum, item) => sum + Math.abs(item.affinity) * item.confidence, 0);
  const tasteConfidence = matches.length ? Math.min(1, weight / matches.length) : 0;
  const state = direct && positiveDirectStates.has(direct.state) ? "POSITIVE_DIRECT" as const
    : direct && negativeDirectStates.has(direct.state) ? "NEGATIVE_DIRECT" as const
      : matches.length && weighted > 0.05 ? "POSITIVE_TASTE" as const
        : matches.length && weighted < -0.05 ? "NEGATIVE_TASTE" as const
          : matches.length ? "MIXED_TASTE" as const : "NEUTRAL" as const;
  return {
    state,
    confidence: direct?.confidence ?? (state === "POSITIVE_TASTE" || state === "NEGATIVE_TASTE" ? tasteConfidence : 0),
    sourceHash: contentHash({ projectionHash: projection.projectionHash, candidateId: candidate.candidateId, direct: direct ?? null, matches }),
  };
}

const userRelevanceScore = (state: ReturnType<typeof userRelevance>["state"]): number => ({
  POSITIVE_DIRECT: 5, POSITIVE_TASTE: 4, MIXED_TASTE: 3, NEUTRAL: 3, NEGATIVE_TASTE: 2, NEGATIVE_DIRECT: 1,
})[state];

function vector(candidate: DecisionProductCandidateAssessment, projection: RelevantUserProjection) {
  const hardConstraintState = candidate.failedHardConstraints.length || candidate.rejectionClass === "SITUATIONAL_REJECT"
    ? "FAIL" as const : candidate.unknownHardConstraints.length ? "UNKNOWN" as const : "PASS" as const;
  const body = {
    hardConstraintState,
    eligibilityTier: candidate.tier,
    coreIntentState: candidate.coreIntentCoverage.state,
    primaryVisitPurposeState: candidate.primaryVisitPurpose.state,
    actualAvailability: candidate.actualAvailability.status,
    userRelevance: userRelevance(candidate, projection),
    communityMoodFit: candidate.communityMood?.fit ?? 0,
    contextFit: {
      secondaryIntentConfirmed: candidate.secondaryIntentCoverage.state === "CONFIRMED",
      visitSituationConfirmed: candidate.visitSituation.state === "CONFIRMED",
      matchedSoftPreferenceCount: candidate.matchedSoftPreferences.length,
      atmosphereConfirmed: candidate.atmosphere.state === "CONFIRMED",
      typicalDaypartConfirmed: candidate.typicalDaypart.state === "CONFIRMED",
    },
    worldEvidence: {
      conflictFree: candidate.conflicts.length === 0,
      confirmedReasonCount: candidate.reasons.some(reason => reason.reasonCode.startsWith("LBR_EVIDENCE:"))
        ? new Set(candidate.reasons.filter(reason => reason.confirmed && reason.domain === "WORLD" && reason.reasonCode.startsWith("LBR_EVIDENCE:")).map(reason => reason.reasonCode)).size
        : candidate.reasons.filter(reason => reason.domain === "WORLD" && reason.confirmed && !reason.reasonCode.startsWith("primary-purpose-")).length,
    },
    neutralIdentity: candidate.neutralTieBreakerHash,
  };
  return deepFreeze(DecisionProductRankVectorSchema.parse({ ...body, vectorHash: contentHash(body) }));
}

function compareBoolean(left: boolean, right: boolean): number { return Number(right) - Number(left); }
function compareNumber(left: number, right: number): number { return right - left; }

function rankingChecks(left: CandidateForRanking, right: CandidateForRanking): readonly (readonly [number, string])[] {
  const a = left.rankVector; const b = right.rankVector;
  const hard = compareNumber(a.hardConstraintState === "PASS" ? 2 : a.hardConstraintState === "UNKNOWN" ? 1 : 0, b.hardConstraintState === "PASS" ? 2 : b.hardConstraintState === "UNKNOWN" ? 1 : 0);
  return [
    [hard, "der besser belegten Erfüllung harter Bedingungen"],
    [compareNumber(tierScore[a.eligibilityTier], tierScore[b.eligibilityTier]), "der besser belegten Eignungsklasse"],
    [compareNumber(coreScore[a.coreIntentState], coreScore[b.coreIntentState]), "der besser belegten Hauptabsicht"],
    [compareNumber(coreScore[a.primaryVisitPurposeState], coreScore[b.primaryVisitPurposeState]), "des zusätzlich bestätigten Hauptzwecks"],
    [compareNumber(right.unknownHardConstraints.length, left.unknownHardConstraints.length), "weniger offener Angaben zu deinem Wunsch"],
    [compareNumber(availabilityScore[a.actualAvailability], availabilityScore[b.actualAvailability]), "der besser belegten Verfügbarkeit"],
    [compareBoolean(a.contextFit.secondaryIntentConfirmed, b.contextFit.secondaryIntentConfirmed), "einer bestätigten Nebenabsicht"],
    [compareBoolean(a.contextFit.visitSituationConfirmed, b.contextFit.visitSituationConfirmed), "der bestätigten Besuchssituation"],
    [compareNumber(a.contextFit.matchedSoftPreferenceCount, b.contextFit.matchedSoftPreferenceCount), "weiterer bestätigter Kontextmerkmale"],
    [compareBoolean(a.contextFit.atmosphereConfirmed, b.contextFit.atmosphereConfirmed), "der bestätigten Atmosphäre"],
    [compareBoolean(a.contextFit.typicalDaypartConfirmed, b.contextFit.typicalDaypartConfirmed), "der bestätigten Tageszeit"],
    [compareNumber(a.communityMoodFit ?? 0, b.communityMoodFit ?? 0), "der gemeinschaftlich beschriebenen Passung zur gewünschten Atmosphäre"],
    [compareNumber(userRelevanceScore(a.userRelevance.state), userRelevanceScore(b.userRelevance.state)), "der consentgebundenen persönlichen Passung"],
    [compareNumber(a.userRelevance.confidence, b.userRelevance.confidence), "der Stärke der consentgebundenen persönlichen Evidenz"],
    [compareBoolean(a.worldEvidence.conflictFree, b.worldEvidence.conflictFree), "weniger widersprüchlicher World-Angaben"],
    [compareNumber(a.worldEvidence.confirmedReasonCount, b.worldEvidence.confirmedReasonCount), "zusätzlicher bestätigter World-Gründe"],
    [a.neutralIdentity.localeCompare(b.neutralIdentity), "eines neutralen stabilen Tie-Breakers, nicht wegen einer besser belegten Passung"],
  ];
}

export function decisionCandidateOrderReason(left: CandidateForRanking, right: CandidateForRanking): string | null {
  return rankingChecks(left, right).find(([difference]) => difference !== 0)?.[1] ?? null;
}

function compareCandidates(left: CandidateForRanking, right: CandidateForRanking): number {
  return rankingChecks(left, right).find(([difference]) => difference !== 0)?.[0] ?? 0;
}

function rankable(candidate: CandidateForRanking, situationalIds: ReadonlySet<string> | null = null): boolean {
  // Final independent gate: ranking and personal signals cannot repair a duty.
  return (situationalIds === null || situationalIds.has(candidate.spotId))
    && candidate.tier === "ELIGIBLE_CONFIRMED"
    && candidate.rankVector.hardConstraintState === "PASS"
    && candidate.unknownHardConstraints.length === 0
    && candidate.failedHardConstraints.length === 0
    && candidate.coreIntentCoverage === "CONFIRMED"
    && !candidate.contextualReject;
}

function presentationsById(candidates: readonly DecisionProductCandidateAssessment[], raw: readonly unknown[]): ReadonlyMap<string, DecisionProductPresentation> {
  const presentations = raw.map((value) => DecisionProductPresentationSchema.parse(value));
  for (const presentation of presentations) assertContentHash(presentation as unknown as Record<string, unknown>, "presentationHash");
  const byId = new Map(presentations.map((value) => [value.spotId, value]));
  const candidateIds = new Set(candidates.map((value) => value.candidateId));
  if (byId.size !== presentations.length || byId.size !== candidateIds.size || presentations.some((value) => !candidateIds.has(value.spotId))) throw new Error("product_decision_presentation_binding_invalid");
  return byId;
}

function candidateRows(evaluation: DecisionProductEvaluation, projection: RelevantUserProjection, presentations: readonly unknown[], situationalIds: ReadonlySet<string> | null): readonly RankedCandidate[] {
  const byId = presentationsById(evaluation.candidates, presentations);
  // Validate every rank vector, but build the large hashed presentation only
  // for the final window. A city cohort may contain hundreds of candidates.
  const rows = evaluation.candidates.map((candidate) => {
    const presentation = byId.get(candidate.candidateId); if (!presentation) throw new Error("product_decision_presentation_missing");
    const rankVector = vector(candidate, projection);
    return {
      assessment: candidate, spotId: candidate.candidateId, presentation, tier: candidate.tier, rank: null,
      coreIntentCoverage: candidate.coreIntentCoverage.state, actualAvailability: candidate.actualAvailability.status,
      unknownHardConstraints: candidate.unknownHardConstraints, failedHardConstraints: candidate.failedHardConstraints, rankVector,
      contextualReject: candidate.rejectionClass === "SITUATIONAL_REJECT", comparativeReason: null,
    };
  }).sort(compareCandidates);
  return rankCandidateRows(rows, situationalIds);
}

function rankCandidateRows(rows: readonly RankedCandidate[], situationalIds: ReadonlySet<string> | null): readonly RankedCandidate[] {
  let position = 0;
  const rankedRows = rows.filter((candidate) => rankable(candidate, situationalIds));
  return deepFreeze(rows.map((candidate) => {
    const ranked = rankable(candidate, situationalIds); if (ranked) position += 1;
    const next = ranked ? rankedRows[position] : undefined;
    const decidingFactor = next ? decisionCandidateOrderReason(candidate, next) : null;
    const comparativeReason: ProductReason | null = decidingFactor
      ? { code: "product-rank-versus-next-v1", domain: "RANKING", sourceHash: DECISION_PRODUCT_RANKING_POLICY.policyHash, statement: `Vor dem nächsten Platz wegen ${decidingFactor}.`, confirmed: true } : null;
    return { ...candidate, rank: ranked ? position : null, comparativeReason };
  }));
}

function materializeCandidate(candidate: RankedCandidate): RankableCandidate {
  const assessment = candidate.assessment;
  const reasons: ProductReason[] = [
    ...assessment.reasons.map((item) => ({ code: item.reasonCode, domain: reasonDomain(item.domain), sourceHash: item.sourceHash, statement: item.statementDe, confirmed: item.confirmed })),
    { code: "product-ranking-policy-v11", domain: "RANKING", sourceHash: DECISION_PRODUCT_RANKING_POLICY.policyHash, statement: "Zuerst zählen belegte Eignung und der Wunsch für diesen Moment; persönliche Vorlieben kommen danach.", confirmed: true },
    ...(candidate.comparativeReason ? [candidate.comparativeReason] : []),
  ];
  return DecisionProductCandidateSchema.parse(withContentHash({
    spotId: candidate.spotId, presentation: candidate.presentation, tier: candidate.tier, rank: candidate.rank,
    coreIntentCoverage: candidate.coreIntentCoverage, actualAvailability: candidate.actualAvailability,
    confirmedHardConstraints: assessment.confirmedHardConstraints, unknownHardConstraints: assessment.unknownHardConstraints,
    failedHardConstraints: assessment.failedHardConstraints, rankVector: candidate.rankVector, reasons,
    limitations: assessment.limitations, contextualReject: candidate.contextualReject,
  }, "candidateHash"));
}

export interface DecisionProductBuildInput {
  readonly request: unknown;
  readonly evaluation: unknown;
  readonly clarification?: string;
  readonly projection: unknown;
  readonly presentations: readonly unknown[];
  readonly actor: { readonly subjectBindingHash: string; readonly authenticationContextHash: string; readonly sessionBindingHash: string; readonly sessionId: string };
  readonly authority: { readonly serverTime: string; readonly authorizedCity: string; readonly locationBindingHash: string };
  readonly evaluatorContractVersion: string;
}

export function buildDecisionProductExecution(input: DecisionProductBuildInput): DecisionProductExecution {
  const request = DecisionProductRequestSchema.parse(input.request);
  const requestHash = contentHash(request); const decisionId = `decision-${contentHash({ requestId: request.requestId, idempotencyKey: request.idempotencyKey }).slice(0, 32)}`;
  const evaluation = DecisionProductEvaluationSchema.parse(input.evaluation);
  assertContentHash(evaluation as unknown as Record<string, unknown>, "evaluationHash");
  if (evaluation.requestHash !== requestHash || evaluation.evaluatorVersion !== input.evaluatorContractVersion || evaluation.evaluationPolicyHash !== DECISION_PRODUCT_EVALUATION_POLICY.policyHash || evaluation.evaluationReleaseHash !== DECISION_PRODUCT_EVALUATION_RELEASE.releaseHash || evaluation.intentPolicyHash !== DECISION_PRODUCT_INTENT_POLICY.policyHash || evaluation.sourceKind !== "CANONICAL_PRODUCT_PORTS") throw new Error("product_decision_evaluation_authority_invalid");
  for (const candidate of evaluation.candidates) assertContentHash(candidate as unknown as Record<string, unknown>, "assessmentHash");
  const projection = parseRelevantUserProjection(input.projection);
  if (evaluation.userProjectionHash !== projection.projectionHash) throw new Error("product_decision_projection_binding_invalid");
  if (projection.decisionId !== decisionId || (canLearnFromProjection(projection) && projection.subjectBindingHash !== input.actor.subjectBindingHash)) throw new Error("product_decision_projection_subject_invalid");
  if (evaluation.interpretation.targetCity !== input.authority.authorizedCity) throw new Error("product_decision_location_binding_invalid");
  if (projection.boundaries.eligibilityAuthority || projection.boundaries.rankingAuthority) throw new Error("product_decision_user_authority_forbidden");
  const learningEvents = buildDecisionLearningEvents({ request, projection, sessionId: input.actor.sessionId, decisionId, contextHash: evaluation.interpretation.interpretationHash, occurredAt: input.authority.serverTime });
  const envelopeBody = {
    contractVersion: PRODUCT_DECISION_VERSIONS.envelope, decisionId, requestHash,
    idempotencyIdentityHash: contentHash({ subjectBindingHash: input.actor.subjectBindingHash, idempotencyKey: request.idempotencyKey, requestHash }),
    actor: { subjectBindingHash: input.actor.subjectBindingHash, authenticationContextHash: input.actor.authenticationContextHash, sessionBindingHash: input.actor.sessionBindingHash, boundBy: "SERVER" as const },
    authority: { ...input.authority, purpose: "PRODUCT_DECISION" as const, transportSlug: "decision-v13" as const },
    bindings: { worldCohortHash: evaluation.worldCohort.cohortHash, userProjectionHash: projection.projectionHash, contextHash: evaluation.interpretation.interpretationHash, rankingPolicyHash: DECISION_PRODUCT_RANKING_POLICY.policyHash, evaluatorContractVersion: evaluation.evaluatorVersion },
    boundaries: { authenticatedAccountsOnly: true as const, founderAllowlistUsed: false as const, legacyEngineUsed: false as const, fallbackUsed: false as const, hardConstraintsBeforeRanking: true as const, userProjectionEligibilityAuthority: false as const, commercialInfluence: false as const },
  };
  const envelope = DecisionProductExecutionEnvelopeSchema.parse(withContentHash(envelopeBody, "envelopeHash"));
  // Rank the complete canonical World cohort before choosing a presentation
  // window. The durable, byte-identical idempotency record is capped at 64 KiB;
  // a city-sized cohort must not turn an otherwise valid request into a 503.
  // An unspecified activity is not a license to invent a restaurant/bar
  // intent. It can, however, support a provisional situation-first choice
  // when canonical World evidence explicitly confirms that company/context.
  // Hotels, gyms and other non-visit categories are not generic substitutes.
  const situation = evaluation.interpretation.group.companionType;
  const situationRequested = situation !== null && ["DATE_PAIR", "FRIENDS_GROUP", "FAMILY", "ALONE"].includes(situation)
    && evaluation.interpretation.softPreferences.includes(`WK:context.visit_situations:${situation}`);
  const situationalIds = LIBRARIAN_EVALUATOR_VERSIONS.includes(evaluation.evaluatorVersion) || evaluation.interpretation.primaryIntent !== null ? null : new Set(
    situationRequested ? evaluation.candidates.filter((candidate) => candidate.visitSituation.state === "CONFIRMED"
      && situationalExperienceCategories.has(candidate.worldClassification.primaryCategory ?? "")).map((candidate) => candidate.candidateId) : [],
  );
  const rows = candidateRows(evaluation, projection, input.presentations, situationalIds);
  // A room, access feature, budget or time window cannot select the experience
  // on the user's behalf, including in the unconfirmed presentation window.
  const missingDirection = (candidate: RankedCandidate) => candidate.assessment.reasons.some(reason =>
    reason.reasonCode === "librarian-search-direction-missing");
  const directionMissing = evaluation.limitations.includes("LIBRARIAN_SEARCH_DIRECTION_MISSING");
  const ranked = rows.filter(candidate => !directionMissing && !missingDirection(candidate) && !candidate.assessment.reasons.some(reason =>
    reason.reasonCode === "librarian-experience-not-proven"));
  const matchingEventVenues = new Set(ranked.filter(c=>c.presentation.event && rankable(c,situationalIds) && c.coreIntentCoverage === "CONFIRMED").flatMap(c=>c.presentation.event?.venueSpotId ? [c.presentation.event.venueSpotId] : []));
  const eligibleByDuties = ranked.filter((candidate) => rankable(candidate, situationalIds) && !matchingEventVenues.has(candidate.spotId));
  // For a standalone coffee visit, fewer proven cafe experiences are better
  // than filling the window with restaurants that also serve coffee. This is
  // a selection preference, never an invented hard user constraint. Other
  // explicit purposes and mixed alternatives keep their original selection.
  const dedicatedCoffee = (candidate: RankedCandidate) => candidate.assessment.reasons.some(reason =>
    reason.reasonCode === "primary-purpose-coffee" && reason.confirmed);
  const preferCafeExperiences = evaluation.limitations.includes("LIBRARIAN_STANDALONE_COFFEE_SELECTION")
    && eligibleByDuties.some(dedicatedCoffee);
  const eligible = preferCafeExperiences ? eligibleByDuties.filter(dedicatedCoffee) : eligibleByDuties;
  // A recurring series occupies one card. Prefer the best supported matching
  // occurrence, then its nearest date, rather than a neutral UUID tie-breaker.
  const series = new Map<string, RankedCandidate>();
  for (const candidate of eligible) {
    const event = candidate.presentation.event;
    if (!event) continue;
    const current = series.get(event.eventId);
    const evidenceOrder = current ? rankingChecks(candidate, current).slice(0, -1).find(([difference]) => difference !== 0)?.[0] ?? 0 : 0;
    if (!current || evidenceOrder < 0 || evidenceOrder === 0 && Date.parse(event.startAt) < Date.parse(current.presentation.event!.startAt)) series.set(event.eventId, candidate);
  }
  const available = rankCandidateRows(eligible.filter(candidate => !candidate.presentation.event || series.get(candidate.presentation.event.eventId)?.spotId === candidate.spotId), situationalIds);
  const walkInQuestion = "Bei den passenden Orten fehlt uns die Angabe zur Voranmeldung. Kommt für dich auch ein Besuch mit Voranmeldung infrage?";
  const clarification = input.clarification ?? (directionMissing || rows.length && !ranked.length && rows.every(missingDirection)
    ? "Was möchtest du am liebsten unternehmen: etwas entdecken, dich bewegen oder essen gehen?"
    : !available.length && evaluation.limitations.includes("LIBRARIAN_WALK_IN_EVIDENCE_MISSING")
    && !request.naturalLanguage.includes(`Rückfrage: ${walkInQuestion}`) ? walkInQuestion : undefined);
  const occurrencesCollapsed = available.length < eligible.length;
  const fallback = ranked.filter(candidate => candidate.tier === "UNCONFIRMED_FALLBACK");
  const weatherBranches = fallback.filter(candidate => candidate.assessment.reasons.some(reason =>
    reason.reasonCode === "librarian-confirmed-weather-branch"));
  const hasOpenWeather = evaluation.limitations.includes("LIBRARIAN_WEATHER_CONDITION_OPEN");
  const pizzaOffers = fallback.filter(candidate => candidate.assessment.reasons.some(reason =>
    reason.reasonCode === "librarian-pizza-offer-confirmed"));
  const dinnerWithOpenCuisine = fallback.filter(candidate => candidate.assessment.reasons.some(reason =>
    reason.reasonCode === "librarian-dinner-cuisine-unconfirmed"));
  const nearDeparture = fallback.filter(candidate => candidate.assessment.reasons.some(reason =>
    reason.reasonCode === "librarian-departure-time-unconfirmed"));
  const hasDepartureConstraint = nearDeparture.length > 0 || ranked.some(candidate =>
    candidate.failedHardConstraints.includes("LIBRARIAN_TIME_BOUND_PROXIMITY_NOT_PROVEN"));
  const provisionalVisits = fallback.filter(candidate => !candidate.contextualReject
    && !candidate.failedHardConstraints.length && candidate.actualAvailability !== "closed"
    && candidate.assessment.reasons.some(reason => reason.reasonCode === "librarian-provisional-visit"));
  const fallbackChoices = hasOpenWeather ? weatherBranches : pizzaOffers.length ? pizzaOffers
    : hasDepartureConstraint ? nearDeparture : dinnerWithOpenCuisine.length ? dinnerWithOpenCuisine
      : provisionalVisits.length ? provisionalVisits : ranked.filter(candidate => !rankable(candidate, situationalIds));
  // The evaluator's selection context is not an uncertainty to show the user.
  const publicLimitations = evaluation.limitations.filter(code => code !== "LIBRARIAN_STANDALONE_COFFEE_SELECTION");
  const previouslyPresented = new Set(request.previouslyPresentedCandidateIds);
  const firstUnseenIndex = available.findIndex((candidate) => !previouslyPresented.has(candidate.spotId));
  const maxWindowSize = firstUnseenIndex < 0 ? 0 : Math.min(PRODUCT_PRESENTATION_WINDOW, available.length - firstUnseenIndex);
  for (let windowSize = maxWindowSize; windowSize >= (maxWindowSize === 0 ? 0 : 1); windowSize -= 1) {
    const selected = firstUnseenIndex < 0 ? fallbackChoices.slice(0, PRODUCT_PRESENTATION_WINDOW)
      : ranked.length <= PRODUCT_PRESENTATION_WINDOW && windowSize === maxWindowSize && !matchingEventVenues.size && !occurrencesCollapsed && !preferCafeExperiences ? ranked
        : available.slice(firstUnseenIndex, firstUnseenIndex + windowSize);
    const candidates = selected.map(materializeCandidate);
    const primary = firstUnseenIndex < 0 ? null : available[firstUnseenIndex];
    const responseBody = {
      contractVersion: PRODUCT_DECISION_VERSIONS.response, status: "AVAILABLE" as const, decisionId, requestHash, envelopeHash: envelope.envelopeHash,
      rankingPolicyVersion: PRODUCT_DECISION_VERSIONS.rankingPolicy, rankingPolicyHash: DECISION_PRODUCT_RANKING_POLICY.policyHash,
      interpretation: evaluation.interpretation, ...(clarification ? { clarification } : {}), primaryCandidateId: primary?.spotId ?? null, candidates,
      limitations: candidates.filter((candidate) => rankable(candidate, situationalIds)).length < available.length ? [...publicLimitations, "CANDIDATE_WINDOW_LIMITED"] : publicLimitations,
      alternative: { requested: request.alternativeRequested, selectedCandidateId: request.alternativeRequested ? primary?.spotId ?? null : null, negativeSignalProduced: false as const },
      reject: { candidateIds: request.rejectedCandidateIds, contextualOnly: true as const, worldFactProduced: false as const },
      personalization: { state: projection.status, neutralReason: projection.neutralReason, projectionHash: projection.projectionHash },
      learning: {
        mode: canLearnFromProjection(projection) ? "CONSENT_BOUND_EVENTS" as const : "DISABLED_NEUTRAL" as const,
        acknowledgement: canLearnFromProjection(projection) ? "CONSENT_BOUND_IDEMPOTENT" as const : "NOT_APPLICABLE_NEUTRAL" as const,
        eventCount: learningEvents.length,
        rawTextIncluded: false as const,
      },
      productOutputAuthorized: true as const, legacyEngineUsed: false as const, fallbackUsed: false as const,
    };
    const response = DecisionProductResponseSchema.parse(withContentHash(responseBody, "resultHash"));
    const execution = DecisionProductExecutionSchema.parse({ response, envelope, projection, learningEvents });
    if (Buffer.byteLength(canonicalJson(execution), "utf8") <= 65_536) return deepFreeze(execution);
  }
  throw new Error("product_decision_response_budget_exceeded");
}

// Knowledge and consent are distinct: a consented cold start must be able to
// collect its first evidence while ranking remains neutral. The canonical RPC
// rechecks current consent and binds every event to the sealed actor/Decision.
function canLearnFromProjection(projection: RelevantUserProjection): boolean {
  return projection.status === "ACTIVE" || projection.neutralReason === "COLD_START";
}

export function buildDecisionLearningEvents(input: {
  readonly request: DecisionProductRequest; readonly projection: RelevantUserProjection; readonly sessionId: string;
  readonly decisionId: string; readonly contextHash: string; readonly occurredAt: string;
}): readonly ProductDecisionLearningInput[] {
  if (!canLearnFromProjection(input.projection)) return deepFreeze([]);
  const specs: Array<{ eventType: ProductDecisionLearningInput["eventType"]; candidateId: string | null; spotId: string | null }> = [
    { eventType: "decision_requested", candidateId: null, spotId: null },
  ];
  if (input.request.alternativeRequested) specs.push({ eventType: "alternative_requested", candidateId: null, spotId: null });
  for (const spotId of [...new Set(input.request.rejectedCandidateIds)].filter(id=>!isEventCandidateId(id)).sort()) specs.push({ eventType: "candidate_rejected", candidateId: spotId, spotId });
  return deepFreeze(specs.map((spec) => {
    const identity = contentHash({ decisionId: input.decisionId, sessionId: input.sessionId, contextBindingHash: input.contextHash, ...spec });
    return ProductDecisionLearningInputSchema.parse({
      contractVersion: CONTRACT_VERSIONS.productDecisionLearningInput,
      eventId: `decision-event-${identity.slice(0, 32)}`,
      idempotencyKey: `decision-learning-${identity}`,
      ...spec,
      decisionId: input.decisionId,
      sessionId: input.sessionId,
      contextBindingHash: input.contextHash,
      occurredAt: input.occurredAt,
      feedback: null,
      targetEventId: null,
    });
  }));
}

/** Builds UI interaction inputs for the same canonical User port; it does not mint event authority. */
export function buildDecisionInteractionLearningEvent(input: {
  readonly eventType: "candidate_impression" | "candidate_opened";
  readonly actionId: string;
  readonly sessionId: string;
  readonly candidateId: string;
  readonly occurredAt: string;
  readonly verifiedExecution: DecisionProductExecution;
}): ProductDecisionLearningInput {
  const execution = DecisionProductExecutionSchema.parse(input.verifiedExecution);
  if (isEventCandidateId(input.candidateId)) throw new Error("product_event_learning_not_supported");
  const candidate = execution.response.candidates.find((item) => item.spotId === input.candidateId && item.rank !== null);
  if (!candidate) throw new Error("product_decision_interaction_candidate_not_presented");
  const decisionId = execution.response.decisionId;
  const contextBindingHash = execution.response.interpretation.interpretationHash;
  return ProductDecisionLearningInputSchema.parse({
    contractVersion: CONTRACT_VERSIONS.productDecisionLearningInput,
    eventId: `decision-event-${contentHash({ actionId: input.actionId, decisionId, eventType: input.eventType, candidateId: input.candidateId, contextBindingHash }).slice(0, 32)}`,
    idempotencyKey: `decision-learning-${contentHash({ actionId: input.actionId, decisionId, eventType: input.eventType })}`,
    eventType: input.eventType,
    decisionId,
    sessionId: input.sessionId,
    candidateId: input.candidateId,
    spotId: candidate.spotId,
    contextBindingHash,
    occurredAt: input.occurredAt,
    feedback: null,
    targetEventId: null,
  });
}

export function buildAuthorizedDecisionInteractionLearningEvent(input: {
  readonly request: DecisionProductInteractionRequest;
  readonly authority: { readonly sessionId: string; readonly spotId: string; readonly contextBindingHash: string; readonly occurredAt: string };
}): ProductDecisionLearningInput {
  const request = DecisionProductInteractionRequestSchema.parse(input.request);
  if (isEventCandidateId(request.candidateId)) throw new Error("product_event_learning_not_supported");
  if (input.authority.spotId !== request.candidateId) throw new Error("product_decision_interaction_candidate_authority_invalid");
  return ProductDecisionLearningInputSchema.parse({
    contractVersion: CONTRACT_VERSIONS.productDecisionLearningInput,
    eventId: `decision-event-${contentHash({ actionId: request.actionId, decisionId: request.decisionId, eventType: request.eventType, candidateId: request.candidateId, contextBindingHash: input.authority.contextBindingHash }).slice(0, 32)}`,
    idempotencyKey: `decision-learning-${contentHash({ idempotencyKey: request.idempotencyKey, decisionId: request.decisionId, eventType: request.eventType })}`,
    eventType: request.eventType,
    decisionId: request.decisionId,
    sessionId: input.authority.sessionId,
    candidateId: request.candidateId,
    spotId: input.authority.spotId,
    contextBindingHash: input.authority.contextBindingHash,
    occurredAt: input.authority.occurredAt,
    feedback: null,
    targetEventId: null,
  });
}

export function validateDecisionProductExecution(input: DecisionProductBuildInput, supplied: unknown): DecisionProductExecution {
  const parsed = DecisionProductExecutionSchema.parse(supplied);
  const expected = buildDecisionProductExecution(input);
  if (canonicalJson(parsed) !== canonicalJson(expected)) throw new Error("product_decision_recursive_integrity_mismatch");
  return expected;
}

/** Stable sealed-result validation. Only a production port that has separately
 * checked current control, consent, source freshness and hard visibility may use
 * this without a new evaluation. The stored byte hash is independent authority.
 */
export function validateDecisionProductStoredResult(requestValue: unknown, actor: DecisionProductBuildInput["actor"], supplied: unknown, responseHash: string): DecisionProductExecution {
  const parsed = DecisionProductExecutionSchema.parse(supplied);
  if (contentHash(parsed) !== responseHash) throw new Error("product_idempotency_replay_hash_mismatch");
  const request = DecisionProductRequestSchema.parse(requestValue);
  const { response, envelope } = parsed;
  const requestHash=contentHash(request);
  const decisionId=`decision-${contentHash({requestId:request.requestId,idempotencyKey:request.idempotencyKey}).slice(0,32)}`;
  const projection = parseRelevantUserProjection(parsed.projection);
  const assertHash = (value: object, field: string) => assertContentHash(value as Record<string, unknown>, field);
  assertHash(response, "resultHash"); assertHash(envelope, "envelopeHash");
  assertHash(response.interpretation, "interpretationHash");
  for (const candidate of response.candidates) {
    assertHash(candidate, "candidateHash"); assertHash(candidate.presentation, "presentationHash");
    assertHash(candidate.rankVector, "vectorHash");
  }
  if (envelope.decisionId !== decisionId || response.decisionId !== envelope.decisionId
    || envelope.requestHash !== requestHash || response.requestHash !== envelope.requestHash
    || envelope.idempotencyIdentityHash !== contentHash({subjectBindingHash:actor.subjectBindingHash,idempotencyKey:request.idempotencyKey,requestHash})
    || envelope.actor.subjectBindingHash !== actor.subjectBindingHash
    || envelope.actor.sessionBindingHash !== actor.sessionBindingHash
    || envelope.authority.authorizedCity !== response.interpretation.targetCity
    || response.envelopeHash !== envelope.envelopeHash
    || envelope.bindings.contextHash !== response.interpretation.interpretationHash
    || envelope.bindings.userProjectionHash !== projection.projectionHash
    || projection.decisionId !== envelope.decisionId
    || (projection.status === "ACTIVE" && projection.subjectBindingHash !== actor.subjectBindingHash)
    || response.personalization.projectionHash !== projection.projectionHash
    || response.personalization.state !== projection.status || response.personalization.neutralReason !== projection.neutralReason
    || envelope.bindings.rankingPolicyHash !== DECISION_PRODUCT_RANKING_POLICY.policyHash
    || response.rankingPolicyHash !== DECISION_PRODUCT_RANKING_POLICY.policyHash
    || (!LIBRARIAN_EVALUATOR_VERSIONS.includes(envelope.bindings.evaluatorContractVersion) && envelope.bindings.evaluatorContractVersion !== "decision-vnext-product-evaluator@1.0")
    || canonicalJson(response.alternative.requested) !== canonicalJson(request.alternativeRequested)
    || canonicalJson(response.reject.candidateIds) !== canonicalJson(request.rejectedCandidateIds)) {
    throw new Error("product_idempotency_replay_binding_invalid");
  }
  const events = buildDecisionLearningEvents({ request, projection, sessionId: actor.sessionId,
    decisionId: envelope.decisionId, contextHash: envelope.bindings.contextHash, occurredAt: envelope.authority.serverTime });
  const learn=canLearnFromProjection(projection);
  if (canonicalJson(events) !== canonicalJson(parsed.learningEvents) || response.learning.eventCount !== events.length
    || response.learning.mode !== (learn ? "CONSENT_BOUND_EVENTS" : "DISABLED_NEUTRAL")
    || response.learning.acknowledgement !== (learn ? "CONSENT_BOUND_IDEMPOTENT" : "NOT_APPLICABLE_NEUTRAL")) {
    throw new Error("product_idempotency_replay_binding_invalid");
  }
  return deepFreeze(parsed);
}

/** Full-request retries still recheck current eligibility and privacy. */
export function validateDecisionProductReplay(input: DecisionProductBuildInput, supplied: unknown, responseHash: string): DecisionProductExecution {
  const parsed=validateDecisionProductStoredResult(input.request, input.actor, supplied, responseHash);
  const current=buildDecisionProductExecution(input);
  const {response,projection}=parsed;
  if(projection.status!==current.projection.status || projection.neutralReason!==current.projection.neutralReason
    || parsed.envelope.authority.authorizedCity!==input.authority.authorizedCity
    || parsed.envelope.bindings.evaluatorContractVersion!==input.evaluatorContractVersion) throw new Error("product_idempotency_replay_binding_invalid");
  // A replay cannot revive an option that is no longer eligible or open in the
  // current canonical evaluation (including moderation and availability).
  for (const candidate of response.candidates) {
    const fresh = current.response.candidates.find(item => item.spotId === candidate.spotId);
    if (!fresh || candidate.rank !== null && fresh.rank === null
      || fresh.contextualReject !== candidate.contextualReject
      || fresh.tier !== candidate.tier || fresh.actualAvailability !== candidate.actualAvailability
      || canonicalJson(fresh.failedHardConstraints) !== canonicalJson(candidate.failedHardConstraints)
      || canonicalJson(fresh.unknownHardConstraints) !== canonicalJson(candidate.unknownHardConstraints)) {
      throw new Error("product_idempotency_replay_eligibility_changed");
    }
  }
  return parsed;
}

export type DecisionProductRuntimeBoundary = "REQUEST_START" | "AUTH" | "RATE_LIMIT" | "BODY_PARSE" | "INTERACTION_AUTHORITY" | "INTERPRETATION" | "EVALUATION" | "IDEMPOTENCY" | "LEARNING" | "FINAL_OUTPUT";
export interface DecisionProductRuntimeTiming {
  readonly stage: DecisionProductRuntimeBoundary;
  readonly controlBeforeMs: number;
  readonly operationMs: number;
  readonly controlAfterMs: number;
}
export interface DecisionProductAuthenticatedActor { readonly userId: string; readonly subjectBindingHash: string; readonly authenticationContextHash: string; readonly sessionBindingHash: string; readonly sessionId: string }
export type DecisionProductUnderstanding = LibrarianRequest | {
  readonly meaning: LibrarianRequest | null;
  readonly clarification: string;
};

export interface DecisionProductRuntimePorts {
  readonly auth: { authenticate(token: string, signal: AbortSignal): Promise<DecisionProductAuthenticatedActor | null> };
  readonly rateLimit: { consume(subjectBindingHash: string, signal: AbortSignal): Promise<boolean> };
  readonly control: { assertBoundary(boundary: DecisionProductRuntimeBoundary, signal: AbortSignal): Promise<void> | void; readonly timeoutMilliseconds: number; readonly maxRequestBytes: number };
  readonly understand?: (request: DecisionProductRequest, actor: DecisionProductAuthenticatedActor, signal: AbortSignal) => Promise<DecisionProductUnderstanding>;
  readonly interpret?: (request: DecisionProductRequest, actor: DecisionProductAuthenticatedActor, signal: AbortSignal) => Promise<DecisionProductRequest>;
  readonly evaluate: (request: DecisionProductRequest, actor: DecisionProductAuthenticatedActor, signal: AbortSignal, meaning?: LibrarianRequest) => Promise<Omit<DecisionProductBuildInput, "request" | "actor">>;
  readonly idempotency: {
    lookup?(input: {subjectBindingHash:string;idempotencyKey:string;payloadHash:string}, signal:AbortSignal): Promise<
      {status:"PENDING"|"EXPIRED"|"CONFLICT"|"REQUIRES_RECHECK"} | {status:"REPLAYED";execution:unknown;responseHash:string}>;
    commit(input: { subjectBindingHash: string; idempotencyKey: string; payloadHash: string; execution: DecisionProductExecution; feedbackSnapshot?: { query: string; meaning: unknown; reference: unknown; visibleCandidateIds: readonly string[]; projectionVersion: string } }, signal: AbortSignal): Promise<{ status: "CREATED" } | { status: "REPLAYED"; execution: unknown; responseHash: string } | { status: "CONFLICT" | "EXPIRED" }> };
  readonly interaction: { resolve(input: { request: DecisionProductInteractionRequest; actor: DecisionProductAuthenticatedActor }, signal: AbortSignal): Promise<
    { status: "AUTHORIZED"; sessionId: string; spotId: string; contextBindingHash: string; occurredAt: string }
    | { status: "SUPPRESSED_NO_CONSENT" }
  > };
  readonly learning: {
    readonly contractVersion: "backyrd.user-intelligence.product-decision-learning-port@1.0";
    record(event: ProductDecisionLearningInput, signal: AbortSignal): Promise<unknown>;
  };
  readonly diagnostics?: {
    readonly referenceId?: string;
    reportResult?(response: DecisionProductResponse): void;
    reportFailure(stage: string, code: string, diagnostic?: DecisionFailureReport): void;
    reportTimings?(outcome: "SUCCESS" | "ERROR", stages: readonly DecisionProductRuntimeTiming[]): void;
  };
}

export class DecisionProductError extends Error {
  constructor(readonly code: string, readonly status: number, readonly publicMessage: string, readonly diagnostic?: DecisionFailureCause) { super(code); this.name = "DecisionProductError"; }
}

const errorResponse = (error: DecisionProductError, referenceId?: string) => new Response(JSON.stringify({ contractVersion: PRODUCT_DECISION_VERSIONS.error, status: "UNAVAILABLE", error: { code: error.code, message: error.publicMessage, ...(referenceId ? { referenceId } : {}) }, legacyFallbackUsed: false }), { status: error.status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...(error.code === "DECISION_NUKNUK_BUSY" ? { "retry-after": "2" } : {}) } });

/** Exactly one vNext product route. No allowlist, legacy invocation, dual run or fallback hook exists. */
export function createDecisionProductHttpHandler(ports: DecisionProductRuntimePorts): (request: Request) => Promise<Response> {
  return async (request) => {
    const abort = new AbortController();
    const referenceId = ports.diagnostics?.referenceId && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(ports.diagnostics.referenceId) ? ports.diagnostics.referenceId : crypto.randomUUID();
    const timings: DecisionProductRuntimeTiming[] = [];
    const reportTimings = (outcome: "SUCCESS" | "ERROR") => {
      try { ports.diagnostics?.reportTimings?.(outcome, timings); } catch { /* Diagnostics may never affect a Decision. */ }
    };
    let stage: string = "REQUEST_START";
    const timeoutError = new DecisionProductError("REQUEST_TIMEOUT", 504, "Die sichere Auswertung hat zu lange gedauert.");
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => { abort.abort(timeoutError); reject(timeoutError); }, ports.control.timeoutMilliseconds);
    });
    const race = <T>(operation: Promise<T>): Promise<T> => Promise.race([operation, deadline]);
    const at = async <T>(boundary: DecisionProductRuntimeBoundary, operation: (signal: AbortSignal) => Promise<T>): Promise<T> => {
      stage = boundary;
      const elapsed = { stage: boundary, controlBeforeMs: 0, operationMs: 0, controlAfterMs: 0 };
      const measure = async <V>(key: "controlBeforeMs" | "operationMs" | "controlAfterMs", call: () => Promise<V> | V): Promise<V> => {
        const started = performance.now();
        try { return await race(Promise.resolve(call())); }
        finally { elapsed[key] = Math.round(performance.now() - started); }
      };
      try {
        await measure("controlBeforeMs", () => ports.control.assertBoundary(boundary, abort.signal));
        const result = await measure("operationMs", () => operation(abort.signal));
        // A control transition during an awaited operation must suppress its
        // result, including a response assembled from already-read data.
        await measure("controlAfterMs", () => ports.control.assertBoundary(boundary, abort.signal));
        return result;
      } finally { timings.push(elapsed); }
    };
    try {
      await at("REQUEST_START", async () => undefined);
      if (request.method !== "POST") throw new DecisionProductError("METHOD_NOT_ALLOWED", 405, "Diese Decision-Route unterstützt nur POST.");
      const token = (request.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
      if (!token) throw new DecisionProductError("UNAUTHENTICATED", 401, "Bitte melde dich an.");
      const actor = await at("AUTH", (signal) => ports.auth.authenticate(token, signal));
      if (!actor) throw new DecisionProductError("UNAUTHENTICATED", 401, "Die Anmeldung ist ungültig oder abgelaufen.");
      if (!await at("RATE_LIMIT", (signal) => ports.rateLimit.consume(actor.subjectBindingHash, signal))) throw new DecisionProductError("RATE_LIMITED", 429, "Zu viele Anfragen. Bitte versuche es später erneut.");
      const parsedRequest = await at("BODY_PARSE", async () => {
        const text = await request.text(); if (new TextEncoder().encode(text).length > ports.control.maxRequestBytes) throw new DecisionProductError("REQUEST_TOO_LARGE", 413, "Die Anfrage ist zu groß.");
        let raw: unknown; try { raw = JSON.parse(text); } catch { throw new DecisionProductError("INVALID_JSON", 400, "Die Anfrage enthält kein gültiges JSON."); }
        const version = raw && typeof raw === "object" && "contractVersion" in raw ? (raw as { contractVersion?: unknown }).contractVersion : null;
        return version === PRODUCT_DECISION_VERSIONS.interactionRequest
          ? DecisionProductInteractionRequestSchema.parse(raw)
          : DecisionProductRequestSchema.parse(raw);
      });
      if (parsedRequest.contractVersion === PRODUCT_DECISION_VERSIONS.interactionRequest) {
        const authority = await at("INTERACTION_AUTHORITY", (signal) => ports.interaction.resolve({ request: parsedRequest, actor }, signal));
        if (authority.status === "AUTHORIZED" && !isEventCandidateId(parsedRequest.candidateId)) {
          const event = buildAuthorizedDecisionInteractionLearningEvent({ request: parsedRequest, authority });
          await at("LEARNING", async (signal) => {
            if (ports.learning.contractVersion !== "backyrd.user-intelligence.product-decision-learning-port@1.0") throw new Error("product_decision_learning_port_version_invalid");
            ProductDecisionLearningReceiptSchema.parse(await ports.learning.record(event, signal));
          });
        }
        await at("FINAL_OUTPUT", async () => undefined);
        const response = DecisionProductInteractionResponseSchema.parse({
          contractVersion: PRODUCT_DECISION_VERSIONS.interactionResponse,
          status: "ACKNOWLEDGED",
          decisionId: parsedRequest.decisionId,
          candidateId: parsedRequest.candidateId,
          eventType: parsedRequest.eventType,
          legacyWriteUsed: false,
          fallbackUsed: false,
        });
        reportTimings("SUCCESS");
        return new Response(JSON.stringify(response), { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
      }
      if (request.headers.get("x-backyrd-decision-result") === "1") {
        const lookup=ports.idempotency.lookup;
        if(!lookup) throw new Error("product_result_lookup_unavailable");
        const found=await at("IDEMPOTENCY",signal=>lookup({subjectBindingHash:actor.subjectBindingHash,idempotencyKey:parsedRequest.idempotencyKey,payloadHash:contentHash(parsedRequest)},signal));
        await at("FINAL_OUTPUT",async()=>undefined);
        const headers={"content-type":"application/json; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"};
        if(found.status==="PENDING") return new Response(JSON.stringify({contractVersion:"backyrd.decision-vnext.product-result-status@1.0",status:"PENDING",requestId:parsedRequest.requestId,retryAfterMs:3000}),{status:200,headers});
        if(found.status!=="REPLAYED") throw new DecisionProductError("DECISION_UNAVAILABLE",503,"Dein Ergebnis muss neu geprüft werden. Bitte versuche die Suche erneut.");
        const stored=validateDecisionProductStoredResult(parsedRequest,actor,found.execution,found.responseHash);
        return new Response(JSON.stringify(stored.response),{status:200,headers});
      }
      if (ports.understand && ports.interpret) throw new Error("product_interpretation_composition_ambiguous");
      const understanding = ports.understand
        ? await at("INTERPRETATION", signal => ports.understand!(parsedRequest, actor, signal)) : undefined;
      const answer = understanding && 'meaning' in understanding ? understanding : undefined;
      if (answer && !/^[^?!<>\r\n]{9,239}\?$/u.test(answer.clarification)) throw new Error("product_clarification_invalid");
      if (answer && !answer.meaning) {
        await at("FINAL_OUTPUT", async () => undefined);
        throw new DecisionProductError("DECISION_NEEDS_CLARIFICATION", 422, answer.clarification);
      }
      const meaningValue = understanding && 'meaning' in understanding ? understanding.meaning : understanding;
      const meaning = meaningValue ? prepareLibrarianRequest({
        contractVersion: LUNA_LIBRARIAN_CONTRACT_VERSION, output: meaningValue.raw,
        sourceText: meaningValue.source.sourceText, reference: meaningValue.source.reference,
      }) : undefined;
      if (meaning && (meaning.source.sourceText !== parsedRequest.naturalLanguage || meaning.requestHash !== meaningValue!.requestHash)) {
        throw new Error("product_librarian_source_binding_invalid");
      }
      const productRequest = ports.interpret
        ? DecisionProductRequestSchema.parse(await at("INTERPRETATION", (signal) => ports.interpret!(parsedRequest, actor, signal)))
        : parsedRequest;
      const withoutInterpretedFields = (explicit: DecisionProductRequest["explicit"]): Record<string, unknown> =>
        Object.fromEntries(Object.entries(explicit).filter(([key]) =>
          !["primaryIntent", "secondaryIntent", "softPreferences", "hardConstraints", "unresolvedTerms"].includes(key)));
      const originalSoft = new Set(parsedRequest.explicit.softPreferences ?? []);
      const interpretedSoft = new Set(productRequest.explicit.softPreferences ?? []);
      const originalHard = new Set(parsedRequest.explicit.hardConstraints ?? []);
      const interpretedHard = new Set(productRequest.explicit.hardConstraints ?? []);
      const originalUnresolved = new Set(parsedRequest.explicit.unresolvedTerms ?? []);
      const interpretedUnresolved = new Set(productRequest.explicit.unresolvedTerms ?? []);
      if (productRequest.requestId !== parsedRequest.requestId || productRequest.idempotencyKey !== parsedRequest.idempotencyKey
        || productRequest.naturalLanguage !== parsedRequest.naturalLanguage
        || canonicalJson(productRequest.alternativeRequested) !== canonicalJson(parsedRequest.alternativeRequested)
        || canonicalJson(productRequest.previouslyPresentedCandidateIds) !== canonicalJson(parsedRequest.previouslyPresentedCandidateIds)
        || canonicalJson(productRequest.rejectedCandidateIds) !== canonicalJson(parsedRequest.rejectedCandidateIds)
        || canonicalJson(withoutInterpretedFields(productRequest.explicit)) !== canonicalJson(withoutInterpretedFields(parsedRequest.explicit))
        || Object.hasOwn(parsedRequest.explicit, "primaryIntent") && productRequest.explicit.primaryIntent !== parsedRequest.explicit.primaryIntent
        || Object.hasOwn(parsedRequest.explicit, "secondaryIntent") && productRequest.explicit.secondaryIntent !== parsedRequest.explicit.secondaryIntent
        || [...originalSoft].some((value) => !interpretedSoft.has(value))
        || [...interpretedSoft].some((value) => !originalSoft.has(value) && decodeWorldPreference(value) === null)
        || [...originalHard].some((value) => !interpretedHard.has(value))
        || [...interpretedHard].some((value) => !originalHard.has(value) && value !== PRODUCT_INDOOR_CONSTRAINT && decodeWorldQueryConstraint(value) === null)
        || [...originalUnresolved].some((value) => !interpretedUnresolved.has(value))) {
        throw new Error("product_ai_intent_request_boundary_invalid");
      }
      const evaluated = await at("EVALUATION", (signal) => ports.evaluate(productRequest, actor, signal, meaning));
      stage = "RESPONSE_BUILD";
      const expectedInput = { request: productRequest, actor, ...evaluated, ...(answer ? { clarification: answer.clarification } : {}) }; const execution = buildDecisionProductExecution(expectedInput);
      const committed = await at("IDEMPOTENCY", (signal) => ports.idempotency.commit({ subjectBindingHash: actor.subjectBindingHash, idempotencyKey: productRequest.idempotencyKey, payloadHash: contentHash(productRequest), execution,
        feedbackSnapshot: { query: parsedRequest.naturalLanguage, meaning: meaning?.raw ?? null, reference: meaning?.source.reference ?? null,
          visibleCandidateIds: projectMobileDecisionCandidatesV1(execution.response).map(candidate => candidate.spotId), projectionVersion: MOBILE_DECISION_FEEDBACK_PROJECTION_VERSION } }, signal));
      if (committed.status === "CONFLICT" || committed.status === "EXPIRED") throw new DecisionProductError("IDEMPOTENCY_CONFLICT", 409, "Diese Anfrage-ID wurde bereits mit anderen Eingaben verwendet oder ist abgelaufen.");
      const resolved = committed.status === "REPLAYED" ? validateDecisionProductReplay(expectedInput, committed.execution, committed.responseHash) : execution;
      await at("LEARNING", async (signal) => {
        if (ports.learning.contractVersion !== "backyrd.user-intelligence.product-decision-learning-port@1.0") throw new Error("product_decision_learning_port_version_invalid");
        for (const event of resolved.learningEvents) {
          const receipt = ProductDecisionLearningReceiptSchema.parse(await ports.learning.record(event, signal));
          if (!receipt.persisted || receipt.neutralProjectionRequired || !["PERSISTED", "REPLAYED"].includes(receipt.status)) throw new Error("product_decision_learning_projection_became_neutral");
        }
      });
      await at("FINAL_OUTPUT", async () => undefined);
      try { ports.diagnostics?.reportResult?.(resolved.response); } catch { /* Diagnostics may never affect a Decision. */ }
      reportTimings("SUCCESS");
      return new Response(JSON.stringify(resolved.response), { status: 200, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    } catch (error) {
      const known = error instanceof DecisionProductError ? error : error instanceof Error && error.message === "product_luna_understanding_unresolved"
        ? new DecisionProductError("DECISION_UNAVAILABLE", 503, "Da hat sich NukNuk kurz verheddert. Probieren wir’s noch einmal?") : new DecisionProductError("DECISION_UNAVAILABLE", 503, "Decision ist momentan nicht verfügbar. Bitte versuche es später erneut.");
      const cause = safeFailureCause(known.diagnostic ?? runtimeFailure(error, known.code, stage));
      const internalCode = cause.reason.startsWith("product_") ? cause.reason : known.code;
      const diagnostic = ["DECISION_NEEDS_CLARIFICATION", "DECISION_NUKNUK_NEW_PLAN", "DECISION_NUKNUK_OFF_TOPIC"].includes(known.code)
        ? undefined : { ...cause, referenceId };
      try { ports.diagnostics?.reportFailure(stage, internalCode, diagnostic); } catch { /* Diagnostics may never change the fail-closed response. */ }
      reportTimings("ERROR");
      return errorResponse(known, diagnostic?.referenceId);
    } finally { if (timeout) clearTimeout(timeout); abort.abort(); }
  };
}
