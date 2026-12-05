import { applyCommunityMoodFit, communityMoodEvidence, communityTasteEvidence } from "./product-community-moods.js";
import { baselSearchAnchor, librarianCityIdentifier, librarianDiscoveryLocalities } from "./product-librarian-geography.js";
import { requiredRequestIssue, librarianSearchCriterion } from "./product-librarian-plan.js";
import { librarianCompanionContext } from "./product-librarian-eligibility.js";
import { decodeWorldQueryConstraint } from "./product-query-semantics.js";
import { PRODUCT_LIBRARIAN_EVALUATOR_VERSION, PRODUCT_EVENT_LIBRARIAN_EVALUATOR_VERSION, librarianMandatoryEvidenceSatisfied, librarianVisitPurpose } from "./product-librarian-language.js";
import { projectDecisionEventOccurrences } from "./product-event-candidates.js";
import { librarianPrimaryPurposeGroups } from "./product-librarian-world-language.js";
import { ACCEPTED_SOURCE_POLICY, REGISTRY_HASH, REGISTRY_VERSION, experienceBookingMode, librarianConcept, parseExperienceProfile, spotTypeSupports } from "@backyrd/world-knowledge-core";
import type { RelevantUserProjection } from "@backyrd/user-intelligence-vnext-core";
import { contentHash, deepFreeze, withContentHash } from "./canonical.js";
import { prepareLibrarianRequest, LUNA_LIBRARIAN_CONTRACT_VERSION, type LibrarianRequest, type LibrarianFact, type LunaExpression } from "./product-luna-librarian.js";
import { searchLibrarianCatalogWithWorlds, type LibrarianCandidate, type LibrarianConditionEvidence, type LibrarianFactAssessment } from "./product-librarian-matching.js";
import { createLibrarianVisitWindow } from "./product-librarian-time.js";
import { type ProductWorldView } from "./product-world-resolver-binding.js";
import { evaluateProductWorldViews, userTasteMatches } from "./product-v1-evaluator.js";
import { DECISION_PRODUCT_EVALUATION_POLICY, DECISION_PRODUCT_EVALUATION_RELEASE, DECISION_PRODUCT_INTENT_POLICY } from "./product-v1-authority.js";
import { DecisionProductContextSchema, DecisionProductCandidateAssessmentSchema, DecisionProductEvaluationSchema, DecisionProductPresentationSchema, DecisionProductWorldCohortSchema, PRODUCT_DECISION_VERSIONS, type DecisionProductContext, type DecisionProductRequest } from "./product-v1-contracts.js";

export { PRODUCT_LIBRARIAN_EVALUATOR_VERSION, PRODUCT_EVENT_LIBRARIAN_EVALUATOR_VERSION } from "./product-librarian-language.js";
const cityKey = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").trim().toLowerCase();

export function canonicalLibrarianCity(city: string): string {
  const canonical = librarianCityIdentifier(city);
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(canonical)) throw new Error("product_target_area_invalid");
  return canonical;
}

/** A typed destination, never a second reading of the original sentence. */
export function librarianTargetCity(request: DecisionProductRequest, meaning: LibrarianRequest): string {
  const destinations = meaning.facts.filter(f => f.key === "location.destination" && f.modality === "REQUIRED" && f.value.kind === "TEXT")
    .map(f => f.value.kind === "TEXT" ? f.value.text : "");
  const municipalities = destinations.filter(destination => !baselSearchAnchor(destination));
  const choices = [...new Map(municipalities.map(c => [cityKey(c), c])).values()];
  const anchorCity = destinations.length > municipalities.length ? "Basel" : undefined;
  // The deployed context RPC currently authorizes one city per request. A
  // cross-city alternative is not flattened into the first city in its list.
  if (choices.length > 1) throw new Error("product_librarian_multiple_cities_unavailable");
  const contextualCity = request.explicit.targetCityRole === "SEARCH_CONTEXT";
  const city = contextualCity ? choices[0] ?? request.explicit.targetCity ?? anchorCity
    : request.explicit.targetCity ?? choices[0] ?? anchorCity;
  if (!city) throw new Error("product_target_area_required");
  if (!contextualCity && choices.length && cityKey(city) !== cityKey(choices[0]!)) throw new Error("product_librarian_explicit_city_mismatch");
  return canonicalLibrarianCity(city);
}

/** Display/learning context only. Matching below receives the entire plan;
 * these bounded legacy metadata fields never become its input. */
function contextFor(request: DecisionProductRequest, meaning: LibrarianRequest, city: string): DecisionProductContext {
  const active = meaning.facts.filter(f => !["EXCLUDED", "NOT_REQUIRED", "PREFERRED"].includes(f.modality));
  const dates = [...new Set(active.flatMap(f => f.value.kind === "DATE" && f.value.operator === "EQ" ? [f.value.date] : []))];
  const phases = [...new Set(active.flatMap(f => f.value.kind === "DAY_PHASE" ? [f.value.phase] : []))];
  const counts = active.flatMap(f => f.key === "people.count" && f.value.kind === "COUNT" && f.value.operator === "EQ" ? [f.value.amount] : []);
  const ages = active.flatMap(f => f.key === "people.age" && f.value.kind === "AGE" && f.value.operator === "EQ" ? [f.value.amount] : []);
  const companions = librarianCompanionContext(meaning, active);
  const adultAccompanied = companions.adultAccompaniment;
  const childActivity = active.some(f => f.key === "condition.children" && f.value.kind === "TEXT"
    && librarianConcept(f.value.text) === "children_activity");
  const familyContext = companions.familyCompanionship && (companions.hasMinorChild || childActivity);
  const amounts = active.flatMap(f => ["budget.maximum", "budget.amount", "budget.target"].includes(f.key) && f.value.kind === "MONEY" && f.value.currency === "CHF" && Number.isInteger(f.value.amount) ? [f.value.amount] : []);
  const moods = meaning.facts.flatMap(f => f.key === "atmosphere.character" && f.value.kind === "TEXT" && f.modality !== "EXCLUDED" ? [librarianConcept(f.value.text)].filter((v): v is string => v !== null) : []);
  return deepFreeze(DecisionProductContextSchema.parse(withContentHash({
    contractVersion: PRODUCT_DECISION_VERSIONS.context, resolverVersion: "decision-vnext-librarian-context-v1",
    inputHash: contentHash({ requestHash: contentHash(request), meaningHash: meaning.requestHash }),
    primaryIntent: null, secondaryIntent: null, intentCompatibility: "NOT_APPLICABLE", occasion: request.explicit.occasion ?? null,
    moods: [...new Set(moods)].slice(0, 12), targetCity: city,
    dateTime: { state: dates.length === 1 ? "KNOWN" : "UNKNOWN", localDate: dates.length === 1 ? dates[0]! : null, dayPhase: phases.length === 1 ? phases[0]! : null, timeZone: meaning.source.reference.timezone },
    group: {
      size: counts.length === 1 ? counts[0]! : null,
      minimumAge: ages.length ? Math.min(...ages) : null,
      adultPresent: ages.some(age => age >= 18) || adultAccompanied,
      companionType: request.explicit.group?.companionType ?? (familyContext ? "FAMILY" : null),
    },
    budget: { state: amounts.length === 1 ? "KNOWN" : "UNKNOWN", amount: amounts.length === 1 ? amounts[0]! : null, currency: amounts.length === 1 ? "CHF" : null, perPerson: active.some(f => f.value.kind === "BUDGET_SCOPE" && f.value.scope === "PER_PERSON"), calibrationLabel: null },
    stayDuration: request.explicit.stayDuration ?? null, hardConstraints: [], softPreferences: [], unresolvedTerms: [],
    locationAuthority: { explicitTargetWins: true, authorizedCity: city, deviceCityUsed: false, state: "KNOWN" },
    limitations: ["DISPLAY_CONTEXT_IS_SUMMARY"], rawTextPersisted: false,
  }, "interpretationHash")));
}
const familyLabels: Readonly<Record<string, string>> = {
  "experience.activity": "die gewünschte Aktivität", "offer.kind": "die gewünschte Art des Angebots",
  "food.meal": "die Essensmöglichkeit", "food.drink": "die Getränkeauswahl", "food.diet": "die gewünschte Ernährung",
  "offer.feature": "die gewünschte Ausstattung", "offer.facility": "die gewünschte Einrichtung",
  "time.duration": "die gewünschte Aktivitätsdauer", "route.length": "die gewünschte Weglänge",
  "food.dish": "die gewünschte Speise", "food.cuisine": "die Küche", "offer.area": "der gewünschte Bereich",
  "atmosphere.character": "die gewünschte Atmosphäre", "atmosphere.music": "die gewünschte Musiksituation",
  "atmosphere.noise": "der gewünschte Geräuschpegel", "location.destination": "der gewünschte Ort",
  "participation.accessibility": "die gewünschte Zugänglichkeit",
  "offer.weather_suitability": "die gewünschte Wettereignung", "condition.weather_protection": "der Regenschutz",
  "offer.shade": "der gewünschte Schatten", "offer.temperature": "die gewünschte Temperaturausstattung",
  "participation.permission": "die gewünschte Erlaubnis",
  "participation.booking": "die gewünschte Reservationsregel", "participation.entry_mode": "die gewünschte Teilnahme ohne Voranmeldung",
  "eligibility": "die Besuchsbedingungen", "binding": "die Kombination deiner Wünsche",
};
// These labels describe the exact assessed value, so the card can distinguish
// a confirmed drink service from the requested cocktail preference.
const explanationLabels = new Map<string, string>([
  ["food.drink:cocktails", "Cocktails"],
  ["food.drink:cocktail", "Cocktails"],
  ["food.drink:drinks", "Getränke vor Ort"],
  ["food.drink:coffee", "Kaffee"],
  ["food.diet:vegetarian", "vegetarische Gerichte"],
  ["food.diet:vegan", "vegane Gerichte"],
  ["condition.weather_protection:covered", "Regenschutz"],
  ["experience.activity:playground", "ein Spielplatz"],
  ["offer.facility:playground", "ein Spielplatz"],
  ["offer.feature:wifi", "WLAN"],
  ["offer.facility:wifi", "WLAN"],
  ["atmosphere.noise:quiet", "eine ruhige Atmosphäre"],
  ["atmosphere.character:quiet", "eine ruhige Atmosphäre"],
  ["offer.area:indoor", "ein Bereich drinnen"],
  ["offer.area:outdoor", "ein Bereich draussen"],
  ["offer.area:terrace", "eine Terrasse"],
  ["participation.accessibility:step_free", "ein stufenloser Zugang"],
]);
const duty = (f: LibrarianFactAssessment) => f.modality === "REQUIRED" || f.modality === "EXCLUDED";
const codes = (values: readonly string[]) => values.length <= 30 ? values : [...values.slice(0, 29), "ADDITIONAL_LIBRARIAN_REQUIREMENTS"];
const factCode = (f: LibrarianFactAssessment) => `LBR:${contentHash({ id: f.factId, family: f.family }).slice(0, 24)}`;

function assessment(candidate: LibrarianCandidate, world: ProductWorldView, context: DecisionProductContext, request: DecisionProductRequest, projection: RelevantUserProjection, hasVisitEvidence: boolean, meaning: LibrarianRequest) {
  const hard = candidate.facts.filter(duty);
  const mustBeNearBeforeDeparture = meaning.facts.some(f => f.key === "location.return" && f.value.kind === "TEXT"
    && requiredInEveryAlternative(meaning.logic, meaning, near => near.key === "location.proximity" && near.value.kind === "TEXT"
      && baselSearchAnchor(near.value.text)?.id === baselSearchAnchor(f.value.text)?.id && !!baselSearchAnchor(near.value.text)))
    && requiredInEveryAlternative(meaning.logic, meaning, f => f.key === "time.duration" && f.value.kind === "DURATION"
      && f.value.measurementScope === "AVAILABLE_TOTAL" && f.value.includes.includes("TRAVEL"));
  const lacksTimeBoundProximity = mustBeNearBeforeDeparture
    && !hard.some(f => f.family === "location.proximity" && f.state === "MET" && f.reason === "VERIFIED_STRAIGHT_LINE_DISTANCE");
  const rejected = request.rejectedCandidateIds.includes(candidate.spotId);
  const codeForId = (id: string) => {
    const fact = candidate.facts.find(f => f.factId === id);
    return fact ? factCode(fact) : `LBR:${contentHash(id).slice(0,24)}`;
  };
  const confirmed = hard.filter(f => f.state === "MET" && !candidate.unknownFactIds.includes(f.factId) && !candidate.failedFactIds.includes(f.factId)).map(factCode);
  const unknown = [...new Set(candidate.unknownFactIds.map(codeForId))];
  const failed = [...new Set(candidate.failedFactIds.map(codeForId))];
  if (candidate.status === "PARTIAL" && !unknown.length) unknown.push("LIBRARIAN_VISIT_NOT_FULLY_PROVEN");
  if (!hasVisitEvidence) unknown.push("LIBRARIAN_CORE_NOT_PROVEN");
  if (candidate.status === "INELIGIBLE" && !failed.length) failed.push("LIBRARIAN_VISIT_CONTRADICTED");
  // Independently reject an inconsistent matcher admission before projection.
  const obligationsProven = candidate.conditionalPlans.length
    ? candidate.conditionalPlans.every(plan => plan.status === "CONFIRMED" && librarianMandatoryEvidenceSatisfied(plan.facts))
    : librarianMandatoryEvidenceSatisfied(candidate.facts);
  // Semantic fit and visit readiness are independent. An unknown timetable
  // does not erase a proven playground/meal/concert; it still blocks admission
  // below and may never be represented as a confirmed opening or booking.
  const experienceProven = (candidate.decisionProof.experience === "NOT_REQUESTED"
    ? candidate.decisionProof.semanticFit : candidate.decisionProof.experience) === "SUPPORTED";
  const coverage = experienceProven ? "CONFIRMED" : "UNKNOWN";
  const proofHashes = new Set(candidate.facts.flatMap(f => f.evidenceHashes));
  const core = { intentId: null, state: coverage, mappingIds: ["lossless-luna-plan"], worldFactKeys: world.facts.filter(f => proofHashes.has(f.entryHash)).map(f => f.key).slice(0,20), evidenceSourceHash: candidate.candidateHash };
  const contextual = (state: "CONFIRMED" | "NOT_APPLICABLE") => ({ state, mappingIds: [], evidenceSourceHash: candidate.candidateHash });
  const semanticKey = (id: string) => {
    const f = meaning.facts.find(f => f.id === id);
    if (!f) return contentHash({ family: candidate.facts.find(f => f.factId === id)?.family, id });
    const value = f.value.kind === "TEXT" ? librarianConcept(f.value.text) ?? f.value.text.trim().toLowerCase() : f.value;
    // Repeated meal/activity aliases express one wish, not two ranking votes.
    const family = ["experience.activity", "offer.kind", "food.meal", "food.option"].includes(f.key)
      && ["meal", "lunch", "dinner", "breakfast", "snacks", "aperitif"].includes(String(value)) ? "meal" : f.key;
    return contentHash({ family, value, subjects: [...f.subjectIds].sort(), modality: f.modality });
  };
  const factsById = new Map(meaning.facts.map(fact => [fact.id, fact]));
  const reasons = candidate.facts.filter(f => !["CONTEXT", "NOT_REQUIRED"].includes(f.state)
    && !(f.family === "atmosphere.character" && f.modality === "PREFERRED" && f.state !== "MET")).slice(0, 50).map(f => {
    const proven = f.state === "MET";
    const ageRequirement = f.reason === "AGE_REQUIREMENT_TO_CHECK" ? f.ageRequirement : undefined;
    const ageRequirementText = ageRequirement ? `${ageRequirement.scope === "OFFER" ? ageRequirement.label ?? "Dieses Angebot" : "Dieser Ort"}: ab ${ageRequirement.minimumAge} ${ageRequirement.minimumAge === 1 ? "Jahr" : "Jahren"}. Bitte prüfe die Altersgrenze vor dem Besuch.` : null;
    const ageNotice = ["CHILD_ENTRY_RULE_NOT_DOCUMENTED", "OFFER_MINIMUM_AGE_NOT_DOCUMENTED"].includes(f.reason);
    const requested = factsById.get(f.factId);
    const rawValue = requested?.value.kind === "TEXT" ? requested.value.text.trim().toLowerCase() : "";
    const concept = librarianConcept(rawValue) ?? rawValue;
    const smallVenue = f.family === "experience.character" && ["klein", "kleines lokal", "kleines restaurant"].includes(concept);
    const detail = f.modality === "EXCLUDED" ? undefined
      : explanationLabels.get(`${f.family}:${rawValue}`) ?? explanationLabels.get(`${f.family}:${concept}`);
    const label = (smallVenue && f.modality !== "EXCLUDED" ? proven ? "ein kleines Lokal" : "die Grösse des Lokals" : detail) ?? familyLabels[f.family] ?? (f.family.startsWith("budget.") ? "dein Budget" : f.family.startsWith("time.") ? "die gewünschte Besuchszeit" : "dieser Teil deines Wunsches");
    return { reasonCode: ageRequirement ? "librarian-age-requirement" : ageNotice ? "librarian-age-rules-unconfirmed" : f.reason === "QUALITATIVE_PRICE_LEVEL_COMPARED" ? "librarian-relative-price-level" : proven ? `LBR_EVIDENCE:${semanticKey(f.factId)}` : factCode(f), domain: proven && f.family === "eligibility" ? "CONTEXT" : proven ? "WORLD" : "LIMITATION", sourceHash: contentHash({ candidateHash: candidate.candidateHash, fact: f }),
      statementDe: ageRequirementText ?? (f.reason === "QUALITATIVE_PRICE_SCOPE_UNBOUND" ? "Das Preisniveau des gesamten Ortes belegt nicht die Kosten dieses Essensangebots." : f.reason === "QUALITATIVE_PRICE_EVIDENCE_MISSING" ? "Für dieses Angebot ist kein auswertbares Preisniveau hinterlegt." : f.reason === "QUALITATIVE_PRICE_EVIDENCE_CONFLICT" ? "Die hinterlegten Preisangaben widersprechen sich." : f.reason === "QUALITATIVE_PRICE_LEVEL_COMPARED" ? proven ? "Das hinterlegte Preisniveau passt zu deinem Preiswunsch. Konkrete Preise können abweichen." : "Das hinterlegte Preisniveau liegt über deinem Preiswunsch. Konkrete Preise bitte prüfen." : f.reason === "PARTICIPANT_AGES_MEET_VERIFIED_MINIMUM" ? "Die hinterlegte Altersgrenze wird von den berücksichtigten Personen erfüllt." : ageNotice ? "Die konkrete Alterseignung ist hier nicht vollständig dokumentiert. Bekannte Alters- und Begleitregeln werden berücksichtigt." : f.reason === "ADULT_ACCOMPANIMENT_CONTEXT_CONFIRMED" ? "Die nötige erwachsene Begleitung wird aus deinem Besuchskontext berücksichtigt." : f.reason === "REQUIRED_ADULT_ACCOMPANIMENT_EXPLICITLY_ABSENT" ? "Für das genannte Kinderalter ist erwachsene Begleitung erforderlich; die Kinder sollen aber allein teilnehmen." : f.reason === "VISIT_AREA_SCOPE_NOT_PROVEN" ? "Ein passender Teilbereich ist dokumentiert. Dass der gesamte Besuch im gewünschten Innen- oder Aussenbereich stattfinden kann, ist nicht belegt." : f.reason === "OFFER_OCCASION_CONTEXT_NOT_PROVEN" ? "Dieses Angebot ist für einen besonderen Anlass vorgesehen. Dass dieser Anlass zu deiner Suche passt, ist nicht bestätigt." : f.reason === "OFFER_OCCASION_EXCLUDED" ? "Dieses Angebot gehört zu einem Anlass, den du ausgeschlossen hast." : proven ? f.reason === "BOOKING_RECOMMENDED_NOT_MANDATORY" ? "Eine Reservation ist empfohlen, aber nicht vorgeschrieben. Freie Plätze sind nicht bestätigt." : f.reason === "SCOPED_PRICE_RANGE_BUDGET_CONFIRMED" ? "Dein Budget passt zur hinterlegten Preisspanne." : f.modality === "EXCLUDED" ? "Dein Ausschluss ist berücksichtigt." : `Bestätigt: ${label}.` : f.state === "FAILED" ? f.modality === "EXCLUDED" ? "Ein ausdrücklich ausgeschlossener Inhalt ist hier vorhanden." : `Nicht passend: ${label}.` : f.diagnosis === "UNSUPPORTED_REQUIREMENT" ? `Diesen Wunsch können wir noch nicht zuverlässig prüfen: ${label}.` : f.diagnosis === "REQUEST_NEEDS_CLARIFICATION" ? "Welches Budget pro Person passt für dich?" : `Noch nicht bestätigt: ${label}.`),
      confirmed: proven };
  }).filter((reason, index, rows) => reason.reasonCode !== "librarian-age-rules-unconfirmed" || rows.findIndex(row => row.reasonCode === reason.reasonCode) === index);
  // Branch evidence is conditional, even if the visit is fully supported in that branch.
  for (const branch of candidate.conditionalPlans.filter(plan => plan.status === "CONFIRMED" && librarianMandatoryEvidenceSatisfied(plan.facts))) {
    const conditions = branch.conditions.map(condition => {
      const state = meaning.weatherConditions.find(entry => entry.id === condition.conditionId)?.state;
      const weather: Readonly<Record<string, string>> = {RAIN:"Regen", DRY:"trockenem Wetter", SUN:"Sonnenschein", SNOW:"Schnee", HEAT:"Hitze", COLD:"Kälte", WIND:"Wind", THUNDERSTORM:"Gewitter"};
      const label = weather[state ?? ""];
      return label ? condition.truth ? `bei ${label}` : `ohne ${({DRY:"trockenes Wetter"} as Readonly<Record<string, string>>)[state ?? ""] ?? label}` : null;
    });
    if (conditions.length && conditions.every(Boolean))
      reasons.unshift({reasonCode:"librarian-confirmed-weather-branch",domain:"LIMITATION",sourceHash:contentHash(branch),
        statementDe:`Passend ${conditions.join(" und ")}. Welcher Wetterfall eintritt, ist offen.`,confirmed:false});
  }
  if (!mustBeNearBeforeDeparture && !hard.some(f => f.state === "FAILED")
    && hard.some(f => f.family === "location.proximity" && f.state === "MET" && f.reason === "VERIFIED_STRAIGHT_LINE_DISTANCE")
    && !meaning.facts.some(f => f.modality === "REQUIRED" && ["experience.activity", "offer.kind", "food.meal", "food.drink", "food.dish"].includes(f.key)))
    reasons.push({reasonCode:"librarian-provisional-nearby",domain:"LIMITATION",sourceHash:candidate.candidateHash,
      statementDe:"In der Nähe. Ob der Ort zu eurer geplanten Aktivität passt, ist noch offen.",confirmed:false});
  if (lacksTimeBoundProximity) failed.push("LIBRARIAN_TIME_BOUND_PROXIMITY_NOT_PROVEN");
  else if (mustBeNearBeforeDeparture) {
    const warmMealUnconfirmed = hard.some(f => f.family === "food.dish" && f.state === "UNKNOWN");
    reasons.unshift({reasonCode:"librarian-departure-time-unconfirmed",domain:"LIMITATION",sourceHash:candidate.candidateHash,
      statementDe:`In der Nähe des Ausgangspunkts. Gehweg, Essensdauer und rechtzeitige Rückkehr bitte prüfen.${warmMealUnconfirmed ? " Die gewünschte Speise ist noch nicht bestätigt." : ""}`,confirmed:false});
  }
  const pizzaDuty = requiredInEveryAlternative(meaning.logic, meaning, f =>
    f.key === "food.dish" && f.value.kind === "TEXT" && librarianConcept(f.value.text) === "pizza");
  if (pizzaDuty && hard.some(f => f.family === "food.dish" && f.state === "MET"))
    reasons.push({reasonCode:"librarian-pizza-offer-confirmed",domain:"WORLD",sourceHash:candidate.candidateHash,
      statementDe:"Ein Pizza-Angebot ist belegt.",confirmed:true});
  if (pizzaDuty && hard.some(f => f.family === "food.dish" && f.state === "MET")
    && hard.some(f => f.family === "budget.maximum" && f.state === "UNKNOWN"))
    reasons.unshift({reasonCode:"librarian-pizza-budget-unconfirmed",domain:"LIMITATION",sourceHash:candidate.candidateHash,
      statementDe:"Pizza ist belegt. Ob der Gesamtpreis für eure Gruppe im Budget liegt, ist noch offen.",confirmed:false});
  const unconfirmedMood = candidate.facts.filter(f => ["atmosphere.character","atmosphere.noise"].includes(f.family) && f.modality === "PREFERRED" && f.state !== "MET");
  const openCuisine = hard.filter(f => f.family === "food.cuisine" && f.modality === "EXCLUDED" && f.state === "UNKNOWN");
  const openPrice = candidate.facts.some(f => f.family === "budget.qualitative" && f.state === "UNKNOWN");
  if (openCuisine.length && hard.every(f => f.state === "MET" || openCuisine.includes(f))
      && hard.some(f => f.family === "food.meal" && f.state === "MET")
      && !candidate.failedFactIds.length
      && requiredInEveryAlternative(meaning.logic, meaning, f =>
        f.key === "food.meal" && f.value.kind === "TEXT" && librarianConcept(f.value.text) === "dinner")
      && !candidate.facts.some(f => f.family === "budget.qualitative" && f.state === "FAILED")) {
    reasons.unshift({reasonCode:"librarian-dinner-cuisine-unconfirmed",domain:"LIMITATION",sourceHash:candidate.candidateHash,
      statementDe:openPrice ? "Abendessen ist belegt. Küchenstil und Preisniveau sind noch offen." : "Abendessen ist belegt. Ob der Küchenstil zu deinem Wunsch passt, ist noch offen.",confirmed:false});
  }
  if (unconfirmedMood.length) reasons.push({reasonCode:"librarian-atmosphere-unconfirmed",domain:"LIMITATION",sourceHash:contentHash(unconfirmedMood),
    statementDe:"Das Angebot passt. Ob die Atmosphäre deinem Wunsch entspricht, ist noch nicht bestätigt.",confirmed:false});
  if (candidate.facts.some(f => f.reason === "DOCUMENTED_WHEELCHAIR_ACCESS_DETAILS")) {
    const labels: Readonly<Record<string, string>> = {
      "accessibility.accessible_indoor": "Innenbereich", "accessibility.accessible_outdoor": "Aussenbereich",
      "accessibility.accessible_seating": "Sitzplätze", "accessibility.accessible_toilet": "WC",
      "accessibility.step_free_entrance": "stufenloser Eingang", "accessibility.wheelchair_paths": "rollstuhlgängige Wege",
    };
    // This is the deterministic public accessibility assessment, using the
    // dedicated ACCESSIBILITY permission, not unrestricted generated copy.
    const rows = world.facts.filter(f => labels[f.key] && typeof f.value === "boolean"
      && f.authorizedUseCases?.includes("ACCESSIBILITY") && f.authorizedUseCases.includes("GENERAL_WORLD"));
    const yes = rows.filter(f => f.value === true).map(f => labels[f.key]);
    const no = rows.filter(f => f.value === false).map(f => labels[f.key]);
    if (rows.length) reasons.push({ reasonCode: "librarian-access-details", domain: "LIMITATION", sourceHash: contentHash(rows.map(f => f.entryHash)),
      statementDe: [yes.length ? `Als zugänglich erfasst: ${yes.join(", ")}.` : "", no.length ? `Als nicht vorhanden oder nicht zugänglich erfasst: ${no.join(", ")}.` : ""].filter(Boolean).join(" ").slice(0,500), confirmed: false });
  }
  const consumptionExceptions = candidate.facts.filter(f => f.state === "MET" && f.reason === "EXTERNAL_CONSUMPTION_ALLOWED")
    .flatMap(f => f.domainEvidence ?? []).filter(row => typeof row.details.exceptions === "string" && row.details.exceptions.length > 0);
  if (consumptionExceptions.length) reasons.push({ reasonCode: "librarian-external-consumption-exceptions", domain: "LIMITATION", sourceHash: contentHash(consumptionExceptions),
    statementDe: [...new Set(consumptionExceptions.map(row => `${row.details.consumption === "DRINK" ? "Eigene Getränke" : "Eigene Speisen"}: ${row.details.exceptions}`))].join(" ").slice(0,500), confirmed: false });
  const profileEntry = candidate.offerIds.length
    ? world.facts.find(f => f.key === "experience.profile" && f.authorizedUseCases?.includes("EXPLANATION"))
    : undefined;
  const explanatoryProfile = profileEntry ? parseExperienceProfile(profileEntry.value) : null;
  if (profileEntry && candidate.offerIds.length) {
    const activityIds = new Set(candidate.facts.filter(f => f.state === "MET" && (["experience.activity", "offer.kind", "condition.children", "experience.outcome", "experience.occasion"].includes(f.family) || f.family.startsWith("food."))).flatMap(f => f.offerIds));
    const offers = explanatoryProfile!.offers.filter(o => activityIds.has(o.id));
    const conditional = candidate.conditionalPlans.length > 0 || candidate.status !== "CONFIRMED";
    if (offers.length) reasons.unshift({ reasonCode: "librarian-selected-offers", domain: conditional ? "LIMITATION" : "WORLD", sourceHash: contentHash({ entryHash: profileEntry.entryHash, offerIds: offers.map(o => o.id) }),
      statementDe: `${conditional ? "Mögliche Angebote" : "Passende Angebote"}: ${offers.map(o => o.name).join(", ")}`.slice(0,500), confirmed: !conditional });
  }
  // Preserve explicit admission uncertainty from the selected offer. A hotel
  // breakfast is not proof that an external visitor can participate.
  const admissionNotes = explanatoryProfile?.offers.filter(o => candidate.offerIds.includes(o.id)).flatMap(o => o.properties
    .filter(p => p.state === "KNOWN" && p.key === "custom.detail" && typeof p.value === "string"
      && /\b(?:externe? (?:teilnahme|gäste)|external (?:guests|participation))\b/iu.test(p.value)
      && /\b(?:erfragen|prüfen|unklar|unbekannt|nicht bestätigt|check|unconfirmed)\b/iu.test(p.value))
    .map(p => ({offerId:o.id, text:String(p.value)}))) ?? [];
  const selectedStay = explanatoryProfile?.offers.some(o=>candidate.offerIds.includes(o.id) && o.kind === "OVERNIGHT_STAY");
  if (admissionNotes.length && !selectedStay) reasons.push({reasonCode:"librarian-external-admission-unconfirmed",domain:"LIMITATION",
    sourceHash:contentHash({entryHash:profileEntry!.entryHash,admissionNotes}),
    statementDe:`Teilnahme externer Gäste bitte vorab klären. Hinweis des Angebots: ${[...new Set(admissionNotes.map(n=>n.text))].join(" ")}`.slice(0,500),confirmed:false});
  if (!reasons.length) reasons.push({ reasonCode: "librarian-no-visit-evidence", domain: "LIMITATION", sourceHash: candidate.candidateHash, statementDe: "Für diesen Wunsch fehlen bestätigte Angaben zum passenden Angebot.", confirmed: false });
  if (candidate.facts.some(f=>f.state === "MET" && f.reason === "SCOPED_FREE_ADMISSION_CONFIRMED"))
    reasons.push({reasonCode:"librarian-free-admission",domain:"LIMITATION",sourceHash:contentHash(candidate.facts.filter(f=>f.reason === "SCOPED_FREE_ADMISSION_CONFIRMED")),statementDe:"Der Eintritt für das ausgewählte Angebot ist kostenlos. Optionale Zusatzleistungen sind damit nicht eingeschlossen.",confirmed:false});
  const temporal = candidate.facts.filter(f => f.family.startsWith("time.") && !["CONTEXT", "PREFERRED", "NOT_REQUIRED"].includes(f.modality)
    && f.reason !== "UNDATED_DAYPART_NO_OPENING_CLAIM" && f.reason !== "RETAINED_AS_REQUEST_CONTEXT");
  const availability = temporal.length ? temporal.some(f => f.state === "FAILED") ? "closed" : temporal.every(f => f.state === "MET") ? "open" : "unknown" : "not_requested";
  if (temporal.some(f => f.reason === "VISIT_TIME_UNCONFIRMED")) reasons.push({reasonCode:"librarian-visit-time-unconfirmed",domain:"LIMITATION",sourceHash:candidate.candidateHash,statementDe:"Der Spot passt zu deinem Wunsch. Öffnungs- und Angebotszeiten für den gewünschten Besuch sind noch nicht bestätigt.",confirmed:false});
  if (temporal.some(f => f.reason === "MEAL_VISIT_WINDOW_TOO_SHORT_TO_CONFIRM")) reasons.push({reasonCode:"librarian-meal-window-too-short",domain:"LIMITATION",sourceHash:candidate.candidateHash,statementDe:"Die bestätigten Öffnungs- und Angebotszeiten lassen nur einen kurzen Zeitraum für dein Essen. Ein ausreichend langer Besuch ist noch nicht bestätigt.",confirmed:false});
  const reserves = candidate.facts.flatMap(f => f.mealVisitReserve ? [f.mealVisitReserve] : []);
  for (const reserve of [...new Map(reserves.map(r => [r.sourceHash,r])).values()]) reasons.push({reasonCode:"librarian-meal-planning-reserve",domain:"LIMITATION",sourceHash:reserve.sourceHash,
    statementDe: reserve.mode === "QUICK"
      ? "Für einen kurzen Essensbesuch berücksichtigen wir 45 Minuten Zeit vor Ort. Die tatsächliche Bedienzeit ist damit nicht garantiert."
      : `Für dein Abendessen berücksichtigen wir ${reserve.minimumStayMinutes} Minuten Zeit vor Ort.${reserve.offerDurationMinutes && reserve.offerDurationMinutes > 90 ? " Die angegebene Angebotsdauer ist länger als unsere Standardreserve." : ""}${reserve.leadMinutes ? " Dazu kommen heute 30 Minuten Vorlauf für die Ankunft." : ""} Das ist eine Planungsreserve, keine garantierte Bedienzeit.`,confirmed:false});
  if (temporal.some(f => f.reason === "MEAL_VISIT_RESERVE_NOT_PROVEN")) reasons.push({reasonCode:"librarian-meal-reserve-unconfirmed",domain:"LIMITATION",sourceHash:candidate.candidateHash,
    statementDe:"Nach der möglichen Ankunft bleibt laut den bestätigten Öffnungszeiten nicht genügend belegte Zeit für diesen Essensbesuch.",confirmed:false});
  if (temporal.some(f => f.reason === "QUICK_MEAL_DURATION_NOT_SUITABLE")) reasons.push({reasonCode:"librarian-quick-meal-duration",domain:"LIMITATION",sourceHash:candidate.candidateHash,
    statementDe:"Die angegebene Dauer dieses Angebots passt nicht zu einem kurzen Essensbesuch.",confirmed:false});
  // Inherited hours are an explicit product rule, not a separately researched
  // timetable or confirmation of a free slot / course admission.
  const inheritedOffers = explanatoryProfile?.offers.filter(o => candidate.offerIds.includes(o.id) && o.schedule.length === 0).map(o => o.id) ?? [];
  if (!world.eventOccurrence && availability === "open" && inheritedOffers.length)
    reasons.push({ reasonCode: "librarian-inherited-spot-hours", domain: "LIMITATION", sourceHash: contentHash({candidateHash:candidate.candidateHash,offerIds:inheritedOffers}), statementDe: "Für dieses Angebot gelten die allgemeinen Öffnungszeiten des Ortes, da keine eigenen Zeiten hinterlegt sind. Freie Plätze oder eine Teilnahme sind damit nicht garantiert.", confirmed: false });
  if (candidate.facts.some(f => f.reason === "SCOPED_GROUP_CAPACITY_CONFIRMED_NOT_A_BOOKING"))
    reasons.push({ reasonCode: "librarian-capacity-not-booking", domain: "LIMITATION", sourceHash: candidate.candidateHash, statementDe: "Die Gruppengrösse passt zum Angebot. Freie Plätze für einen konkreten Termin sind damit nicht bestätigt.", confirmed: false });
  if (candidate.facts.some(f=>f.reason === "SAME_SPOT_FLEXIBLE_SEQUENCE_CONFIRMED" && f.state === "MET")) {
    reasons.push({reasonCode:"librarian-same-spot-sequence",domain:"WORLD",sourceHash:candidate.candidateHash,
      statementDe:"Beide gewünschten Angebote sind am selben Ort mit gemeinsamen regulären Zeitfenstern belegt.",confirmed:true});
    reasons.push({reasonCode:"librarian-sequence-visit-unconfirmed",domain:"LIMITATION",sourceHash:candidate.candidateHash,
      statementDe:"Ein konkreter Besuchstermin oder eine Buchung ist damit nicht bestätigt. Öffnungs- und Angebotszeiten vor dem Besuch prüfen.",confirmed:false});
  }
  const event = world.eventOccurrence;
  if (event) {
    if (!["PUBLISHED","SCHEDULED"].includes(event.eventStatus) || event.occurrenceStatus !== "SCHEDULED" || event.ticketStatus === "SOLD_OUT") failed.push("EVENT_NOT_SCHEDULED");
    reasons.unshift({reasonCode:"event-occurrence",domain:"WORLD",sourceHash:world.snapshotHash,statementDe:"Der Termin für diese Veranstaltung ist veröffentlicht.",confirmed:true});
    reasons.push({reasonCode:"event-ticket-availability",domain:"LIMITATION",sourceHash:world.snapshotHash,statementDe:"Ob du ein Ticket oder eine Anmeldung brauchst und noch teilnehmen kannst, bitte vorab prüfen.",confirmed:false});
  }
  // A genuine restaurant/café/bar visit outranks incidental catering at a
  // different primary venue. Positive classification evidence affects order
  // only, never proves meals, access or availability and never excludes a café
  // inside a museum. A requested non-food activity disables this preference.
  const activeDuties = meaning.facts.filter(f => f.modality === "REQUIRED" && candidate.selectedFactIds.includes(f.id));
  const visitPurpose = librarianVisitPurpose(activeDuties);
  const primaryGastronomy = !event && visitPurpose !== null && ["EAT","DRINKS","COFFEE_DAYTIME"].includes(world.spot.classification.primaryCategory ?? "");
  const coffeeVisit = visitPurpose === "COFFEE", drinksVisit = visitPurpose === "DRINKS";
  // A consumable coffee is sufficient for eligibility, but a dedicated cafe
  // is better evidence for a standalone coffee visit than incidental catering.
  // Mixed museum/coffee visits keep their own main purpose and offer proofs.
  const dedicatedCoffee = !event && coffeeVisit && (world.spot.classification.primaryCategory === "COFFEE_DAYTIME"
    || explanatoryProfile?.offers.some(o => candidate.offerIds.includes(o.id) && o.kind === "CAFE") === true);
  // A restaurant's generic drinks offer is not evidence of an independent bar.
  // The beverage itself must already be proven by the normal eligibility path.
  const dedicatedDrinks = !event && drinksVisit && (world.spot.classification.primaryCategory === "DRINKS"
    || world.spot.classification.placeTypes.some(type => spotTypeSupports(type, "BAR") || spotTypeSupports(type, "BREWERY")));
  const purposeGroups=librarianPrimaryPurposeGroups(activeDuties);
  const primaryDomain=!event && purposeGroups.includes(world.spot.classification.primaryCategory ?? "");
  const primaryPurpose = primaryDomain || !purposeGroups.length && (coffeeVisit ? world.spot.classification.primaryCategory === "COFFEE_DAYTIME" : drinksVisit ? dedicatedDrinks : primaryGastronomy);
  if (primaryDomain && visitPurpose === null) reasons.push({reasonCode:"primary-purpose-domain",domain:"WORLD",
    sourceHash:contentHash({world:world.snapshotHash,groups:purposeGroups,policy:"CANONICAL_PRIMARY_VISIT_DOMAIN@1"}),
    statementDe:"Der Ort ist auf das gesuchte Erlebnis ausgerichtet.",confirmed:true});
  if (dedicatedCoffee) reasons.push({reasonCode:"primary-purpose-coffee",domain:"WORLD",
    sourceHash:contentHash({world:world.snapshotHash,offers:candidate.offerIds,policy:"DEDICATED_COFFEE_VISIT"}),
    statementDe:"Ein eigenständiges Café- oder Kaffeeangebot passt zum Hauptanlass deines Besuchs.",confirmed:true});
  if (dedicatedDrinks) reasons.push({reasonCode:"primary-purpose-drinks",domain:"WORLD",sourceHash:world.snapshotHash,
    statementDe:"Der Ort ist als Bar, Pub oder vergleichbarer Getränkeort eingeordnet und passt zum Hauptanlass deines Besuchs.",confirmed:true});
  if (primaryGastronomy && !coffeeVisit && !drinksVisit) reasons.push({reasonCode:"primary-purpose-gastronomy",domain:"WORLD",sourceHash:world.snapshotHash,
    statementDe:"Der Ort ist als Gastronomie eingeordnet und passt damit zum gewünschten Essens- oder Getränkebesuch.",confirmed:true});
  const youngChildDiscovery = activeDuties.some(f=>f.key==="experience.activity" && f.value.kind==="TEXT" && librarianConcept(f.value.text)==="open_discovery")
    && librarianCompanionContext(meaning,meaning.facts).familyCompanionship
    && meaning.facts.some(f=>f.key==="people.age" && f.modality==="CONTEXT" && f.value.kind==="AGE"
        && f.value.operator==="EQ" && f.value.amount<=6 && f.value.amount<18);
  const dedicatedChildOffer = youngChildDiscovery && explanatoryProfile?.offers.some(o=>candidate.offerIds.includes(o.id)
    && ["MOVEMENT_PLAY","CHILDREN_COURSE"].includes(o.kind)) === true;
  if (dedicatedChildOffer) reasons.push({reasonCode:"visit-purpose-young-child",domain:"WORLD",
    sourceHash:contentHash({world:world.snapshotHash,offers:candidate.offerIds,policy:"DEDICATED_CHILD_OFFER"}),
    statementDe:"Ein eigenständiges Kinderangebot passt zur gemeinsamen Unternehmung mit deinem jungen Kind. Konkrete Altersregeln gelten weiterhin.",confirmed:true});
  // An indoor room is not proof of indoor swimming when its scope is a restaurant.
  const hasUnresolvedMandatoryScope = hard.some(f => f.family === "binding"
    && f.reason === "REQUIRED_FACTS_HAVE_NO_COMMON_SCOPED_WITNESS");
  const hasUnresolvedRequiredPlace = hard.some(f => f.family.startsWith("location.")
    && f.state !== "MET" && requiredInEveryAlternative(meaning.logic, meaning, fact => fact.id === f.factId));
  const hasUnprovenRequiredArea = hard.some(f => ["offer.area", "offer.weather_suitability", "condition.weather_protection"].includes(f.family)
    && f.state !== "MET" && requiredInEveryAlternative(meaning.logic, meaning, fact => fact.id === f.factId));
  const hasUnprovenRequiredCoreDetail = hard.some(f => ["experience.theme","food.cuisine"].includes(f.family) && f.modality === "REQUIRED"
    && f.state !== "MET" && requiredInEveryAlternative(meaning.logic, meaning, fact => fact.id === f.factId));
  // An evidenced experience can be shown as a provisional option when a
  // condition remains open. It cannot become a confirmed recommendation.
  if (candidate.status !== "INELIGIBLE" && !candidate.conditionalPlans.length
      && experienceProven && !failed.length && !hasUnresolvedMandatoryScope && !hasUnresolvedRequiredPlace && !hasUnprovenRequiredArea
      && !hasUnprovenRequiredCoreDetail
      && availability !== "closed" && (!hasVisitEvidence || unknown.length)) {
    reasons.push({
      reasonCode: "librarian-provisional-visit",
      domain: "LIMITATION",
      sourceHash: candidate.candidateHash,
      statementDe: "Für einen Teil deines Wunsches gibt es passende Angaben. Ob alle Bedingungen erfüllt sind, ist noch offen.",
      confirmed: false,
    });
  }
  const tastes = event ? [] : userTasteMatches(world, context, projection);
  if (candidate.decisionProof.semanticFit === "NOT_REQUESTED") reasons.push({
    reasonCode: "librarian-search-direction-missing", domain: "LIMITATION", sourceHash: candidate.candidateHash,
    statementDe: "Ort und Rahmenbedingungen allein belegen noch kein passendes Erlebnis.", confirmed: false,
  });
  if (!experienceProven && !candidate.conditionalPlans.length) reasons.push({
    reasonCode: "librarian-experience-not-proven", domain: "LIMITATION", sourceHash: candidate.candidateHash,
    statementDe: "Für das gewünschte Erlebnis fehlt uns ein belastbarer Beleg.", confirmed: false,
  });
  return DecisionProductCandidateAssessmentSchema.parse(withContentHash({
    ...(event?.matchedSpotId ? {relatedSpotId:event.matchedSpotId}:{}),
    contractVersion: PRODUCT_DECISION_VERSIONS.assessment, candidateId: candidate.spotId, snapshotHash: candidate.snapshotHash,
    tier: rejected || failed.length ? "INELIGIBLE" : candidate.status === "CONFIRMED" && hasVisitEvidence && obligationsProven && coverage === "CONFIRMED" ? "ELIGIBLE_CONFIRMED" : "UNCONFIRMED_FALLBACK",
    coreIntentCoverage: core, secondaryIntentCoverage: { ...core, state: "NOT_APPLICABLE" },
    worldClassification: { primaryVisitPurpose: null, primaryCategory: world.spot.classification.primaryCategory, placeTypes: world.spot.classification.placeTypes, evidenceSourceHash: world.snapshotHash },
    primaryVisitPurpose: contextual(primaryPurpose ? "CONFIRMED" : "NOT_APPLICABLE"), specificCoreClassification: { ...contextual("NOT_APPLICABLE"), state: coverage },
    onsiteOfferings: { ...contextual("NOT_APPLICABLE"), availableKinds: [], matchedKinds: [], relationships: [], confirmsCoreIntent: false },
    visitSituation: contextual(dedicatedChildOffer ? "CONFIRMED" : "NOT_APPLICABLE"), atmosphere: contextual(candidate.facts.some(f => f.family.startsWith("atmosphere.") && f.state === "MET") ? "CONFIRMED" : "NOT_APPLICABLE"),
    typicalDaypart: contextual("NOT_APPLICABLE"), actualAvailability: { status: availability, evidenceSourceHash: candidate.candidateHash },
    confirmedHardConstraints: codes(confirmed), unknownHardConstraints: codes(unknown), failedHardConstraints: codes(failed),
    matchedSoftPreferences: codes([...new Set(candidate.matchedPreferences.map(id => `LBR_PREF:${semanticKey(id).slice(0, 24)}`))]), userTasteMatches: tastes,
    conflicts: world.conflicts.map(c => c.code), reasons, limitations: [...new Set([...candidate.limitations, ...(unknown.length ? ["HARD_CONSTRAINT_EVIDENCE_UNKNOWN"] : []), ...(candidate.facts.length > 50 ? ["DISPLAY_REASONS_SUMMARIZED"] : [])])].slice(0, 30),
    rejectionClass: rejected ? "SITUATIONAL_REJECT" : "NONE", userIntelligenceInvolved: tastes.length > 0, userIntelligenceAffectsEligibility: false,
    neutralTieBreakerHash: contentHash({ spotId: candidate.spotId }),
  }, "assessmentHash"));
}

function requiredInEveryAlternative(node: LunaExpression, meaning: LibrarianRequest, predicate: (fact: LibrarianFact) => boolean): boolean {
  if (node.kind === "FACT") return meaning.facts.some(f => f.id === node.factId && f.modality === "REQUIRED" && predicate(f));
  if (node.kind === "ALL") return node.children.some(child => requiredInEveryAlternative(child, meaning, predicate));
  if (node.kind === "IF") return node.else !== null && requiredInEveryAlternative(node.then, meaning, predicate) && requiredInEveryAlternative(node.else, meaning, predicate);
  if (node.kind === "ANY" && node.strength === "PREFERRED") return false;
  return (node.kind === "FALLBACK" ? node.options : node.children).every(child => requiredInEveryAlternative(child, meaning, predicate));
}

/** Weather may only resolve an IF for the same visit window in every alternative. */
export function librarianWeatherVisitWindow(meaning: LibrarianRequest, serverTime: string) {
  const temporal = meaning.facts.filter(f => ["DATE", "CLOCK", "DAY_PHASE"].includes(f.value.kind) || f.key === "time.weekday");
  const common = temporal.filter(f => requiredInEveryAlternative(meaning.logic, meaning, candidate => candidate.id === f.id));
  const commonValues = new Set(common.map(f => contentHash({ key: f.key, value: f.value })));
  // An identical softer copy adds no constraint to the mandatory visit window.
  const relevant = temporal.filter(f => f.modality !== "PREFERRED" || !commonValues.has(contentHash({ key: f.key, value: f.value })));
  const dates = relevant.filter(f => f.value.kind === "DATE" && f.value.operator === "EQ" && f.modality !== "EXCLUDED");
  if (dates.length !== 1 || !relevant.some(f => f.value.kind === "CLOCK" || f.value.kind === "DAY_PHASE")
    || relevant.length !== common.length) return null;
  const visit = createLibrarianVisitWindow(common, meaning.source.reference.timezone, serverTime);
  return visit.complete && !visit.expired && visit.dates.length === 1 ? visit : null;
}

export function evaluateLibrarianProduct(input: {
  readonly request: DecisionProductRequest; readonly meaning: LibrarianRequest;
  readonly catalog: readonly unknown[]; readonly eventOccurrences?: unknown; readonly communityMoods?: unknown; readonly communityMoodVocabulary?: unknown; readonly authority: { readonly authorizedCity: string; readonly serverTime: string; readonly authorizedLocalities?: readonly string[] };
  readonly projection: RelevantUserProjection;
  readonly conditionEvidence?: readonly LibrarianConditionEvidence[];
  readonly onSearch?: (result: ReturnType<typeof searchLibrarianCatalogWithWorlds>["result"]) => void;
}) {
  const meaning = prepareLibrarianRequest({ contractVersion: LUNA_LIBRARIAN_CONTRACT_VERSION, output: input.meaning.raw, sourceText: input.meaning.source.sourceText, reference: input.meaning.source.reference });
  if (meaning.source.sourceText !== input.request.naturalLanguage || meaning.requestHash !== input.meaning.requestHash) throw new Error("product_librarian_source_binding_invalid");
  if (librarianTargetCity(input.request, meaning) !== input.authority.authorizedCity) throw new Error("product_librarian_city_binding_invalid");
  const eventViews = input.request.includeEvents === true ? projectDecisionEventOccurrences(input.eventOccurrences, input.authority.authorizedCity, input.authority.serverTime, input.authority.authorizedLocalities ?? librarianDiscoveryLocalities(input.authority.authorizedCity)) : [];
  const { result, worlds } = searchLibrarianCatalogWithWorlds({ request: meaning, catalog: input.catalog, eventViews, authority: { city: input.authority.authorizedCity, now: input.authority.serverTime, ...(input.authority.authorizedLocalities ? {authorizedLocalities: input.authority.authorizedLocalities} : {}) }, ...(input.conditionEvidence ? { conditionEvidence: input.conditionEvidence } : {}), limit: 1500 });
  input.onSearch?.(result);
  const byId = new Map(worlds.map(w => [w.spot.spotId, w]));
  const ids = [...byId.keys()].sort();
  const candidateSetHash = contentHash(ids), context = contextFor(input.request, meaning, input.authority.authorizedCity);
  const cohort = DecisionProductWorldCohortSchema.parse(withContentHash({
    contractVersion: PRODUCT_DECISION_VERSIONS.cohort, cohortId: `product-world-${candidateSetHash.slice(0, 24)}`, source: "CANONICAL_WORLD_KNOWLEDGE_READER", generatedAt: input.authority.serverTime,
    authorizedCity: input.authority.authorizedCity, worldRegistryVersion: REGISTRY_VERSION, worldRegistryHash: REGISTRY_HASH,
    sourcePolicyVersion: ACCEPTED_SOURCE_POLICY.policyVersion, sourcePolicyHash: ACCEPTED_SOURCE_POLICY.policyHash,
    ...(eventViews.length ? { eventBindings: eventViews.map(w => ({occurrenceId: w.eventOccurrence!.occurrenceId, snapshotHash:w.snapshotHash})) } : {}),
    spotBindings: worlds.filter(w => !w.eventOccurrence).map(w => ({ spotId: w.spot.spotId, snapshotHash: w.snapshotHash })).sort((a,b) => a.spotId.localeCompare(b.spotId)), candidateSetHash, limitations: ids.length ? [] : ["NO_CATALOG_CANDIDATES"], commercialSignalsPresent: false, fixtureSourceUsed: false,
  }, "cohortHash"));
  const admitted = new Set(result.ranked.map(c => c.spotId));
  const community = communityMoodEvidence(input.communityMoods, input.authority.serverTime, input.communityMoodVocabulary);
  let candidates = [...result.ranked, ...result.excluded, ...result.unresolved].map(c => {
    const world = byId.get(c.spotId)!;
    const base = applyCommunityMoodFit(assessment(c, world, context, input.request, input.projection, admitted.has(c.spotId), input.meaning), meaning, community);
    if (world.eventOccurrence || input.projection.status !== "ACTIVE") return base;
    const supplemental = communityTasteEvidence(c.spotId, community);
    if (!supplemental.concepts.length) return base;
    const tastes = userTasteMatches(world, context, input.projection, supplemental);
    const { assessmentHash: _hash, ...body } = base;
    return DecisionProductCandidateAssessmentSchema.parse(withContentHash({ ...body, userTasteMatches: tastes, userIntelligenceInvolved: tastes.length > 0 }, "assessmentHash"));
  });
  // Typed controls from older clients remain binding. This compatibility guard
  // reads explicit fields only, never re-parses the source or replaces Luna's
  // plan with the old facet language. Missing legacy evidence fails closed.
  const explicit = input.request.explicit;
  if (explicit.hardConstraints?.length || explicit.primaryIntent || explicit.dateTime || explicit.budget || explicit.group) {
    const uiBudget = explicit.budget;
    const scopedBudgetRetained = uiBudget?.state === "KNOWN" && requiredInEveryAlternative(meaning.logic, meaning, f =>
      f.key === "budget.maximum" && f.value.kind === "MONEY" && ["LTE", "EQ"].includes(f.value.operator)
      && f.value.amount === uiBudget.amount && f.value.currency === uiBudget.currency);
    // Explicit UI duties are binding too; never demote them by field family.
    const guardRequest = { ...input.request, naturalLanguage: " ", explicit: explicit.targetCityRole === "SEARCH_CONTEXT" ? {...explicit, targetCity: input.authority.authorizedCity} : explicit };
    const guards = evaluateProductWorldViews(guardRequest, input.authority, input.projection, worlds, candidateSetHash).evaluation.candidates;
    candidates = candidates.map(c => {
      const guard = guards.find(g => g.candidateId === c.candidateId);
      if (!guard) return c;
      const { assessmentHash: _hash, ...body } = c;
      // This guard may not apply its implicit "today" to a future Luna visit.
      // Time eligibility belongs to Luna unless an older UI explicitly sets it.
      const uiRequestsTime = !!explicit.dateTime || explicit.hardConstraints?.some(code => ["OPEN_NOW", "OPEN_ON_REQUESTED_DAY"].includes(code));
      const applicableGuard = (code: string) => (code !== "ACTUAL_AVAILABILITY" || uiRequestsTime && !byId.get(c.candidateId)?.eventOccurrence)
        && (code !== "BUDGET_MAXIMUM" || !scopedBudgetRetained);
      const failed = [...c.failedHardConstraints, ...guard.failedHardConstraints.filter(applicableGuard)];
      const event = byId.get(c.candidateId)?.eventOccurrence;
      if(event && explicit.hardConstraints?.includes("OPEN_NOW") && Date.parse(event.startAt)>Date.parse(input.authority.serverTime)) failed.push("EVENT_NOT_STARTED");
      const unknown = [...c.unknownHardConstraints, ...guard.unknownHardConstraints.filter(applicableGuard)];
      if (explicit.primaryIntent && ["INCOMPATIBLE", "DISPUTED"].includes(guard.coreIntentCoverage.state)) failed.push("EXPLICIT_INTENT_CONTRADICTED");
      else if (explicit.primaryIntent && guard.coreIntentCoverage.state !== "CONFIRMED") unknown.push("EXPLICIT_INTENT_NOT_PROVEN");
      const supported = new Set(["BUDGET_MAXIMUM", "ACCESSIBILITY_BASIC", "ACCESSIBILITY_STEP_FREE", "OPEN_NOW", "OPEN_ON_REQUESTED_DAY", "TARGET_LOCATION", "INDOOR_REQUIRED"]);
      if (explicit.hardConstraints?.some(code => !supported.has(code) && decodeWorldQueryConstraint(code) === null)) unknown.push("EXPLICIT_REQUIREMENT_NOT_SUPPORTED");
      return DecisionProductCandidateAssessmentSchema.parse(withContentHash({ ...body, failedHardConstraints: codes(failed), unknownHardConstraints: codes(unknown), tier: failed.length || c.tier === "INELIGIBLE" ? "INELIGIBLE" : unknown.length ? "UNCONFIRMED_FALLBACK" : c.tier }, "assessmentHash"));
    });
  }
  const routeFacts = meaning.facts.filter(f => f.modality === "REQUIRED" && f.key === "experience.activity" && f.value.kind === "TEXT" && ["walk","hiking","cycling"].includes(librarianConcept(f.value.text) ?? ""));
  const takeawayFacts = meaning.facts.filter(f => f.modality === "REQUIRED" && f.key === "food.delivery" && f.value.kind === "TEXT" && librarianConcept(f.value.text) === "takeaway");
  const separateTakeawayRoute = !result.ranked.length && routeFacts.some(route => takeawayFacts.some(takeaway =>
    route.subjectIds.length > 0 && takeaway.subjectIds.length > 0 && !route.subjectIds.some(id => takeaway.subjectIds.includes(id))
    && !meaning.bindings.some(b => b.kind === "SAME_PLACE" && b.factIds.some(id=>meaning.facts.some(f=>f.id===id && f.subjectIds.some(s=>route.subjectIds.includes(s)))) && b.factIds.some(id=>meaning.facts.some(f=>f.id===id && f.subjectIds.some(s=>takeaway.subjectIds.includes(s)))))))
    && requiredInEveryAlternative(meaning.logic,meaning,f=>routeFacts.some(r=>r.id===f.id))
    && requiredInEveryAlternative(meaning.logic,meaning,f=>takeawayFacts.some(r=>r.id===f.id));
  const walkInIds = new Set(meaning.facts.filter(f => ["participation.booking", "participation.entry_mode"].includes(f.key)
    && f.value.kind === "TEXT" && experienceBookingMode(f.value.text) === "NOT_REQUIRED").map(f => f.id));
  const walkInEvidenceMissing = requiredInEveryAlternative(meaning.logic, meaning, f => walkInIds.has(f.id))
    && result.unresolved.some(candidate => candidate.decisionProof.experience === "SUPPORTED"
      && !candidate.failedFactIds.length
      && candidate.facts.some(f => walkInIds.has(f.factId) && f.state === "UNKNOWN"));
  const limitations = [...new Set([...cohort.limitations,
    ...(librarianVisitPurpose(meaning.facts) === "COFFEE" ? ["LIBRARIAN_STANDALONE_COFFEE_SELECTION"] : []),
    ...(!meaning.facts.some(fact => fact.modality === "REQUIRED" && librarianSearchCriterion(fact))
      ? ["LIBRARIAN_SEARCH_DIRECTION_MISSING"] : []),
    ...(result.conditionUnknownIds.length ? ["LIBRARIAN_WEATHER_CONDITION_OPEN"] : []),
    ...(separateTakeawayRoute ? ["MULTI_PLACE_SEARCH_UNSUPPORTED"] : []),
    ...(walkInEvidenceMissing ? ["LIBRARIAN_WALK_IN_EVIDENCE_MISSING"] : []),
    ...result.evaluationPlan.requirements.filter(r => requiredRequestIssue(r, r.support))
      .map(r => r.support === "NEEDS_POLICY" ? "REQUEST_NEEDS_CLARIFICATION" : "REQUEST_REQUIREMENT_UNSUPPORTED"),
  ])];
  const evaluation = DecisionProductEvaluationSchema.parse(withContentHash({
    contractVersion: PRODUCT_DECISION_VERSIONS.evaluation, evaluationId: `product-evaluation-${contentHash({ requestId: input.request.requestId, cohortHash: cohort.cohortHash }).slice(0,24)}`,
    createdAt: input.authority.serverTime, requestHash: contentHash(input.request), interpretation: context, worldCohort: cohort,
    userProjectionHash: input.projection.projectionHash, candidates, limitations, evaluatorVersion: input.request.includeEvents === true ? PRODUCT_EVENT_LIBRARIAN_EVALUATOR_VERSION : PRODUCT_LIBRARIAN_EVALUATOR_VERSION,
    evaluationPolicyHash: DECISION_PRODUCT_EVALUATION_POLICY.policyHash, evaluationReleaseHash: DECISION_PRODUCT_EVALUATION_RELEASE.releaseHash, intentPolicyHash: DECISION_PRODUCT_INTENT_POLICY.policyHash,
    sourceKind: "CANONICAL_PRODUCT_PORTS", productSemanticsApproved: true, productRankingAuthorized: true, fixtureSourceUsed: false,
  }, "evaluationHash"));
  const matches = new Map(result.ranked.map(candidate => [candidate.spotId, candidate]));
  const presentations = worlds.map(w => {
    const profile = w.facts.find(f => f.key === "experience.profile" && f.authorizedUseCases?.includes("EXPLANATION"));
    const selectedOffers = matches.get(w.spot.spotId)?.offerIds ?? [];
    const hotelDining = w.spot.classification.primaryCategory === "STAY" && profile && selectedOffers.length === 1
      ? parseExperienceProfile(profile.value).offers.find(offer => selectedOffers[0] === offer.id
        && ["LUNCH","DINNER","FULL_MEAL","BREAKFAST","CAFE","DRINKS"].includes(offer.kind)) : undefined;
    return DecisionProductPresentationSchema.parse(withContentHash({
    contractVersion: PRODUCT_DECISION_VERSIONS.presentation, spotId: w.spot.spotId, ...(w.eventOccurrence ? {event:{kind:"EVENT",eventId:w.eventOccurrence.eventId,occurrenceId:w.eventOccurrence.occurrenceId,venueSpotId:w.eventOccurrence.matchedSpotId,venueName:w.eventOccurrence.venueName,address:w.eventOccurrence.address,startAt:w.eventOccurrence.startAt,endAt:w.eventOccurrence.endAt,ticketUrl:w.eventOccurrence.ticketUrl,imageStoragePath:w.eventOccurrence.imageStoragePath??null}} : {}), name: (hotelDining?.name ?? w.spot.identity.name ?? "Unbenannter Ort").slice(0,160), locality: w.spot.location.locality,
    categoryLabel: w.eventOccurrence ? "Veranstaltung" : hotelDining ? "EAT" : w.spot.classification.primaryCategory, imageUrl: w.eventOccurrence?.imageUrl ?? null, sourceHash: w.snapshotHash,
    }, "presentationHash"));
  });
  return deepFreeze({ evaluation, presentations });
}
