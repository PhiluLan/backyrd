import { BASEL_PROXIMITY_METERS, baselCityCentreEvidence, baselNeighborhoodAt, baselNeighborhoodNames, baselSearchAnchor, straightLineMeters, librarianDiscoveryLocalities, localityKey } from "./product-librarian-geography.js";
import { eventVisitAvailability, eventFactMatch } from "./product-event-candidates.js";
import { librarianTotalParticipantCount } from "./product-librarian-participants.js";
import { compileLibrarianPlan, librarianDecisionProof, combineLibrarianDecisionProof, librarianFacilityIsVisit, librarianFacilityVisitAreaKinds, librarianDiagnosis, type LibrarianDiagnosis } from "./product-librarian-plan.js";
import { bookingEvidence, takeawayEvidence, externalConsumptionEvidence, qualitativePriceEvidence, LIBRARIAN_KNOWLEDGE_POLICY, type DomainEvidence } from "./product-librarian-knowledge.js";
import { librarianAllAgesSuitability, librarianRankingPreference, librarianMandatoryEvidenceSatisfied, librarianFactPropertySourceKeys, librarianFacilityConcept, librarianMealExtentConcept, librarianFactStrategy, librarianCelebrationConcept, librarianVisitPurpose } from "./product-librarian-language.js";
import { assessLibrarianAccessibility, assessLegacyLibrarianFact, assessLibrarianVenueBeverage, assessLibrarianVenueGroup, assessLibrarianPlaceType, requestedLibrarianPlaceType, LIBRARIAN_PLACE_TYPE_LANGUAGE, LIBRARIAN_WORLD_LANGUAGE_VERSION } from "./product-librarian-world-language.js";
import { LibrarianSemanticIndex, parseAcceptedLibrarianMeaningRegistry } from "./product-librarian-semantics.js";
import { librarianGlobalEligibility, librarianCompanionContext, librarianOfferOccasions, librarianAudienceAccess } from "./product-librarian-eligibility.js";
import { ACCEPTED_SOURCE_POLICY, experienceBookingMode, spotTypeSupports, experienceActivitySupports, declaredExperienceConcepts, parseExperienceProfile, hasOfferModule, SPOT_TYPE_CATALOG, OFFER_CATALOG, type ExperienceProfile, type ExperienceProperty, type ExperienceOffer, type ExperiencePrice } from "@backyrd/world-knowledge-core";
import { contentHash, deepFreeze } from "./canonical.js";
import { prepareLibrarianRequest, LUNA_LIBRARIAN_CONTRACT_VERSION, type LibrarianFact, type LibrarianRequest, type LunaExpression } from "./product-luna-librarian.js";
import { parseProductWorldResolverBinding, type ProductWorldView } from "./product-world-resolver-binding.js";
import { LIBRARIAN_MATCHING_VERSION, LIBRARIAN_LANGUAGE, LIBRARIAN_FAMILY_STRATEGIES, OFFER_CONCEPTS, AREA_CONCEPTS, BOOLEAN_CONCEPTS, librarianConcept, sameLibrarianText, librarianTerm } from "./product-librarian-language.js";
import { createLibrarianVisitWindow, librarianVenueAvailability, librarianConditions, librarianOfferAvailability, librarianLocalDate, librarianLocalMinute, MEAL_VISIT_RESERVE_POLICY, MEAL_VISIT_RESERVE_RULES, type MealVisitReserve, type MatchTruth, type VisitWindow } from "./product-librarian-time.js";
import { regularOpeningWeek } from "./opening-state.js";
export { LIBRARIAN_MATCHING_VERSION } from "./product-librarian-language.js";
export type LibrarianFactAssessment = {
    readonly factId: string;
    readonly family: string;
    readonly modality: string;
    readonly state: MatchTruth | "CONTEXT" | "NOT_REQUIRED";
    readonly reason: string;
    readonly evidenceHashes: readonly string[];
    readonly offerIds: readonly string[];
    readonly areaIds: readonly string[];
    readonly diagnosis?: LibrarianDiagnosis;
    readonly domainEvidence?: readonly DomainEvidence[];
    readonly mealVisitReserve?: MealVisitReserve;
    readonly ageRequirement?: {readonly minimumAge:number;readonly scope:"OFFER"|"SPOT";readonly label:string|null};
    readonly propertyRead?: {
        readonly sourceKeys: readonly string[];
        readonly observedKeys: readonly string[];
        readonly knownValueChecks: number;
        readonly unknownValueChecks: number;
        readonly outsideConditionChecks: number;
    };
};
export type LibrarianCandidate = {
    readonly spotId: string;
    readonly name: string | null;
    readonly status: "CONFIRMED" | "PARTIAL" | "INELIGIBLE";
    readonly facts: readonly LibrarianFactAssessment[];
    readonly selectedFactIds: readonly string[];
    readonly inactiveFactIds: readonly string[];
    readonly matchedPreferences: readonly string[];
    readonly unknownFactIds: readonly string[];
    readonly failedFactIds: readonly string[];
    readonly offerIds: readonly string[];
    readonly areaIds: readonly string[];
    readonly limitations: readonly string[];
    readonly candidateHash: string;
    readonly snapshotHash: string;
    readonly alternativeOrder: readonly number[];
    readonly conditionalPlans: readonly {
        readonly conditions: readonly {
            readonly conditionId: string;
            readonly truth: boolean;
        }[];
        readonly status: "CONFIRMED" | "PARTIAL" | "INELIGIBLE";
        readonly facts: readonly LibrarianFactAssessment[];
        readonly offerIds: readonly string[];
        readonly areaIds: readonly string[];
    }[];
    readonly decisionProof: ReturnType<typeof librarianDecisionProof>;
};
export type LibrarianSearchResult = {
    readonly contractVersion: typeof LIBRARIAN_MATCHING_VERSION;
    readonly requestHash: string;
    readonly languageHash: string;
    readonly catalogHash: string;
    readonly evaluatedAt: string;
    readonly evaluationPlan: ReturnType<typeof compileLibrarianPlan>;
    readonly ranked: readonly LibrarianCandidate[];
    readonly excluded: readonly LibrarianCandidate[];
    readonly unresolved: readonly LibrarianCandidate[];
    readonly unresolvedFamilyKeys: readonly string[];
    readonly conditionUnknownIds: readonly string[];
    readonly conditionEvidenceHash: string;
    readonly resultHash: string;
};
/** Server-only, request-local evidence. No browser data is accepted as a weather
 * truth source; callers must bind these observations to their trusted source. */
export type LibrarianConditionEvidence = {
    readonly requestHash: string;
    readonly conditionId: string;
    readonly localDate: string;
    readonly state: "TRUE" | "FALSE" | "UNKNOWN";
    readonly sourceHash: string;
    readonly validUntil: string;
} & ({ readonly spotId: string } | { readonly city: string });
type Witness = {
    readonly evidenceHashes: readonly string[];
    readonly offerIds: readonly string[];
    readonly areaIds: readonly string[];
    readonly assignments: Readonly<Record<string, string>>;
    readonly conditionUnresolved: boolean;
    readonly chargeable: boolean;
};
type Atom = {
    readonly report: LibrarianFactAssessment;
    readonly witnesses: readonly Witness[];
};
type Scenario = {
    readonly ids: readonly string[];
    readonly preferredIds: readonly string[];
    readonly order: readonly number[];
};
type State = {
    readonly assignments: Readonly<Record<string, string>>;
    readonly hashes: readonly string[];
    readonly offerIds: readonly string[];
    readonly areaIds: readonly string[];
    readonly uncertain: boolean;
    readonly chargeOfferIds: readonly string[];
};
const MAX_SCENARIOS = 64, MAX_STATES = 256;
const mergeSorted = (left: readonly string[], right: readonly string[]): readonly string[] =>
    right.every(value => left.includes(value)) ? left : sorted([...left, ...right]);
const sorted = (items: readonly string[]) => [...new Set(items)].sort();
const emptyState = (): State => ({ assignments: {}, hashes: [], offerIds: [], areaIds: [], chargeOfferIds: [], uncertain: false });
function failure(code: string): never { throw new Error(`librarian_matching_${code}`); }
function scenarios(node: LunaExpression, conditions: ReadonlyMap<string, boolean>): readonly Scenario[] {
    if (node.kind === "FACT")
        return [{ ids: [node.factId], preferredIds: [], order: [] }];
    if (node.kind === "IF")
        return conditions.get(node.conditionFactId) ? scenarios(node.then, conditions) : node.else ? scenarios(node.else, conditions) : [{ ids: [], preferredIds: [], order: [] }];
    if (node.kind === "ANY" && node.strength === "PREFERRED")
        return [{ ids: [], preferredIds: [], order: [] }, ...node.children.flatMap(child => scenarios(child, conditions).map(s => ({ ...s, preferredIds: s.ids })))];
    if (node.kind === "ANY" || node.kind === "FALLBACK")
        return (node.kind === "ANY" ? node.children : node.options).flatMap((child, i) => scenarios(child, conditions).map(s => ({ ...s, order: node.kind === "FALLBACK" ? [i, ...s.order] : s.order })));
    let result: readonly Scenario[] = [{ ids: [], preferredIds: [], order: [] }];
    for (const child of node.children) {
        const next = scenarios(child, conditions);
        if (result.length * next.length > MAX_SCENARIOS)
            failure("scenario_limit");
        result = result.flatMap(a => next.map(b => ({ ids: sorted([...a.ids, ...b.ids]), preferredIds: sorted([...a.preferredIds, ...b.preferredIds]).filter(id => !a.ids.filter(id => !a.preferredIds.includes(id)).includes(id) && !b.ids.filter(id => !b.preferredIds.includes(id)).includes(id)), order: [...a.order, ...b.order] })));
    }
    return result;
}
function collectFacts(node: LunaExpression): readonly string[] {
    if (node.kind === "FACT")
        return [node.factId];
    if (node.kind === "IF")
        return sorted([...collectFacts(node.then), ...(node.else ? collectFacts(node.else) : [])]);
    return sorted((node.kind === "FALLBACK" ? node.options : node.children).flatMap(collectFacts));
}
/** Catalogued offer duties may arrive in a domain family. Preserve the
 * emitted family; only establish which typed offer can witness it. Specific
 * drinks (wine, beer, etc.) still need their own property evidence. */
function offerDuty(fact: LibrarianFact): boolean {
    if (["experience.activity", "offer.kind"].includes(fact.key) || librarianCelebrationConcept(fact)) return true;
    if (fact.value.kind !== "TEXT") return false;
    const concept = librarianConcept(fact.value.text);
    return ["food.meal", "food.option"].includes(fact.key) && ["meal", "lunch", "dinner", "breakfast", "brunch", "snacks", "aperitif"].includes(concept ?? "")
        || fact.key === "food.drink" && concept === "drinks"
        || fact.key === "condition.children" && concept === "children_activity"
        || librarianFacilityConcept(fact) === "playground";
}
function fullMealDuty(fact: LibrarianFact): boolean {
    return offerDuty(fact) && fact.value.kind === "TEXT"
        && ["meal", "breakfast", "brunch", "lunch", "dinner"].includes(librarianConcept(fact.value.text) ?? "");
}
function mealVisitReserve(request: LibrarianRequest, selected: readonly LibrarianFact[], offer: ExperienceOffer, visit: VisitWindow, now: string): MealVisitReserve | null {
    if (!visit.requested || !visit.complete || visit.expired || visit.dates.length !== 1 || !visit.timezone
        || selected.some(f => f.modality === "REQUIRED" && f.key === "time.clock_end")) return null;
    const meals = selected.filter(f => f.modality === "REQUIRED" && fullMealDuty(f));
    if (!meals.length || !((OFFER_CONCEPTS[offer.kind] ?? []).includes("meal") || offer.properties.some(p => p.key === "food.meal_extent"
        && p.state === "KNOWN" && typeof p.value === "string" && librarianConcept(p.value) === "meal"))) return null;
    const physical = (ids: readonly string[]) => ids.filter(id => ["ACTIVITY","OFFER"].includes(request.entities.find(e => e.id === id)?.kind ?? ""));
    const mealSubjects = new Set(meals.flatMap(f => physical(f.subjectIds)));
    const activeSubjects = new Set(selected.flatMap(f => physical(f.subjectIds)));
    const scopedToMeal = (fact: LibrarianFact) => fact.subjectIds.length
        ? physical(fact.subjectIds).length === fact.subjectIds.length && mealSubjects.size === 1 && physical(fact.subjectIds).every(id => mealSubjects.has(id))
        : activeSubjects.size <= 1;
    if (selected.some(f => f.modality === "REQUIRED" && f.value.kind === "DURATION"
        && ["ACTIVITY","VISIT","AVAILABLE_TOTAL","UNSPECIFIED"].includes(f.value.measurementScope) && scopedToMeal(f))) return null;
    const alternatives = (node: LunaExpression): boolean => node.kind === "FACT" ? false : node.kind !== "ALL" || node.children.some(alternatives);
    const globalSubjects = new Set(request.facts.flatMap(f => physical(f.subjectIds)));
    const cues = selected.filter(f => f.key === "time.duration_quality" && ["CONTEXT","PREFERRED"].includes(f.modality) && f.value.kind === "TEXT"
        && scopedToMeal(f) && (f.subjectIds.length || globalSubjects.size <= 1 && !alternatives(request.logic)));
    const values = cues.flatMap(f => f.value.kind === "TEXT" ? [librarianTerm(f.value.text)] : []);
    const quick = values.some(v => ["short","quick","kurz","schnell"].includes(v))
        && !values.some(v => ["planned","relaxed","long","entspannt","lang","ausgedehnt"].includes(v));
    const dinner = meals.some(f => f.value.kind === "TEXT" && librarianConcept(f.value.text) === "dinner")
        || offer.kind === "DINNER" || selected.some(f => f.modality === "REQUIRED" && f.value.kind === "DAY_PHASE" && f.value.phase === "EVENING")
        || visit.start >= 17 * 60 && !meals.some(f => f.value.kind === "TEXT" && ["breakfast","brunch","lunch"].includes(librarianConcept(f.value.text) ?? ""));
    if (!quick && !dinner) return null;
    const mode = quick ? "QUICK" : "PLANNED";
    const leadMinutes = !quick && !visit.exact && visit.dates[0] === librarianLocalDate(now, visit.timezone) ? MEAL_VISIT_RESERVE_RULES.leadMinutes : 0;
    const durations = offer.properties.filter(p => p.key === "time.duration" && p.state === "KNOWN" && typeof p.value === "number"
        && p.value > 0 && librarianConditions(p.conditions,visit) === "MET");
    const offerDurationMinutes = durations.length ? Math.max(...durations.map(p => Number(p.value))) : undefined;
    const minimumStayMinutes = quick ? MEAL_VISIT_RESERVE_RULES.quickMinutes : Math.max(MEAL_VISIT_RESERVE_RULES.plannedMinutes,offerDurationMinutes ?? 0);
    const arrivalNotBeforeMinute = leadMinutes ? Math.max(visit.start, librarianLocalMinute(now, visit.timezone) + leadMinutes) : visit.start;
    const body = {policy:MEAL_VISIT_RESERVE_POLICY,mode,minimumStayMinutes,leadMinutes,arrivalNotBeforeMinute,...(offerDurationMinutes !== undefined ? {offerDurationMinutes} : {})} as const;
    return {...body,sourceHash:contentHash({ ...body,dates:visit.dates,sourceFactIds:[...meals,...cues].map(f=>f.id).sort(),durationEvidence:durations })};
}
const openDiscoveryOffers: readonly string[] = OFFER_CATALOG.filter(offer =>
    ["CULTURE_ARTS", "OUTDOOR_NATURE", "ATTRACTIONS_LANDMARKS", "SPORT_MOVEMENT", "ACTIVITIES_PLAY"].includes(offer.group))
    .map(offer => offer.kind);
const contextual = (fact: LibrarianFact) => fact.modality === "CONTEXT";
const neutral = (fact: LibrarianFact) => contextual(fact) || fact.modality === "NOT_REQUIRED";
function assignments(request: LibrarianRequest, fact: LibrarianFact, offerId: string | null, areaId: string | null): Readonly<Record<string, string>> {
    const result: Record<string, string> = {};
    const concept = fact.value.kind === "TEXT" ? librarianConcept(fact.value.text) : null;
    if (fact.key === "offer.facility" && concept !== "playground")
        return result;
    if (offerId && (fact.key.startsWith("food.") && fact.key !== "food.drink" || fact.key === "experience.activity" && ["meal", "lunch", "dinner", "breakfast", "brunch", "snacks", "aperitif"].includes(concept ?? ""))) {
        const activitySubjects = fact.subjectIds.filter(id => request.entities.some(e => e.id === id && ["ACTIVITY","OFFER"].includes(e.kind)));
        const mealActivities = request.facts.filter(f => f.id !== fact.id && !["EXCLUDED","CONTEXT","NOT_REQUIRED"].includes(f.modality)
            && ["experience.activity","food.meal","offer.kind"].includes(f.key) && f.value.kind === "TEXT"
            && ["meal","lunch","dinner","breakfast","brunch","snacks","aperitif"].includes(librarianConcept(f.value.text) ?? ""))
            .flatMap(f => f.subjectIds.filter(id => request.entities.some(e => e.id === id && ["ACTIVITY","OFFER"].includes(e.kind))));
        // A co-diner's diet belongs to the sole requested meal, even when Luna
        // attaches it only to the person. Separate explicit activities stay separate.
        const inherited = fact.key === "food.diet" && !activitySubjects.length && sorted(mealActivities).length === 1 ? sorted(mealActivities) : [];
        for (const id of [...fact.subjectIds,...inherited])
            result[`meal:${id}`] = offerId;
        if (!fact.subjectIds.length)
            result["meal:*"] = offerId;
    }
    const spatial = fact.subjectIds.flatMap(id => { const e = request.entities.find(e => e.id === id); return e && ["ACTIVITY", "AREA", "OFFER"].includes(e.kind) ? [e] : []; });
    if (offerId)
        for (const id of fact.subjectIds)
            result[`owner:${id}:offer:${offerId}`] = offerId;
    for (const e of spatial) {
        if (e.kind === "OFFER" && offerId)
            result[`offer:${e.id}`] = offerId;
        if (areaId)
            result[`area:${e.id}`] = areaId;
    }
    if (!spatial.length && areaId)
        result["area:*"] = areaId;
    return result;
}
function join(a: State, b: Witness): State | null {
    if (Object.entries(b.assignments).some(([key, value]) => a.assignments[key] !== undefined && a.assignments[key] !== value))
        return null;
    const combined = { ...a.assignments, ...b.assignments };
    if (combined["area:*"] !== undefined && Object.entries(combined).some(([key, value]) => key.startsWith("area:") && value !== combined["area:*"]))
        return null;
    if (combined["meal:*"] !== undefined && Object.entries(combined).some(([key, value]) => key.startsWith("meal:") && value !== combined["meal:*"]))
        return null;
    return { chargeOfferIds: mergeSorted(a.chargeOfferIds, b.chargeable ? b.offerIds : []), assignments: combined, hashes: mergeSorted(a.hashes, b.evidenceHashes), offerIds: mergeSorted(a.offerIds, b.offerIds), areaIds: mergeSorted(a.areaIds, b.areaIds), uncertain: a.uncertain || b.conditionUnresolved };
}
const compare = (a: number, b: number, operator: string) => operator === "EQ" ? a === b : operator === "NEQ" ? a !== b : operator === "LTE" ? a <= b : operator === "LT" ? a < b : operator === "GTE" ? a >= b : operator === "GT" ? a > b : null;
export const exhibitionThemeLabels = [
    ["comics", "comic", "narrative kunst", "gezeichnete geschichten", "bildergeschichten"],
    ["erdgeschichte", "naturgeschichte", "geologie"],
    ["musikinstrumente", "musikinstrument", "alte musikinstrumente", "historische musikinstrumente"],
    ["spielzeug", "teddybären", "puppen", "kaufmannsläden", "altes spielzeug", "historisches spielzeug"],
    ["ägypten", "altägypten", "altes ägypten", "ägyptische kunst"],
    ["papierherstellung", "historische papierherstellung", "papier machen", "papier schöpfen", "papierschöpfen"],
    ["gegenwartskunst", "zeitgenössische kunst", "zeitgenössischer kunst"],
    ["pharmazie", "heilmittel", "arzneimittel", "historische heilmittel", "alte heilmittel"],
    ["kinetische kunst", "bewegliche kunst", "bewegliche figuren", "bewegliche figuren und objekte kinetische kunst",
        "figuren und bewegliche dinge"],
    ["feuerwehrgeschichte", "feuerwehr", "geschichte der feuerwehr", "geschichte der brandbekämpfung"],
] as const;

export function documentedExhibitionTheme(title: string, theme: string): boolean {
    const normalize = (value: string) => value.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"").replace(/[^a-z0-9]+/gu," ").trim();
    const caption = normalize(title);
    if (/\b(?:kein|keine|keinen|keiner|nicht|ohne|abgesagt|ehemalig(?:e|en|er|es)?)\b/u.test(caption)) return false;
    const target = normalize(theme);
    // A scoped exhibition explicitly about art supports the broad art topic.
    // It does not make another museum or a venue name an art exhibition.
    if (["kunst", "art"].includes(target))
        return /\bkunst\b|\b(?:kunstsammlung(?:en)?|gegenwartskunst)\b/u.test(caption)
            && !/\bkunst des heilens\b/u.test(caption);
    // A documented civilisation is evidence for the broad historical topic.
    // The inverse would incorrectly make every ancient-cultures exhibit Egyptian.
    if (["alte kulturen", "antike kulturen", "antike zivilisationen"].includes(target)) {
        return /\b(?:antike|altagypten|romer|mesopotamien)\b|\b(?:agyptische|griechische|romische)\s+(?:antiken|altertumer|skulpturen|vasen|artefakte)\b/u.test(caption);
    }
    const aliases = exhibitionThemeLabels.find(group => group.some(label => normalize(label) === target));
    return aliases ? aliases.some(label => ` ${caption} `.includes(` ${normalize(label)} `)) : caption === target;
}

function propertyTruth(property: ExperienceProperty, fact: LibrarianFact): MatchTruth {
    if (property.state !== "KNOWN")
        return "UNKNOWN";
    if (fact.value.kind === "TEXT") {
        const desired = librarianConcept(fact.value.text);
        if(fact.key==='participation.permission'&&fact.value.text==='public_access'&&property.key==='participation.audience'){
            const access=librarianAudienceAccess(property.value);
            const exclusive=typeof property.value==='string'&&/^(?:nur für |ausschliesslich gäste)/iu.test(property.value.trim());
            return access==='PUBLIC'?'MET':access==='RESTRICTED'&&exclusive?'FAILED':'UNKNOWN';
        }
        // Minimum stay is an offer restriction, never a fabricated availability
        // or price. A different unstructured requirement stays unknown.
        if (property.key === "stay.minimum_nights" && fact.key === "participation.requirement")
            return desired === "one_night" && typeof property.value === "number"
                ? property.value <= 1 ? "MET" : "FAILED" : "UNKNOWN";
        if (fact.key === "offer.weather_suitability" && desired === "rain_suitable") {
            if (property.key === "condition.weather_protection" && typeof property.value === "boolean") return property.value ? "MET" : "FAILED";
            if (property.key === "location.setting") return typeof property.value === "string" && librarianConcept(property.value) === "indoor" ? "MET" : "UNKNOWN";
        }
        // A documented consumable coffee proves coffee drinking in that same
        // offer. This does not turn a beverage into a venue, workshop or meal.
        if (fact.key === "experience.activity" && property.key === "food.drink")
            return desired === "coffee" && typeof property.value === "string" && librarianConcept(property.value) === "coffee" ? "MET" : "UNKNOWN";
        if (fact.key === "location.view" && typeof property.value === "string") {
            const caption = librarianTerm(property.value);
            if (/^(?:rhein|rheinblick|rheinaussicht)$/iu.test(fact.value.text.trim())
                && !/\b(?:kein\w*|nicht|ohne|verstellt|verdeckt)\b/iu.test(caption)
                && /\b(?:rheinblick|rheinaussicht|(?:blick|aussicht) (?:auf|über) den rhein)\b/iu.test(caption)) return "MET";
        }
        if (typeof property.value === "boolean") {
            const concept = BOOLEAN_CONCEPTS[property.key];
            return concept && desired === concept ? (property.value ? "MET" : "FAILED") : "UNKNOWN";
        }
        if (typeof property.value !== "string")
            return "UNKNOWN";
        if (fact.key === "experience.theme" && property.key === "experience.theme"
            && documentedExhibitionTheme(property.value, fact.value.text)) return "MET";
        if (fact.key === "condition.children" && desired === "children_activity" && property.key === "condition.children")
            return "UNKNOWN"; // Generic Kinderangebote can mean a child's menu or price.
        if (sameLibrarianText(property.value, fact.value.text)) return "MET";
        if (fact.key === "food.drink" && property.key === "experience.activity")
            return desired === "coffee" && librarianConcept(property.value) === "coffee" ? "MET" : "UNKNOWN";
        if (["food.drink", "food.dish", "food.cuisine", "food.diet"].includes(fact.key) && property.key === fact.key
            && desired && declaredExperienceConcepts(property.value, "ITEM_LIST").includes(desired)) return "MET";
        if (["offer.feature", "atmosphere.music", "condition.children"].includes(fact.key)
            && ["experience.activity", "atmosphere.music"].includes(property.key)) {
            const actual = librarianConcept(property.value);
            if (actual && desired && experienceActivitySupports(actual, desired)) return "MET";
        }
        if ((fact.key === "experience.activity" || librarianCelebrationConcept(fact)) && property.key === "experience.activity") {
            const actual = librarianConcept(property.value);
            if (actual && desired && experienceActivitySupports(actual, desired)) return "MET";
            if (desired && declaredExperienceConcepts(property.value, "ITEM_LIST").includes(desired)) return "MET";
        }
        const actual = librarianConcept(property.value);
        if (property.key === "sport.level" && ["participation.expertise"].includes(fact.key)
            && actual === "all_levels" && ["beginner", "advanced"].includes(desired ?? "")) return "MET";
        const opposites: Readonly<Record<string, readonly (readonly string[])[]>> = {
            "participation.group_access": [["individual_registration", "group_registration_only"]],
            "participation.subscription": [["no_membership_required", "membership_required"]],
            "participation.permission": [["dogs_allowed", "dogs_not_allowed"], ["own_food", "own_food_not_allowed"]],
            "offer.temperature": [["warm_water", "cool_water"]],
        };
        if (property.key === fact.key && actual && desired
            && opposites[fact.key]?.some(pair => pair.includes(actual) && pair.includes(desired) && actual !== desired)) return "FAILED";
        if (fact.key === "atmosphere.music" && desired === "background_music" && actual === "no_music") return "FAILED";
        if (property.key === "food.meal_extent" && librarianMealExtentConcept(fact) !== null
            && desired && declaredExperienceConcepts(property.value, "ITEM_LIST").includes(desired)) return "MET";
        if (["offer.area", "location.setting"].includes(fact.key) && property.key === "location.setting") {
            if (desired === "outdoor" && actual === "terrace") return "MET";
        }
        if (fact.key === "atmosphere.music" && desired === "music")
            return actual === "no_music" ? "FAILED" : ["music", "live_music", "background_music", "music_event"].includes(actual ?? "") ? "MET" : "UNKNOWN";
        if (fact.key === "atmosphere.music" && desired === "no_music")
            return actual === "no_music" ? "MET" : ["music", "live_music", "background_music"].includes(actual ?? "") ? "FAILED" : "UNKNOWN";
        if (fact.key === "atmosphere.noise" && ["quiet", "loud"].includes(desired ?? "") && ["quiet", "loud"].includes(actual ?? ""))
            return "FAILED";
        return "UNKNOWN"; // Open positive lists are not complete absence evidence.
    }
    if (typeof property.value !== "number" || !("amount" in fact.value) || !("operator" in fact.value))
        return "UNKNOWN";
    if (fact.key === "time.duration" && fact.value.kind === "DURATION") {
        if (fact.value.measurementScope === "AVAILABLE_TOTAL") return "UNKNOWN";
        if (fact.value.operator === "APPROX" && fact.value.measurementScope === "ACTIVITY") {
            // Compare typical activity durations within a small, defined window.
            // This does not establish transit time or a guaranteed finishing time.
            const toleranceMinutes = Math.max(5, fact.value.amount * 0.2);
            return Math.abs(property.value - fact.value.amount) <= toleranceMinutes ? "MET" : "FAILED";
        }
    }
    const result = compare(property.value, fact.value.amount, fact.value.operator);
    return result === null ? "UNKNOWN" : result ? "MET" : "FAILED";
}
function profileFor(world: ProductWorldView, visit: VisitWindow, now: string, profiles: Map<string, ExperienceProfile>): {
    profile: ExperienceProfile;
    hash: string;
} | null {
    const row = world.facts.find(r => r.key === "experience.profile" && r.freshness === "CURRENT" && r.trust === "VERIFIED" && r.resolution === "KNOWN_VALUE" && r.authorizedUseCases?.includes("DISCOVERY") && r.authorizedUseCases.includes("HARD_CONSTRAINTS"));
    if (!row || row.validFrom === undefined || row.validUntil === undefined)
        return null;
    if (!visit.dates.length && (row.validFrom !== null && Date.parse(now) < Date.parse(row.validFrom) || row.validUntil !== null && Date.parse(now) >= Date.parse(row.validUntil)))
        return null;
    if (visit.dates.some(day => row.validFrom !== null && day < librarianLocalDate(row.validFrom!, visit.timezone ?? "Europe/Zurich") || row.validUntil !== null && day >= librarianLocalDate(row.validUntil!, visit.timezone ?? "Europe/Zurich")))
        return null;
    let profile = profiles.get(row.entryHash);
    if (!profile) {
        profile = parseExperienceProfile(row.value);
        profiles.set(row.entryHash, profile);
    }
    return { profile, hash: row.entryHash };
}
/** A broad legacy BATHING tag does not turn a steam/sauna treatment into
 * immersion bathing. Interpret declared offer/linked-area captions only; a
 * different pool elsewhere at the venue cannot rescue this witness. */
function steamBathScope(offer: ExperienceOffer, areaId: string | null, profile: ExperienceProfile, visit: VisitWindow): boolean {
    const area = profile.areas.find(a => a.id === areaId);
    if (area?.kind === "POOL_AREA") return false;
    if (area?.kind === "SAUNA_AREA" || area?.kind === "TREATMENT_ROOM") return true;
    const declaredSteam = (text: string) => [...text.matchAll(/\b(?:hamam|hammam|dampfbad|dampfbäder|steam bath|bain de vapeur)\b/giu)]
        .some(match => !/\b(?:ohne|kein(?:e|en|er|es)?|nicht|without|no|sans)\s*$/iu.test(text.slice(0,match.index)));
    return declaredSteam(offer.name) || area !== undefined && declaredSteam(area.name)
        || offer.properties.some(p => p.key === "experience.activity" && p.state === "KNOWN" && typeof p.value === "string"
            && librarianConditions(p.conditions,visit) === "MET" && declaredSteam(p.value));
}
function atom(request: LibrarianRequest, fact: LibrarianFact, world: ProductWorldView, profile: ExperienceProfile | null, profileHash: string | null, visit: VisitWindow, preferenceOnly = false, semantics: LibrarianSemanticIndex | null = null, offerAvailability = librarianOfferAvailability): Atom {
    let propertyRead: LibrarianFactAssessment["propertyRead"];
    const report = (state: LibrarianFactAssessment["state"], reason: string, witnesses: readonly Witness[] = []): Atom => ({ report: { factId: fact.id, family: fact.key, modality: preferenceOnly ? "PREFERRED" : fact.modality, state, reason, evidenceHashes: sorted(witnesses.flatMap(w => w.evidenceHashes)), offerIds: sorted(witnesses.flatMap(w => w.offerIds)), areaIds: sorted(witnesses.flatMap(w => w.areaIds)), ...(propertyRead ? {propertyRead} : {}) }, witnesses });
    if (fact.modality === "NOT_REQUIRED")
        return report("NOT_REQUIRED", "NO_MATCHING_DUTY");
    if (contextual(fact))
        return report("CONTEXT", "RETAINED_AS_REQUEST_CONTEXT");
    if (librarianFactStrategy(fact) === "UNSUPPORTED" && !semantics?.sourceKeys(fact).length)
        return report("UNKNOWN", "REQUEST_EVALUATOR_NOT_IMPLEMENTED");
    if (fact.key === "people.count" && fact.value.kind === "COUNT")
        return report("UNKNOWN", "DEFERRED_TO_SCOPED_GROUP_CAPACITY");
    if (LIBRARIAN_FAMILY_STRATEGIES[fact.key] === "CONTEXT")
        return report("UNKNOWN", "REQUEST_PARAMETER_NOT_VERIFIABLE_AS_REQUIREMENT");
    if (world.eventOccurrence && eventFactMatch(world.eventOccurrence,fact))
        return report(fact.modality === "EXCLUDED" ? "FAILED" : "MET", "EXPLICIT_EVENT_FEATURE", [{evidenceHashes:[world.snapshotHash],offerIds:profile?.offers.map(o=>o.id)??[],areaIds:[],assignments:assignments(request,fact,profile?.offers[0]?.id??null,null),conditionUnresolved:false,chargeable:true}]);
    if (fact.key === "location.area" || fact.key === "location.proximity" || fact.key === "location.distance") {
        const witnessed = (matches: boolean, reason: string, evidenceHashes: readonly string[]) =>
            report(matches !== (fact.modality === "EXCLUDED") ? "MET" : "FAILED", reason,
                [{ evidenceHashes, offerIds: [], areaIds: [], assignments: {}, conditionUnresolved: false, chargeable: false }]);
        const latitude = world.facts.find(row => row.key === "location.latitude");
        const longitude = world.facts.find(row => row.key === "location.longitude");
        if (fact.key === "location.area") {
            const areaName = fact.value.kind === "TEXT" ? fact.value.text : "";
            const centre = baselCityCentreEvidence(areaName);
            const target = centre?.names ?? baselNeighborhoodNames(areaName);
            const tag = world.facts.find(row => row.key === "location.neighborhood");
            if (localityKey(world.spot.location.locality ?? "") !== "basel" || !target)
                return report("UNKNOWN", "NEIGHBORHOOD_EVIDENCE_MISSING");
            const matchArea = (matches: boolean, reason: string, hashes: readonly string[]) => {
                if (centre && !matches) return report("UNKNOWN", "BASEL_CITY_CENTRE_BOUNDARY_UNRESOLVED");
                return witnessed(matches, reason, centre ? [...hashes, centre.evidenceHash] : hashes);
            };
            if (typeof latitude?.value === "number" && typeof longitude?.value === "number") {
                const area = baselNeighborhoodAt(target, latitude.value, longitude.value);
                if (area) return matchArea(area.matches, "VERIFIED_NEIGHBORHOOD_GEOMETRY", [latitude.entryHash, longitude.entryHash, ...area.evidenceHashes]);
            }
            if (typeof tag?.value !== "string" || !baselNeighborhoodNames(tag.value))
                return report("UNKNOWN", "NEIGHBORHOOD_EVIDENCE_MISSING");
            const tagName = localityKey(tag.value).replace(/[^a-z0-9]+/g, " ").trim();
            return matchArea(target.includes(tagName), "VERIFIED_NEIGHBORHOOD", [tag.entryHash]);
        }
        const originName = fact.value.kind === "TEXT" && fact.key === "location.proximity" ? fact.value.text
            : fact.value.kind === "LENGTH" && fact.key === "location.distance"
                ? request.entities.find(entity => entity.id === fact.value.referenceEntityId && entity.kind === "PLACE")?.label : undefined;
        const origin = originName && baselSearchAnchor(originName);
        if (!origin) return report("UNKNOWN", "LOCATION_REFERENCE_UNRESOLVED");
        if (typeof latitude?.value !== "number" || typeof longitude?.value !== "number")
            return report("UNKNOWN", "LOCATION_COORDINATES_MISSING");
        const metres = straightLineMeters(origin, {latitude: latitude.value, longitude: longitude.value});
        const limit = fact.value.kind === "LENGTH" ? fact.value.amount : BASEL_PROXIMITY_METERS;
        const operator = fact.value.kind === "LENGTH" ? fact.value.operator : "LTE";
        if (operator !== "LTE" && operator !== "LT" && operator !== "GTE" && operator !== "GT")
            return report("UNKNOWN", "LOCATION_DISTANCE_OPERATOR_UNSUPPORTED");
        const matches = operator === "LTE" ? metres <= limit : operator === "LT" ? metres < limit
            : operator === "GTE" ? metres >= limit : metres > limit;
        return witnessed(matches, "VERIFIED_STRAIGHT_LINE_DISTANCE", [latitude.entryHash, longitude.entryHash, contentHash({origin, limit, operator})]);
    }
    if (fact.key === "location.destination" || fact.key === "location.country") {
        if (fact.value.kind !== "TEXT") return report("UNKNOWN", "LOCATION_EVIDENCE_MISSING");
        const anchor = fact.key === "location.destination" ? baselSearchAnchor(fact.value.text) : null;
        const key = anchor ? "identity.name" : fact.key === "location.destination" ? "location.locality" : "location.country_code";
        const row = world.facts.find(entry => entry.key === key);
        if (!row || typeof row.value !== "string") return report("UNKNOWN", "LOCATION_EVIDENCE_MISSING");
        const locationTerm = (text: string) => librarianTerm(text).normalize("NFKD").replace(/\p{M}/gu, "");
        const equal = anchor
            ? localityKey(world.spot.location.locality ?? "") === "basel" && baselSearchAnchor(row.value)?.id === anchor.id
            : locationTerm(row.value) === locationTerm(fact.value.text);
        return report(equal !== (fact.modality === "EXCLUDED") ? "MET" : "FAILED",
            anchor ? "VERIFIED_PLACE_IDENTITY" : "VERIFIED_LOCATION",
            [{ evidenceHashes: [row.entryHash], offerIds: [], areaIds: [], assignments: {}, conditionUnresolved: false, chargeable: false }]);
    }
    const accessibility = assessLibrarianAccessibility(fact, world);
    if (accessibility) return report(accessibility.state, accessibility.reason, accessibility.hashes.length ? [{ evidenceHashes: accessibility.hashes, offerIds: [], areaIds: [], assignments: {}, conditionUnresolved: accessibility.state === "UNKNOWN", chargeable: false }] : []);
    const consumption = externalConsumptionEvidence(fact, world, profile, visit);
    if (consumption) {
        const positive = consumption.filter(row => row.state === (fact.modality === "EXCLUDED" ? "FAILED" : "MET"));
        const unknown = consumption.some(row => row.state === "UNKNOWN");
        const state: MatchTruth = positive.length ? "MET" : unknown || !consumption.length ? "UNKNOWN" : "FAILED";
        const decisive = positive.length ? positive : consumption;
        const witnesses: Witness[] = positive.map(row => ({ evidenceHashes: sorted([...row.sourceHashes, contentHash(row)]), offerIds: row.offerId ? [row.offerId] : [], areaIds: row.areaId ? [row.areaId] : [], assignments: assignments(request, fact, row.offerId, row.areaId), conditionUnresolved: false, chargeable: false }));
        const assessed = report(state, decisive[0]?.reason ?? "EXTERNAL_CONSUMPTION_RULE_NOT_RECORDED", witnesses);
        return { ...assessed, report: {
            ...assessed.report,
            evidenceHashes: sorted(decisive.flatMap(row => [...row.sourceHashes, contentHash(row)])), domainEvidence: decisive,
        } };
    }
    if (LIBRARIAN_FAMILY_STRATEGIES[fact.key] === "TEMPORAL" || LIBRARIAN_FAMILY_STRATEGIES[fact.key] === "PRICE")
        return report("UNKNOWN", "DEFERRED_TO_JOINT_VISIT_EVALUATION");
    if (fact.key === "food.delivery" || fact.key === "budget.qualitative" || ["participation.booking", "participation.entry_mode"].includes(fact.key) && fact.value.kind === "TEXT" && ["NOT_REQUIRED", "REQUIRED"].includes(experienceBookingMode(fact.value.text) ?? ""))
        return report("UNKNOWN", "DEFERRED_TO_SCOPED_DOMAIN_EVALUATION");
    // Overlapping words such as Café can denote an actual embedded offer.
    // Its real scoped witness takes precedence over whole-venue classification.
    const concept = fact.value.kind === "TEXT" ? librarianConcept(fact.value.text) : null;
    if (profile && !world.eventOccurrence && ownActivityExclusion(request, fact))
        return report("UNKNOWN", "DEFERRED_TO_SELECTED_ACTIVITY_EXCLUSION");
    if (profile && !world.eventOccurrence && selectedDishExclusionScope(request, fact))
        return report("UNKNOWN", "DEFERRED_TO_SELECTED_DISH_EXCLUSION");
    const scopedKind = profile && concept && offerDuty(fact)
        && profile.offers.some(offer => concept === "zoo" && offer.kind === "VISIT" || (OFFER_CONCEPTS[offer.kind] ?? []).includes(concept));
    const group = assessLibrarianVenueGroup(preferenceOnly ? {...fact,modality:"PREFERRED"} : fact,world);
    if (group) return report(group.state,group.reason,group.hashes.length ? [{evidenceHashes:group.hashes,offerIds:[],areaIds:[],assignments:{},conditionUnresolved:group.state === "UNKNOWN",chargeable:false}] : []);
    const placeType = !scopedKind && !librarianFacilityConcept(fact) ? assessLibrarianPlaceType(preferenceOnly ? { ...fact, modality: "PREFERRED" } : fact, world) : null;
    if (placeType) return report(placeType.state, placeType.reason, placeType.hashes.length ? [{ evidenceHashes: placeType.hashes, offerIds: [], areaIds: [], assignments: {}, conditionUnresolved: placeType.state === "UNKNOWN", chargeable: false }] : []);
    if (!profile || !profileHash) {
        const park = world.facts.find(row => row.key === "classification.place_types" && Array.isArray(row.value)
            && row.value.includes("PARK") && row.authorizedUseCases?.includes("DISCOVERY"));
        const playground = world.facts.find(row => row.key === "offering.onsite" && Array.isArray(row.value)
            && row.authorizedUseCases?.includes("DISCOVERY") && row.value.some(entry =>
                entry && typeof entry === "object" && "kind" in entry && entry.kind === "KIDS_PLAY_AREA"
                && "relationship" in entry && entry.relationship === "PART_OF_SPOT" && "area" in entry && typeof entry.area === "string"));
        const asksParkPlayground = librarianFacilityConcept(fact) === "playground";
        if (park && playground && asksParkPlayground && ["REQUIRED", "PREFERRED"].includes(fact.modality)
            && !request.bindings.length &&
            !request.facts.some(other => other !== fact && other.key === "offer.area" && other.value.kind === "TEXT"
                && librarianConcept(other.value.text) === "indoor" && other.modality === "REQUIRED")) {
            return report("MET", "VERIFIED_PARK_PLAYGROUND", [{ evidenceHashes: [park.entryHash, playground.entryHash],
                offerIds: [], areaIds: [], assignments: {}, conditionUnresolved: false, chargeable: false }]);
        }
        const legacy = assessLegacyLibrarianFact(preferenceOnly ? { ...fact, modality: "PREFERRED" } : fact, world, visit);
        return report(legacy.state, legacy.reason, legacy.hashes.length ? [{ evidenceHashes: legacy.hashes, offerIds: [], areaIds: [], assignments: {}, conditionUnresolved: legacy.state === "UNKNOWN", chargeable: false }] : []);
    }
    // A global spatial requirement applies to the requested activities, not
    // an unrelated cafe or facility elsewhere at the same spot.
    const rainSuitability = fact.key === "offer.weather_suitability" && concept === "rain_suitable";
    const physicalArea = fact.key === "offer.area" || rainSuitability || fact.key === "location.setting" && ["indoor", "outdoor", "terrace"].includes(concept ?? "");
    const activityScope = (f: LibrarianFact) => f.subjectIds.filter(id => request.entities.some(e => e.id === id && ["ACTIVITY", "OFFER"].includes(e.kind)));
    const spatialScope = activityScope(fact);
    const globalSpatial = !fact.subjectIds.length || fact.subjectIds.every(id => request.entities.some(e => e.id === id && e.kind === "GROUP"));
    const spatialActivities = physicalArea && (globalSpatial || spatialScope.length > 0)
        ? request.facts.filter(f => offerDuty(f) && ["REQUIRED"].includes(f.modality)
            && collectFacts(request.logic).includes(f.id)
            && (globalSpatial || !activityScope(f).length || activityScope(f).some(id => spatialScope.includes(id))))
            .map(f => atom(request, f, world, profile, profileHash, visit, false, semantics, offerAvailability)) : [];
    const offerBoundCondition = ["participation.group_access", "participation.subscription", "participation.expertise", "participation.requirement", "offer.temperature"].includes(fact.key);
    const conditionActivities = offerBoundCondition ? request.facts.filter(f => f.id !== fact.id
        && f.key === "experience.activity" && f.modality === "REQUIRED" && collectFacts(request.logic).includes(f.id)
        && (!spatialScope.length || !activityScope(f).length || activityScope(f).some(id => spatialScope.includes(id))))
        .map(f => atom(request, f, world, profile, profileHash, visit, false, semantics, offerAvailability)) : [];
    // An age declaration for a cafe must not qualify an animal activity in
    // that same room. Use the actual active activity witnesses, not new text
    // matching, and keep separately requested food as a supporting offer.
    const childSuitability = fact.value.kind === "TEXT" && librarianConcept(fact.value.text) === "children_activity"
        && ["condition.children", "experience.activity", "offer.kind"].includes(fact.key);
    const relatedActivities = childSuitability ? request.facts.filter(f => f.id !== fact.id && f.modality === "REQUIRED"
        && ["experience.activity", "offer.kind"].includes(f.key) && f.value.kind === "TEXT"
        && librarianConcept(f.value.text) !== "children_activity"
        && (!fact.subjectIds.length || !f.subjectIds.length || f.subjectIds.some(id => fact.subjectIds.includes(id)))) : [];
    const primaryActivities = relatedActivities.filter(f => f.value.kind === "TEXT"
        && !["meal", "lunch", "dinner", "breakfast", "brunch", "snacks", "aperitif", "drinks", "coffee"].includes(librarianConcept(f.value.text) ?? ""));
    const suitabilityActivities = (primaryActivities.length ? primaryActivities : relatedActivities)
        .map(f => atom(request, f, world, profile, profileHash, visit, false, semantics, offerAvailability));
    const familyDiscovery = fact.modality !== "EXCLUDED" && concept === "open_discovery"
        && librarianCompanionContext(request, request.facts).hasMinorChild;
    let familySuitabilityMissing = false;
    let partialVisitArea = false;
    let steamBathNotImmersion = false;
    const positives: Witness[] = [], negatives: Witness[] = [], uncertain: Witness[] = [];
    const add = (truth: MatchTruth, offer: ExperienceOffer | null, areaId: string | null, evidence: unknown, conditional = false, sourceHashes: readonly string[] = []) => {
        // A nonmatching/unknown value is not evidence of semantic support.
        if (truth === "UNKNOWN") return;
        // A broad catering category is not proof of a substantial meal.
        // Recorded snack-only scope also overrides a more generous offer kind.
        if (truth === "MET" && offer && fullMealDuty(fact)) {
            const extents = offer.properties.filter(p => p.key === "food.meal_extent" && p.state === "KNOWN"
                && typeof p.value === "string" && librarianConditions(p.conditions, visit) === "MET")
                .flatMap(p => declaredExperienceConcepts(p.value as string, "ITEM_LIST"));
            const explicitMeal = extents.includes("meal") || offer.properties.some(p => p.key === "experience.activity"
                && p.state === "KNOWN" && typeof p.value === "string"
                && librarianConcept(p.value) === "meal" && librarianConditions(p.conditions, visit) === "MET");
            if (extents.includes("snacks") && !extents.includes("meal") || offer.kind === "GASTRONOMY" && !explicitMeal) return;
            // A dedicated takeaway/order/catering offer cannot establish an
            // ordinary meal visit. Explicit collection requests keep that path.
            const collection = request.facts.some(f => f.modality === "REQUIRED" && f.value.kind === "TEXT"
                && librarianConcept(f.value.text) === "takeaway");
            const collectionOnly = [...offer.name.matchAll(/\b(?:zum mitnehmen|zum abholen|zum liefern|take[ -]?away|abholung|lieferservice|auf bestellung|catering)\b/giu)].some(match =>
                !/\b(?:auch|kein|ohne|nicht)\s*$/iu.test(offer.name.slice(0, match.index)))
                && !/\b(?:vor ort|im restaurant|zum hieressen)\b/iu.test(offer.name);
            if (!collection && collectionOnly) return;
        }
        // A generic visit spanning indoor and outdoor areas is not proof that
        // the whole requested experience can stay in the chosen setting.
        // Apply this to every evidence source, including location.setting.
        if (truth === "MET" && physicalArea && offer?.kind === "VISIT"
            && ["indoor", "outdoor"].includes(concept ?? "")) {
            const opposite = concept === "indoor" ? "outdoor" : "indoor";
            const mixed = profile.areas.some(area => offer.areaIds.includes(area.id)
                && ((AREA_CONCEPTS[area.kind] ?? []).includes(opposite)
                    || area.properties.some(p => p.key === "location.setting" && p.state === "KNOWN"
                        && typeof p.value === "string" && librarianConcept(p.value) === opposite
                        && librarianConditions(p.conditions, visit) !== "FAILED")));
            if (mixed) { conditional = true; partialVisitArea = true; }
        }
        // Registration, membership, level, stay and water conditions concern
        // the selected service. Sharing a room is not sharing those rules.
        if (offerBoundCondition && conditionActivities.length
            && (!offer || conditionActivities.some(activity => !activity.witnesses.some(w => w.offerIds.includes(offer.id))))) return;
        if (truth === "MET" && familyDiscovery) {
            const childOffer = offer && (OFFER_CONCEPTS[offer.kind] ?? []).some(actual => experienceActivitySupports(actual, "children_activity"));
            const suitability = offer?.properties.filter(p => librarianAllAgesSuitability(p)
                && librarianConditions(p.conditions, visit) !== "FAILED") ?? [];
            if (!childOffer && !suitability.length) { familySuitabilityMissing = true; return; }
            if (!childOffer && !suitability.some(p => librarianConditions(p.conditions, visit) === "MET")) conditional = true;
            sourceHashes = [...sourceHashes, ...suitability.map(p => contentHash(p)), contentHash({policy:"FAMILY_OPEN_DISCOVERY_REQUIRES_OFFER_SUITABILITY",childOffer})];
        }
        if (truth === "MET" && offer && ["bathing", "swimming"].includes(concept ?? "")
            && steamBathScope(offer, areaId, profile, visit)) {
            steamBathNotImmersion = true;
            return;
        }
        if (truth === "MET" && spatialActivities.length) {
            const supportsArea = (a: Atom) => a.witnesses.some(w => w.offerIds.some(id =>
                profile.offers.some(o => o.id === id && areaId !== null && o.areaIds.includes(areaId)))
                && (!w.areaIds.length || areaId !== null && w.areaIds.includes(areaId)));
            if (!offer || !spatialActivities.some(a => a.witnesses.some(w => w.offerIds.includes(offer.id)))
                || spatialActivities.some(a => a.report.state !== "MET" || !supportsArea(a))) return;
        }
        // A whole-venue amenity does not locate that facility outdoors/indoors.
        if (librarianFacilityConcept(fact) === "playground" && areaId === null
            && request.facts.some(f => f.modality === "REQUIRED" && ["offer.area", "location.setting"].includes(f.key))) conditional = true;
        const availability = offer ? offerAvailability(offer, world, visit) : { state: "MET" as const, hashes: [], reason: "AREA_FACT" };
        const witness: Witness = { evidenceHashes: sorted([profileHash, contentHash(evidence), ...sourceHashes, ...availability.hashes]), offerIds: offer ? [offer.id] : [], areaIds: areaId ? [areaId] : [], assignments: assignments(request, fact, offer?.id ?? null, areaId), conditionUnresolved: conditional, chargeable: offerDuty(fact) || fact.key.startsWith("food.") };
        if (fact.modality === "EXCLUDED" && availability.state !== "MET")
            uncertain.push(witness);
        else if (truth === "MET" && !witness.conditionUnresolved)
            positives.push(witness);
        else if (truth === "FAILED" && !conditional)
            negatives.push(witness);
        else
            uncertain.push(witness);
    };
    const desired = fact.value.kind === "TEXT" ? librarianConcept(fact.value.text) : null;
    if (offerDuty(fact) && desired) {
        const classification = world.facts.find(r => r.key === "classification.place_types" && Array.isArray(r.value));
        const place = classification?.value as readonly string[] | undefined;
        const recordedType = classification?.authorizedUseCases?.includes("DISCOVERY") === true;
        if (recordedType && (desired === "open_discovery" || desired === "walkable_garden")) {
            const isDiscoveryVenue = (place ?? []).some(type => SPOT_TYPE_CATALOG.some(row => row.kind === type
                && ["CULTURE_ARTS", "OUTDOOR_NATURE", "ATTRACTIONS_LANDMARKS"].includes(row.group)));
            const isGarden = place?.includes("BOTANICAL_GARDEN") ?? false;
            for (const offer of profile.offers) {
                // Specific documented activities can also belong to a mixed
                // venue. A generic VISIT still needs the discovery venue type.
                const matches = desired === "open_discovery" ? openDiscoveryOffers.includes(offer.kind)
                    && (offer.kind !== "VISIT" || isDiscoveryVenue)
                    : isGarden && offer.kind === "WALK";
                if (matches)
                    for (const areaId of offer.areaIds.length ? offer.areaIds : [null])
                        add("MET", offer, areaId, { kind: offer.kind, name: offer.name }, false, [classification.entryHash]);
            }
        }
        const categoryProof = desired === "zoo" ? place?.some(type=>spotTypeSupports(type,"ZOO")) : desired === "museum" ? place?.some(type=>spotTypeSupports(type,"MUSEUM")) : desired === "restaurant" ? (LIBRARIAN_PLACE_TYPE_LANGUAGE.children.RESTAURANT ?? []).some(type => place?.includes(type)) : desired === "bar" ? (LIBRARIAN_PLACE_TYPE_LANGUAGE.children.BAR ?? []).some(type => place?.includes(type)) : null;
        for (const offer of profile.offers) {
            // A restaurant with a documented full pizza meal can support a
            // pizzeria visit. A takeaway-only shop or incidental snack cannot.
            if (fact.key === "offer.kind" && desired === "pizzeria"
                && offer.kind === "FULL_MEAL"
                && place?.includes("RESTAURANT")
                && declaredExperienceConcepts(offer.name, "ITEM_LIST").includes("pizza")) {
                for (const areaId of offer.areaIds.length ? offer.areaIds : [null])
                    add("MET", offer, areaId, {kind:offer.kind, declaredPizzaMeal:offer.name, placeType:"RESTAURANT"},
                        false, classification ? [classification.entryHash] : []);
            }
            const offered = sorted([...(OFFER_CONCEPTS[offer.kind] ?? []), ...(offer.kind === "VISIT" && place?.some(type=>spotTypeSupports(type,"ZOO")) ? ["zoo"] : [])]);
            // The catalogue calls ESCAPE_GAME an Escape Room. An explicitly
            // portable puzzle box is a different format even when imported
            // under that broad kind. Do not select it for a room experience.
            const portablePuzzle = (text:string) => [...text.matchAll(/\b(?:rätselkiste|raetselkiste|rätselbox|raetselbox|puzzle ?box|escape ?box)\b/giu)]
                .some(m=>!/\b(?:kein(?:e|en|er|es)?|nicht|ohne|no|without)\s*$/iu.test(text.slice(0,m.index)));
            if (desired === "escape_game" && portablePuzzle(offer.name)) continue;
            const matches = desired === "zoo" ? categoryProof && offer.kind === "VISIT" : offered.some(concept => experienceActivitySupports(concept, desired)) && (categoryProof === null || categoryProof === true);
            if (matches) {
                // Zoo-wide activity support does not place animals in every
                // linked room, terrace or cafe. Preserve the actual offer only.
                const derived = !offered.includes(desired);
                // A child-compatible play/course still takes place in its
                // recorded room. Do not drop that scope when generalizing it
                // to a family activity, or it could borrow an unrelated cafe.
                for (const areaId of derived && !["children_activity", "bathing"].includes(desired) ? [null] : offer.areaIds.length ? offer.areaIds : [null])
                    add("MET", offer, areaId, { kind: offer.kind, name: offer.name, activityRelation: derived ? { offered, requested: desired } : null, classificationHash: classification?.entryHash ?? null });
            }
        }
    }
    if (fact.key === "offer.kind" && fact.value.kind === "TEXT"
        && ["kunstmuseum", "kunst_museum"].includes(librarianTerm(fact.value.text))) {
        const museum = world.facts.find(row => row.key === "classification.place_types" && Array.isArray(row.value)
            && row.value.includes("MUSEUM") && row.authorizedUseCases?.includes("DISCOVERY"));
        if (museum)
            for (const offer of profile.offers.filter(offer => ["PERMANENT_EXHIBITION", "SPECIAL_EXHIBITION", "SELF_GUIDED_VISIT", "VISIT"].includes(offer.kind)
                && /\b(?:kunst(?:sammlung|werke|ausstellung)?|malerei|skulpturen)\b/iu.test(offer.name)))
                for (const areaId of offer.areaIds.length ? offer.areaIds : [null])
                    add("MET", offer, areaId, { kind: offer.kind, artMuseumOffer: offer.name }, false, [museum.entryHash]);
    }
    if (fact.key === "experience.activity" && fact.modality === "EXCLUDED" && fact.value.kind === "TEXT"
        && librarianTerm(fact.value.text) === "sport"
        && request.facts.some(f => f.key === "experience.activity" && f.modality === "REQUIRED"
            && f.value.kind === "TEXT" && librarianConcept(f.value.text) === "open_discovery")) {
        for (const offer of profile.offers.filter(offer => openDiscoveryOffers.includes(offer.kind)
            && offer.kind !== "WALK" && !offer.properties.some(row => row.key === "experience.activity")))
            for (const areaId of offer.areaIds.length ? offer.areaIds : [null])
                add("FAILED", offer, areaId, { excludedSportAbsentInOfferKind: offer.kind });
    }
    // An authored food/drink offer can explicitly list its products in its
    // title. Reuse the bounded item-list grammar (including negation and
    // qualification guards), without upgrading generic pastry into cake.
    if (desired && ["food.drink", "food.dish"].includes(fact.key))
        for (const offer of profile.offers.filter(o => hasOfferModule(o.kind,"food")))
            if (declaredExperienceConcepts(offer.name,"ITEM_LIST").includes(desired))
                for (const areaId of offer.areaIds.length ? offer.areaIds : [null])
                    add("MET",offer,areaId,{declaredProductTitle:offer.name});
    if (fact.key === "food.drink" && desired === "coffee")
        for (const offer of profile.offers.filter(o => o.kind === "CAFE" && /^(?:specialty coffee|kaffeeangebot)$/iu.test(o.name.trim())))
            for (const areaId of offer.areaIds.length ? offer.areaIds : [null])
                add("MET", offer, areaId, {declaredCoffeeOffer: offer.name, kind: offer.kind});
    if (fact.key === "location.waterbody" && fact.value.kind === "TEXT"
        && librarianTerm(fact.value.text) === "rhein") {
        for (const offer of profile.offers.filter(offer => offer.kind === "EXCURSION_RIDE")) {
            const caption = librarianTerm(offer.name);
            if (!/\b(?:kein\w*|nicht|ohne|abgesagt)\b/u.test(caption)
                && /\b(?:den rhein überqueren|rheinüberquerung|(?:fähre|fährfahrt|bootsfahrt) über den rhein)\b/u.test(caption)) {
                for (const areaId of offer.areaIds.length ? offer.areaIds : [null]) {
                    add("MET",offer,areaId,{documentedCrossing:offer.name,waterbody:"Rhein"});
                }
            }
        }
    }
    if (fact.key === "experience.theme" && fact.value.kind === "TEXT") {
        for (const offer of profile.offers.filter(offer => ["PERMANENT_EXHIBITION", "SPECIAL_EXHIBITION", "SELF_GUIDED_VISIT", "VISIT"].includes(offer.kind))) {
            if (documentedExhibitionTheme(offer.name, fact.value.text))
                for (const areaId of offer.areaIds.length ? offer.areaIds : [null]) add("MET", offer, areaId, {declaredExhibitionTitle: offer.name});
        }
    }
    if (fact.key === "participation.format" && desired === "self_guided")
        for (const offer of profile.offers.filter(offer => offer.kind === "SELF_GUIDED_VISIT"))
            for (const areaId of offer.areaIds.length ? offer.areaIds : [null])
                add("MET", offer, areaId, { kind: offer.kind, programme: offer.name });
    if (fact.key === "experience.activity" && desired === "exhibition") {
        for (const offer of profile.offers.filter(offer => ["SELF_GUIDED_VISIT", "VISIT"].includes(offer.kind)
            && /\b(?:museum|ausstellung|dauerausstellung|sonderausstellung|ausstellungen)\b/iu.test(offer.name)
            && !/\b(?:keine?|ohne|nicht)\b/iu.test(offer.name))) {
            for (const areaId of offer.areaIds)
                if (profile.areas.some(area => area.id === areaId && area.kind === "EXHIBITION"))
                    add("MET", offer, areaId, { kind: offer.kind, exhibitionVisit: offer.name });
        }
    }
    if (desired && (["experience.activity", "offer.kind", "offer.feature", "atmosphere.music", "condition.children"].includes(fact.key) || librarianCelebrationConcept(fact))) {
        for (const offer of profile.offers) {
            const declared = declaredExperienceConcepts(offer.name, "OFFER_NAME");
            const genericChildMeal = ["condition.children", "experience.activity", "offer.kind"].includes(fact.key) && desired === "children_activity"
                && (OFFER_CONCEPTS[offer.kind] ?? []).some(activity => ["meal", "drinks", "snacks"].includes(activity));
            if (!genericChildMeal && (!librarianCelebrationConcept(fact) || librarianOfferOccasions(offer).length > 0)
                && declared.some(actual => experienceActivitySupports(actual, desired)))
                for (const areaId of offer.areaIds.length ? offer.areaIds : [null]) add("MET", offer, areaId, {declaredOfferName: offer.name});
            if (["condition.children", "experience.activity", "offer.kind"].includes(fact.key) && desired === "children_activity") {
                // "All ages" is explicit suitability, independent of offer
                // type or family atmosphere. The canonical property belongs to
                // an OFFER: keep its proof on that offer and its linked areas.
                for (const property of offer.properties.filter(librarianAllAgesSuitability)) {
                    if (suitabilityActivities.length && !suitabilityActivities.some(a => a.witnesses.some(w => w.offerIds.includes(offer.id)))) continue;
                    const condition = librarianConditions(property.conditions, visit);
                    if (condition === "FAILED") continue;
                    for (const areaId of offer.areaIds.length ? offer.areaIds : [null])
                        add("MET", offer, areaId, {policy:"DOCUMENTED_ALL_AGES_SUITABILITY", property}, condition === "UNKNOWN");
                }
            }
            if (fact.key === "condition.children" && desired === "children_activity"
                && (OFFER_CONCEPTS[offer.kind] ?? []).some(actual => experienceActivitySupports(actual, desired)))
                for (const areaId of offer.areaIds.length ? offer.areaIds : [null]) add("MET", offer, areaId, {kind: offer.kind});
        }
    }
    if (librarianFacilityConcept(fact) === "playground") {
        for (const area of profile.areas.filter(a => a.kind === "PLAYGROUND")) {
            const offers = profile.offers.filter(o => o.areaIds.includes(area.id));
            for (const offer of offers.length ? offers : [null]) {
                // Legacy game rooms can also carry PLAYGROUND. Their actual
                // darts/billiards offering does not establish a children's playground.
                if (offer && !(OFFER_CONCEPTS[offer.kind] ?? []).some(c => ["movement_play", "children_course"].includes(c))) continue;
                add("MET", offer, area.id, {catalogAreaKind: area.kind, requestedFacility: desired});
            }
        }
    }
    if (rainSuitability || ["offer.area", "location.setting"].includes(fact.key) && desired && ["indoor", "outdoor", "terrace"].includes(desired)) {
        for (const area of profile.areas)
            if ((AREA_CONCEPTS[area.kind] ?? []).includes(rainSuitability ? "indoor" : desired!)
                && !area.properties.some(p => p.key === "location.setting" && (p.state !== "KNOWN"
                    || typeof p.value === "string" && ["indoor", "outdoor", "terrace"].includes(librarianConcept(p.value) ?? "")))) {
                const offers = profile.offers.filter(o => o.areaIds.includes(area.id));
                for (const offer of offers)
                    add("MET", offer, area.id, area);
            }
    }
    // An authored offer or area can identify the setting of this activity.
    // Never borrow the setting from a different area at the venue.
    if (fact.key === "offer.area" && (desired === "indoor" || desired === "outdoor")) {
        for (const offer of profile.offers) {
            for (const area of profile.areas.filter(area => offer.areaIds.includes(area.id))) {
                if (area.properties.some(property => property.key === "location.setting")) continue;
                const caption = librarianTerm(offer.name);
                const areaLabel = librarianTerm(area.name);
                const proof = offer.kind === "SWIMMING" && /\b(?:schwimmen im (?:gartenbad|freibad|sommerbad)|im (?:gartenbad|freibad|sommerbad) schwimmen)\b/u.test(caption)
                    ? "outdoor" : offer.kind === "SWIMMING" && /\b(?:schwimmen im (?:winter)?hallenbad|im (?:winter)?hallenbad schwimmen)\b/u.test(caption)
                    ? "indoor" : desired === "outdoor" && declaredExperienceConcepts(offer.name,"OFFER_NAME").includes("skating")
                        && /^offenes eisfeld(?:\s|$)/u.test(areaLabel) ? "outdoor" : null;
                if (proof) add(proof === desired ? "MET" : "FAILED", offer, area.id, {declaredSetting:proof, offer:offer.name, area:area.name});
            }
        }
    }
    const keys = librarianFactPropertySourceKeys(fact, semantics?.sourceKeys(fact));
    const viewFromOffer = fact.key === "location.view" && fact.value.kind === "TEXT"
        && /^(?:rhein|rheinblick|rheinaussicht)$/iu.test(fact.value.text.trim());
    const observedKeys = new Set<string>();
    let knownValueChecks = 0, unknownValueChecks = 0, outsideConditionChecks = 0;
    let typedWorldLimitation: string | null = null;
    let typedWorldUnknownHashes: readonly string[] = [];
    const inspect = (properties: readonly ExperienceProperty[], offer: ExperienceOffer | null, areaId: string | null, areaScoped = false) => {
        // Organising a celebration needs its own offering, not a theme or room.
        if (librarianCelebrationConcept(fact) && (!offer || areaScoped)) return;
        for (const property of properties.filter(p => keys.includes(p.key) || viewFromOffer && p.key === "experience.activity"
            && offer?.kind === "SELF_GUIDED_VISIT" && areaId !== null)) {
            if (property.key === "stay.minimum_nights" && fact.key === "participation.requirement"
                && (!offer || !hasOfferModule(offer.kind, "stay") || offer.kind === "DAY_USE")) continue;
            // Protection must locate the selected activity. A venue-wide roof
            // or an unrelated cafe cannot establish a rain-safe playground.
            if (rainSuitability && ["condition.weather_protection", "location.setting"].includes(property.key)
                && (!areaId || property.key === "condition.weather_protection" && !areaScoped)) continue;
            observedKeys.add(property.key);
            const condition = librarianConditions(property.conditions, visit);
            if (condition === "FAILED") {
                outsideConditionChecks++;
                continue;
            }
            if (property.state === "KNOWN") knownValueChecks++; else unknownValueChecks++;
            const translated = semantics?.resolve(fact, property);
            // An amenity flag establishes presence, not a dedicated visit.
            // Supporting facilities can still qualify a restaurant/museum;
            // when the facility itself is the visit it needs actual scoped
            // experience evidence (an authored activity or a catalogued area).
            if (typeof property.value === "boolean" && property.value === true && BOOLEAN_CONCEPTS[property.key]
                && librarianFacilityIsVisit(request, fact, request.facts)
                && !(areaScoped && !offer && profile.areas.some(a => a.id === areaId && librarianFacilityVisitAreaKinds(fact).includes(a.kind)))
                && !(offer && ["movement", "children"].some(module => hasOfferModule(offer.kind, module)))) continue;
            const offeredActivity = typeof property.value === "string" ? librarianConcept(property.value) : null;
            const derivedActivity = fact.key === "experience.activity" && property.key === "experience.activity"
                && desired && offeredActivity && desired !== offeredActivity && experienceActivitySupports(offeredActivity, desired);
            add(translated?.state ?? propertyTruth(property, fact), offer, derivedActivity && !areaScoped && desired !== "bathing" ? null : areaId, translated ? { property, meaningLinkHash: translated.evidenceHash } : property, condition === "UNKNOWN");
        }
    };
    inspect(profile.properties, null, null);
    for (const offer of profile.offers)
        for (const areaId of offer.areaIds.length ? offer.areaIds : [null])
            inspect(offer.properties, offer, areaId);
    for (const area of profile.areas) {
        const offers = profile.offers.filter(o => o.areaIds.includes(area.id));
        if (fact.key.startsWith("atmosphere."))
            inspect(area.properties, null, area.id, true);
        else if (offers.length)
            for (const offer of offers)
                inspect(area.properties, offer, area.id, true);
        else
            inspect(area.properties, null, area.id, true);
    }
    // Typed World knowledge and authored experience properties share the same
    // Common pet rules already have one canonical editor. Only an unrestricted,
    // consistent rule can establish venue-wide access; assistance-animal rules
    // and free notes never establish admission for an ordinary dog.
    if (fact.key === "participation.permission" && ["dogs_allowed", "dogs_not_allowed"].includes(desired ?? "")
        && !observedKeys.has("participation.permission")) {
        for (const row of [...world.operationalRules, ...world.facts].filter(r => r.key === "rule.pet_access"
            && r.freshness === "CURRENT" && r.trust === "VERIFIED" && r.resolution === "KNOWN_VALUE"
            && r.authorizedUseCases?.includes("HARD_CONSTRAINTS"))) {
            const rule = row.value;
            if (!rule || typeof rule !== "object" || Array.isArray(rule) || !("indoor" in rule) || !("outdoor" in rule) || !("notes" in rule)) continue;
            observedKeys.add(row.key);
            if (rule.notes !== null || rule.indoor !== rule.outdoor || !["ALLOWED", "NOT_ALLOWED"].includes(String(rule.indoor))) continue;
            const allowed = rule.indoor === "ALLOWED";
            add(allowed === (desired === "dogs_allowed") ? "MET" : "FAILED", null, null, {petRule:row.entryHash}, false, [row.entryHash]);
        }
    }
    // Typed World knowledge and authored experience properties share the same
    // witness path. Explicit scoped knowledge takes precedence, including an
    // explicit unknown. A venue-level food list cannot identify which of several
    // different meals contains a particular dish or diet.
    if (["food.cuisine", "food.dish", "food.diet", "atmosphere.character"].includes(fact.key)) {
        const legacy = assessLegacyLibrarianFact(preferenceOnly ? {...fact, modality: "PREFERRED"} : fact, world, visit);
        if (legacy.reason === "LEGACY_TYPED_DISCOVERY_SUPPORT") typedWorldLimitation = "WORLD_SOURCE_NOT_AUTHORIZED_FOR_REQUIREMENT";
        if (legacy.reason === "LEGACY_SOURCE_USE_NOT_AUTHORIZED") typedWorldLimitation = "WORLD_SOURCE_USE_NOT_AUTHORIZED";
        if (legacy.reason === "LEGACY_CONDITIONS_OR_AREA_UNRESOLVED") typedWorldLimitation = "WORLD_SOURCE_CONDITIONS_OR_AREA_UNRESOLVED";
        if (typedWorldLimitation) typedWorldUnknownHashes=legacy.hashes;
        const owns = (properties: readonly ExperienceProperty[]) => properties.some(p => keys.includes(p.key));
        if (legacy.state === "MET" && !owns(profile.properties)) {
            if (fact.key.startsWith("food.")) {
                const meals = profile.offers.filter(o => (OFFER_CONCEPTS[o.kind] ?? []).some(c => ["meal", "lunch", "dinner", "breakfast", "snacks"].includes(c)));
                if (meals.length === 1 && !owns(meals[0]!.properties))
                    for (const areaId of meals[0]!.areaIds.length ? meals[0]!.areaIds : [null])
                        if (!owns(profile.areas.find(a => a.id === areaId)?.properties ?? []))
                            add("MET", meals[0]!, areaId, {typedWorldInheritance: fact.key}, false, legacy.hashes);
            } else if (!profile.areas.length && !profile.offers.some(o => owns(o.properties))) {
                add("MET", null, null, {typedWorldInheritance: fact.key}, false, legacy.hashes);
            } else for (const area of profile.areas) {
                const linked = profile.offers.filter(o => o.areaIds.includes(area.id));
                if (!owns(area.properties) && !linked.some(o => owns(o.properties)))
                    add("MET", null, area.id, {typedWorldInheritance: fact.key}, false, legacy.hashes);
            }
        }
    }
    // Admin/Owner beverage groups describe the whole venue. Do not demand a
    // duplicate named cafe offer for a standalone drink there. Scoped drink
    // declarations (even unknown/conditional), activities, rooms and restricted
    // audiences retain precedence; this never fabricates an offer or its price.
    if (fact.key === "food.drink" && observedKeys.size === 0) {
        const properties = [...profile.properties, ...profile.offers.flatMap(o => o.properties), ...profile.areas.flatMap(a => a.properties)];
        const independentFoodVenue = world.facts.some(row => row.key === "classification.place_types"
            && row.freshness === "CURRENT" && row.trust === "VERIFIED" && row.resolution === "KNOWN_VALUE"
            && row.authorizedUseCases?.includes("DISCOVERY") && Array.isArray(row.value)
            && row.value.length > 0 && row.value.every(token => SPOT_TYPE_CATALOG.some(type => type.kind === token
                && ["COFFEE_DAYTIME", "EAT", "DRINKS"].includes(type.group))));
        const standalone = !fact.subjectIds.some(id => request.entities.some(e => e.id === id && ["OFFER", "AREA"].includes(e.kind)))
            && !request.facts.some(f => f.modality === "REQUIRED" && (
            f.key.startsWith("food.") && f.key !== "food.drink"
            || ["experience.activity", "condition.children", "offer.facility", "offer.feature", "offer.area", "location.setting", "condition.weather_protection"].includes(f.key)
            || librarianCelebrationConcept(f)
            || f.key === "offer.kind" && (f.value.kind !== "TEXT" || !["coffee", "drinks", "bar"].includes(librarianConcept(f.value.text) ?? ""))))
            && request.bindings.every(b => b.kind === "SAME_PLACE");
        const scopedBeverage = properties.some(p => keys.includes(p.key)
            || p.key === "participation.audience" && (p.state !== "KNOWN" || p.value !== "Öffentlich zugänglich"));
        const beverageSchedule = profile.offers.some(o => ["CAFE", "DRINKS", "APERITIF"].includes(o.kind)
            && (o.schedule.length > 0 || o.validFrom !== null || o.validUntil !== null));
        const presence = independentFoodVenue && standalone && !scopedBeverage && !beverageSchedule
            ? assessLibrarianVenueBeverage(fact, world) : null;
        if (presence) add("MET", null, null, {typedWorldInheritance: fact.key, scope: "SPOT_BEVERAGE"}, false, presence.hashes);
    }
    // Parking and WiFi are venue amenities, not a guarantee for every room.
    // An authored scoped value (including explicit unknown) remains authoritative.
    // General parking presence does not establish a requested indoor/covered area.
    if (["parking","wifi"].includes(librarianFacilityConcept(fact) ?? "") && observedKeys.size === 0
        && !request.facts.some(f=>f.modality === "REQUIRED" && ["offer.area","location.setting","condition.weather_protection"].includes(f.key))) {
        const legacy = assessLegacyLibrarianFact(preferenceOnly ? {...fact,modality:"PREFERRED"} : fact,world,visit);
        if (legacy.state === "MET") add("MET",null,null,{typedWorldInheritance:fact.key,scope:"SPOT_AMENITY"},false,legacy.hashes);
    }
    propertyRead = {sourceKeys: keys, observedKeys: sorted([...observedKeys]), knownValueChecks, unknownValueChecks, outsideConditionChecks};
    const unique = (rows: readonly Witness[]) => [...new Map(rows.map(w => [contentHash(w), w])).values()];
    if (fact.modality === "EXCLUDED") {
        const certainAbsences = negatives.filter(n => !positives.some(p => contentHash(n.assignments) === contentHash(p.assignments)));
        if (certainAbsences.length)
            return report("MET", "EXCLUDED_FEATURE_EXPLICITLY_ABSENT", unique(certainAbsences));
        if (positives.length && !negatives.length && !uncertain.length)
            return report("FAILED", "EXCLUDED_FEATURE_PRESENT", unique(positives));
        return report("UNKNOWN", "EXCLUSION_NOT_PROVEN", unique([...uncertain, ...positives, ...negatives]));
    }
    if (positives.length && negatives.some(n => positives.some(p => contentHash(n.assignments) === contentHash(p.assignments))))
        return report("UNKNOWN", "CONFLICTING_SCOPED_EVIDENCE", unique([...positives, ...negatives]));
    if (positives.length)
        return report("MET", "SCOPED_EVIDENCE_CONFIRMED", unique(positives));
    if (negatives.length && !uncertain.length)
        return report("FAILED", "SCOPED_REQUIREMENT_CONTRADICTED", unique(negatives));
    const unresolvedReason = familySuitabilityMissing ? "FAMILY_ACTIVITY_SUITABILITY_NOT_DOCUMENTED" : steamBathNotImmersion ? "STEAM_BATH_NOT_IMMERSION_EVIDENCE" : !observedKeys.size && typedWorldLimitation ? typedWorldLimitation : !observedKeys.size ? "PROPERTY_FAMILY_NOT_RECORDED"
        : !knownValueChecks && outsideConditionChecks && !unknownValueChecks ? "PROPERTY_OUTSIDE_REQUESTED_CONDITIONS"
        : !knownValueChecks ? "PROPERTY_VALUE_NOT_KNOWN" : "PROPERTY_VALUE_NOT_PROVEN";
    const sourceUnknown: Witness[] = typedWorldUnknownHashes.length && !observedKeys.size
        ? [{evidenceHashes:typedWorldUnknownHashes,offerIds:[],areaIds:[],assignments:{},conditionUnresolved:true,chargeable:false}] : [];
    return report("UNKNOWN", uncertain.length ? partialVisitArea ? "VISIT_AREA_SCOPE_NOT_PROVEN" : "CONDITIONS_OR_AVAILABILITY_UNKNOWN" : unresolvedReason, unique([...uncertain,...sourceUnknown]));
}
function countPeople(facts: readonly LibrarianFact[], request: LibrarianRequest): number | null {
    return librarianTotalParticipantCount(facts,request);
}
/** A party size is a minimum required offer capacity, not an exact capacity
 * and not proof of a bookable slot. Prices and unrelated rooms are no proof. */
function jointCapacity(fact: LibrarianFact, profile: ExperienceProfile | null, state: State, visit: VisitWindow): LibrarianFactAssessment {
    const result = (status: MatchTruth, reason: string, hashes: readonly string[] = []): LibrarianFactAssessment => ({ factId: fact.id, family: fact.key, modality: fact.modality, state: status, reason, evidenceHashes: hashes, offerIds: state.offerIds, areaIds: state.areaIds });
    if (fact.value.kind !== "COUNT" || fact.value.operator !== "EQ" || fact.modality === "EXCLUDED" || !profile || !state.offerIds.length)
        return result("UNKNOWN", "GROUP_CAPACITY_SCOPE_UNRESOLVED");
    const needed = fact.value.amount;
    const capacities = state.offerIds.map(id => profile.offers.find(o => o.id === id)!.properties.filter(p => p.key === "offer.capacity" && p.state === "KNOWN" && typeof p.value === "number" && librarianConditions(p.conditions, visit) === "MET"));
    const hashes = capacities.flatMap(ps => ps.map(p => contentHash(p)));
    if (capacities.some(ps => ps.length !== 1)) return result("UNKNOWN", "SCOPED_GROUP_CAPACITY_UNKNOWN_OR_CONFLICTING", hashes);
    return capacities.every(ps => (ps[0]!.value as number) >= needed)
        ? result("MET", "SCOPED_GROUP_CAPACITY_CONFIRMED_NOT_A_BOOKING", hashes)
        : result("FAILED", "SCOPED_GROUP_CAPACITY_TOO_SMALL", hashes);
}
function jointPrice(fact: LibrarianFact, facts: readonly LibrarianFact[], request: LibrarianRequest, profile: ExperienceProfile | null, state: State, visit: VisitWindow, eventEntry = false): LibrarianFactAssessment {
    const money = fact.value;
    const base = { factId: fact.id, family: fact.key, modality: fact.modality, evidenceHashes: [] as readonly string[], offerIds: state.offerIds, areaIds: state.areaIds };
    const result = (s: MatchTruth, reason: string, hashes: readonly string[] = []): LibrarianFactAssessment => ({ ...base, state: s, reason, evidenceHashes: hashes });
    if (!profile || money.kind !== "MONEY" || !state.offerIds.length)
        return result("UNKNOWN", "PRICE_SCOPE_UNBOUND");
    const physicalSubjects = fact.subjectIds.filter(id => ["ACTIVITY", "OFFER"].includes(request.entities.find(e => e.id === id)?.kind ?? ""));
    const scopedOfferIds = physicalSubjects.length ? sorted(Object.entries(state.assignments).filter(([key]) => physicalSubjects.some(id => key.startsWith(`owner:${id}:offer:`))).map(([, id]) => id)).filter(id => state.chargeOfferIds.includes(id)) : state.chargeOfferIds;
    if (!scopedOfferIds.length)
        return result("UNKNOWN", "PRICE_SCOPE_UNBOUND");
    // Zero is invariant across currency and headcount. Only a bound, explicit
    // free event tariff proves this; a missing price or an unrelated free offer
    // cannot satisfy a free activity request. Component-specific budgets retain
    // their existing coverage check below.
    if (eventEntry && money.amount === 0 && ["EQ", "LTE"].includes(money.operator)
        && !facts.some(f => ["budget.coverage", "budget.cost_treatment"].includes(f.key))) {
        const freePrices = scopedOfferIds.map(id => profile.offers.find(o => o.id === id)?.prices.filter(p =>
            p.min === 0 && p.max === 0 && p.basis === "PER_PERSON" && p.minimumAge === null && p.maximumAge === null
            && p.mandatoryFeesIncluded === true && librarianConcept(p.includes) === "entry"
            && librarianConditions(p.conditions, visit) === "MET"));
        if (freePrices.every(prices => prices?.length === 1))
            return result(fact.modality === "EXCLUDED" ? "FAILED" : "MET", "SCOPED_FREE_EVENT_CONFIRMED", freePrices.flatMap(prices => prices!.map(p => contentHash(p))));
        const paid = scopedOfferIds.flatMap(id => {
            const prices = profile.offers.find(o => o.id === id)?.prices.filter(p => p.basis === "PER_PERSON"
                && p.minimumAge === null && p.maximumAge === null && librarianConcept(p.includes) === "entry"
                && librarianConditions(p.conditions, visit) === "MET") ?? [];
            return prices.length && prices.every(p => p.min > 0) ? prices : [];
        });
        if (paid.length)
            return result(fact.modality === "EXCLUDED" ? "MET" : "FAILED", "SCOPED_EVENT_ENTRY_NOT_FREE", paid.map(p => contentHash(p)));
    }
    // A documented zero full tariff needs neither currency conversion nor
    // group-size division. Partial items, fees and age-limited tariffs do not
    // establish that the requested activity as a whole is free.
    if (!eventEntry && money.amount === 0 && ["EQ", "LTE"].includes(money.operator)
        && !facts.some(f => ["budget.coverage", "budget.cost_treatment"].includes(f.key))) {
        // A clearly labelled zero admission tariff is real evidence even when
        // the author did not populate the optional fee-completeness metadata.
        // Only admission-based passive visits qualify; paid guided services,
        // rentals, meals and a different offer's free entry cannot borrow it.
        const freeAdmissions = scopedOfferIds.map(id => {
            const offer = profile.offers.find(o=>o.id===id)!;
            if (!["WALK","VISIT","ANIMAL_OBSERVATION","PERMANENT_EXHIBITION","SELF_GUIDED_VISIT"].includes(offer.kind)) return [];
            const prices = offer.prices.filter(p => p.min === 0 && p.max === 0 && ["PER_PERSON","PER_GROUP"].includes(p.basis)
                && p.minimumAge === null && p.maximumAge === null && p.mandatoryFeesIncluded !== false
                && librarianConditions(p.conditions,visit) === "MET"
                && (librarianConcept(p.includes) === "entry" || !p.includes.trim()
                    && /^(?:(?:park|tierpark)?eintritt|eintritt (?:tierpark|park|zoo|dauerausstellung)|admission|entry)$/iu.test(p.label.trim())));
            return offer.prices.some(p=>librarianConditions(p.conditions,visit)!=="FAILED" && p.min>0) ? [] : prices;
        });
        if (freeAdmissions.every(ps=>ps.length === 1))
            return result(fact.modality === "EXCLUDED" ? "FAILED" : "MET","SCOPED_FREE_ADMISSION_CONFIRMED",freeAdmissions.flatMap(ps=>ps.map(p=>contentHash(p))));
        const tariffs = scopedOfferIds.map(id => {
            const offer = profile.offers.find(o => o.id === id)!;
            const concepts = OFFER_CONCEPTS[offer.kind] ?? [];
            const relevant = offer.prices.filter(p =>
                concepts.includes(librarianConcept(p.includes) ?? "") || librarianConcept(p.includes) === "entry" && !["CAFE", "LUNCH", "DINNER", "BREAKFAST", "DRINKS", "FULL_MEAL", "APERITIF"].includes(offer.kind));
            if (relevant.some(p => librarianConditions(p.conditions, visit) !== "FAILED" && (p.minimumAge !== null || p.maximumAge !== null || p.mandatoryFeesIncluded !== true || librarianConditions(p.conditions, visit) === "UNKNOWN"))) return [];
            return relevant.filter(p => ["PER_PERSON", "PER_GROUP"].includes(p.basis) && librarianConditions(p.conditions, visit) === "MET");
        });
        if (tariffs.every(ps => ps.length > 0 && ps.every(p => p.min === 0 && p.max === 0)))
            return result(fact.modality === "EXCLUDED" ? "FAILED" : "MET", "SCOPED_FREE_ACTIVITY_CONFIRMED", tariffs.flatMap(ps => ps.map(p => contentHash(p))));
        const paid = tariffs.filter(ps => ps.length > 0 && ps.every(p => p.min > 0));
        if (paid.length) return result(fact.modality === "EXCLUDED" ? "MET" : "FAILED", "SCOPED_ACTIVITY_NOT_FREE", paid.flatMap(ps => ps.map(p => contentHash(p))));
    }
    const scopes = facts.filter(f => f.key === "budget.scope" && f.value.kind === "BUDGET_SCOPE" && (!f.subjectIds.length || f.subjectIds.some(id => fact.subjectIds.includes(id)))), scope = scopes.length === 1 && scopes[0]!.value.kind === "BUDGET_SCOPE" ? scopes[0]!.value.scope : null;
    if (!scope || !["PER_PERSON", "GROUP_TOTAL"].includes(scope) || money.currency === "UNSPECIFIED")
        return result("UNKNOWN", "BUDGET_BASIS_OR_CURRENCY_UNKNOWN");
    if (facts.some(f => ["budget.coverage", "budget.cost_treatment"].includes(f.key)))
        return result("UNKNOWN", "BUDGET_COMPONENT_COVERAGE_NOT_STRUCTURED");
    const people = countPeople(facts, request);
    if (scope === "GROUP_TOTAL" && people === null)
        return result("UNKNOWN", "GROUP_PRICE_HEADCOUNT_UNKNOWN");
    const explicitGroups = fact.subjectIds.filter(id => request.entities.find(e => e.id === id)?.kind === "GROUP");
    const countGroups = facts.filter(f => f.key === "people.count" && !['EXCLUDED', 'PREFERRED', 'NOT_REQUIRED'].includes(f.modality)).flatMap(f => f.subjectIds.filter(id => request.entities.find(e => e.id === id)?.kind === "GROUP"));
    const groupIds = explicitGroups.length ? explicitGroups : sorted(countGroups), participantIds = new Set(groupIds.flatMap(id => request.entities.find(e => e.id === id)?.members ?? []));
    const ages = facts.filter(f => f.key === "people.age" && !['EXCLUDED', 'PREFERRED', 'NOT_REQUIRED'].includes(f.modality) && f.value.kind === "AGE" && f.value.operator === "EQ" && (!participantIds.size || f.subjectIds.every(id => participantIds.has(id))));
    let min = 0, max = 0, feesComplete = true;
    const hashes: string[] = [];
    for (const offerId of scopedOfferIds) {
        const offer = profile.offers.find(o => o.id === offerId)!;
        if(offer.prices.some(p=>["PER_ROOM_NIGHT","PER_PERSON_NIGHT","PER_SITE_NIGHT"].includes(p.basis)))
            return result("UNKNOWN", "OVERNIGHT_PRICE_QUANTITY_OR_SCOPE_UNRESOLVED");
        const concepts = sorted([...(OFFER_CONCEPTS[offer.kind] ?? []), ...facts.filter(f => ["experience.activity", "offer.kind"].includes(f.key) && f.value.kind === "TEXT" && f.subjectIds.some(id => state.assignments[`owner:${id}:offer:${offerId}`] === offerId)).flatMap(f => f.value.kind === "TEXT" ? [librarianConcept(f.value.text) ?? ""] : [])]);
        const relevant = facts.filter(f => f.modality === "REQUIRED" && (() => {
            const subjects = f.subjectIds.filter(id => request.entities.some(e => e.id === id && ["ACTIVITY", "OFFER"].includes(e.kind)));
            return !subjects.length || subjects.some(id => state.assignments[`owner:${id}:offer:${offerId}`] === offerId);
        })());
        const consumption = relevant.filter(f => ["experience.activity", "offer.kind", "food.meal", "food.drink", "food.option"].includes(f.key)
            && f.value.kind === "TEXT").flatMap(f => f.value.kind === "TEXT" ? [librarianConcept(f.value.text)] : []);
        const requestedDrink = consumption.some(c => ["coffee", "drinks", "aperitif", "beer", "cocktails"].includes(c ?? ""));
        const requestedMeal = relevant.some(f => ["food.meal", "food.dish", "food.cuisine"].includes(f.key))
            || consumption.some(c => ["meal", "lunch", "dinner", "breakfast", "brunch", "snacks"].includes(c ?? ""))
            || !requestedDrink && (relevant.some(f => f.key === "food.diet") || consumption.some(c => ["restaurant", "pizzeria"].includes(c ?? "")));
        // Select the requested cost component first. A drink tariff on a
        // snack/restaurant offer cannot establish a vegetarian meal budget.
        const purpose = eventEntry ? "entry" : requestedMeal ? "meal" : requestedDrink ? consumption.includes("coffee") ? "coffee" : "drinks"
            : ["meal", "lunch", "dinner", "breakfast"].some(c => concepts.includes(c)) ? "meal" : concepts.includes("coffee") ? "coffee" : concepts.includes("drinks") ? "drinks" : ["VISIT", "PERMANENT_EXHIBITION", "SPECIAL_EXHIBITION"].includes(offer.kind) ? "entry" : null;
        if (purpose === null)
            return result("UNKNOWN", "PRICE_PURPOSE_UNSTRUCTURED");
        const prices = offer.prices.filter(p => (librarianConcept(p.includes) === purpose || purpose === "meal" && ["lunch", "dinner", "breakfast"].includes(librarianConcept(p.includes) ?? "")) && p.currency === money.currency && librarianConditions(p.conditions, visit) === "MET");
        if (!prices.length) return result("UNKNOWN", "REQUESTED_PRICE_COMPONENT_NOT_DOCUMENTED");
        const universal = prices.filter(p => p.minimumAge === null && p.maximumAge === null);
        const choose = (options: readonly ExperiencePrice[]): ExperiencePrice | null => {
            // Distinct labelled tariffs/components are not interchangeable offers.
            if (options.length !== 1)
                return null;
            return options[0]!;
        };
        let components: readonly {
            price: ExperiencePrice;
            factor: number;
        }[] = [];
        const universalPrice = choose(universal);
        if (universalPrice) {
            const p = universalPrice;
            if (["PER_ROOM_NIGHT","PER_PERSON_NIGHT","PER_SITE_NIGHT"].includes(p.basis))
                return result("UNKNOWN", "OVERNIGHT_PRICE_QUANTITY_OR_SCOPE_UNRESOLVED");
            if (p.basis === "PER_ITEM")
                return result("UNKNOWN", "ITEM_PRICE_QUANTITY_UNKNOWN");
            const factor = p.basis === "PER_GROUP" ? (scope === "GROUP_TOTAL" ? 1 : people === null ? null : 1 / people) : (scope === "GROUP_TOTAL" ? people : 1);
            if (factor === null || !Number.isFinite(factor) || factor <= 0)
                return result("UNKNOWN", "PRICE_CONVERSION_SCOPE_UNKNOWN");
            components = [{ price: p, factor }];
        }
        else if (scope === "GROUP_TOTAL" && people !== null && ages.length === people && ages.every(f => f.subjectIds.length === 1) && new Set(ages.flatMap(f => f.subjectIds)).size === people) {
            const perPerson = ages.map(f => { const age = f.value.kind === "AGE" ? f.value.amount : 0; const p = choose(prices.filter(p => p.basis === "PER_PERSON" && (p.minimumAge === null || p.minimumAge <= age) && (p.maximumAge === null || age <= p.maximumAge))); return p ? { price: p, factor: 1 } : null; });
            if (perPerson.some(p => p === null))
                return result("UNKNOWN", "AGE_SPECIFIC_PRICE_NOT_PROVEN");
            components = perPerson as readonly {
                price: ExperiencePrice;
                factor: number;
            }[];
        }
        else
            return result("UNKNOWN", "PRICE_COMPONENT_OR_AGE_SCOPE_AMBIGUOUS");
        for (const c of components) {
            feesComplete = feesComplete && c.price.mandatoryFeesIncluded === true;
            const groupPerPerson = c.price.basis === "PER_GROUP" && scope === "PER_PERSON";
            if (groupPerPerson && ["EQ", "NEQ"].includes(money.operator))
                return result("UNKNOWN", "GROUP_ALLOCATION_NOT_DOCUMENTED", hashes);
            const roundShare = (value: number) => ["GTE", "GT"].includes(money.operator) ? Math.floor((value + 1e-9) * 100) / 100 : Math.ceil((value - 1e-9) * 100) / 100;
            min += groupPerPerson ? roundShare(c.price.min * c.factor) : c.price.min * c.factor;
            if (c.price.max === null)
                return result(compare(min, money.amount, money.operator) === false && ["LTE", "LT"].includes(money.operator) ? "FAILED" : "UNKNOWN", "PRICE_MAXIMUM_UNKNOWN", hashes);
            max += groupPerPerson ? roundShare(c.price.max * c.factor) : c.price.max * c.factor;
            hashes.push(contentHash(c.price));
        }
    }
    const pass = compare(max, money.amount, money.operator), minimumPass = compare(min, money.amount, money.operator);
    let truth: MatchTruth;
    if (money.operator === "EQ")
        truth = min === max && min === money.amount ? "MET" : money.amount < min || money.amount > max ? "FAILED" : "UNKNOWN";
    else if (money.operator === "NEQ")
        truth = money.amount < min || max < money.amount ? "MET" : min === max && min === money.amount ? "FAILED" : "UNKNOWN";
    else if (["GTE", "GT"].includes(money.operator))
        truth = minimumPass === true ? "MET" : pass === false ? "FAILED" : "UNKNOWN";
    else
        truth = pass === true ? "MET" : minimumPass === false ? "FAILED" : "UNKNOWN";
    // Additional mandatory fees cannot lower the payable amount. A known
    // base already above a cap is still a contradiction; otherwise an
    // incomplete total must not establish a hard monetary condition.
    const baseAboveCap = ["LTE", "LT"].includes(money.operator) && minimumPass === false
        || money.operator === "EQ" && min > money.amount;
    if (!feesComplete && !baseAboveCap) truth = "UNKNOWN";
    return result(fact.modality === "EXCLUDED" ? (truth === "MET" ? "FAILED" : truth === "FAILED" ? "MET" : "UNKNOWN") : truth,
        truth === "MET" ? "SCOPED_PRICE_RANGE_BUDGET_CONFIRMED" : truth === "UNKNOWN" ? !feesComplete ? "MANDATORY_PRICE_FEES_UNCONFIRMED" : "PRICE_RANGE_DOES_NOT_PROVE_BUDGET" : "BUDGET_NOT_PROVEN_OR_EXCEEDED", hashes);
}
/** Activity refusal concerns participation in the selected visit. Venue/type,
 * area, food, atmosphere and safety exclusions keep their existing semantics. */
function ownActivityExclusion(request: LibrarianRequest, fact: LibrarianFact): boolean {
    return fact.key === "experience.activity" && fact.modality === "EXCLUDED"
        && librarianFacilityConcept(fact) === null
        && !OFFER_CATALOG.some(o => o.concept === (fact.value.kind === "TEXT" ? librarianConcept(fact.value.text) : null) && hasOfferModule(o.kind,"food"))
        && fact.value.kind === "TEXT" && librarianConcept(fact.value.text) !== null
        && !fact.subjectIds.some(id => request.entities.some(e => e.id === id && ["AREA", "OFFER"].includes(e.kind)))
        && request.facts.some(f => f.key === "experience.activity" && f.modality === "REQUIRED");
}
function selectedActivityExclusion(fact: LibrarianFact, request: LibrarianRequest, profile: ExperienceProfile,
    state: State, atoms: readonly Atom[], visit: VisitWindow): LibrarianFactAssessment {
    const concept = fact.value.kind === "TEXT" ? librarianConcept(fact.value.text) : null;
    const activities = request.facts.filter(f => f.key === "experience.activity" && f.modality === "REQUIRED");
    const scope = fact.subjectIds.filter(id => request.entities.some(e => e.id === id && e.kind === "ACTIVITY"));
    const sameScope = activities.filter(f => f.subjectIds.some(id => scope.includes(id)));
    const participants = (ids: readonly string[]) => ids.flatMap(id => {
        const entity = request.entities.find(e => e.id === id);
        return entity?.kind === "PERSON" ? [id] : entity?.kind === "GROUP" ? [id,...entity.members] : [];
    });
    const refusedParticipants = participants(fact.subjectIds);
    const scoped = sameScope.length ? sameScope : activities;
    const relevant = refusedParticipants.length ? scoped.filter(f => participants(f.subjectIds).some(id => refusedParticipants.includes(id))) : scoped;
    const ids = sorted(atoms.filter(a => a.report.state === "MET" && relevant.some(f => f.id === a.report.factId))
        .flatMap(a => a.witnesses.filter(w => w.offerIds.length && w.offerIds.every(id => state.offerIds.includes(id))
            && join(state, w) !== null).flatMap(w => w.offerIds)));
    const offers = profile.offers.filter(o => ids.includes(o.id));
    let unknown = !offers.length || concept === null, prohibited = false;
    for (const offer of offers) {
        const kinds = OFFER_CONCEPTS[offer.kind] ?? [];
        const declarations = offer.properties.filter(p => p.key === "experience.activity"
            && librarianConditions(p.conditions, visit) !== "FAILED");
        const terms = declarations.filter(p => p.state === "KNOWN" && typeof p.value === "string"
            && librarianConditions(p.conditions, visit) === "MET").flatMap(p => {
                const term = librarianConcept(String(p.value)); return term ? [term] : [];
            });
        const specific = [...kinds, ...terms].filter(term => !["visit", "guided", "open_discovery"].includes(term));
        unknown ||= !specific.length || declarations.some(p => p.state !== "KNOWN"
            || typeof p.value !== "string" || librarianConcept(p.value) === null
            || librarianConditions(p.conditions, visit) !== "MET");
        prohibited ||= concept !== null && [...kinds, ...terms].some(term => experienceActivitySupports(term, concept));
    }
    return { factId: fact.id, family: fact.key, modality: fact.modality,
        state: prohibited ? "FAILED" : unknown ? "UNKNOWN" : "MET",
        reason: prohibited ? "EXCLUDED_ACTIVITY_IN_SELECTED_OFFER" : unknown ? "SELECTED_ACTIVITY_EXCLUSION_UNPROVEN" : "EXCLUDED_ACTIVITY_NOT_SELECTED",
        evidenceHashes: sorted(offers.map(o => contentHash({policy:"EXCLUSION_APPLIES_TO_SELECTED_ACTIVITY",concept,offer:o}))),
        offerIds: ids, areaIds: sorted(offers.flatMap(o => o.areaIds).filter(id => state.areaIds.includes(id))) };
}

// Whole-dish choices, not ingredients, allergens or dietary properties. A
// positive pizza/sushi choice must not demand a burger-free restaurant menu.
// Ambiguous/hybrid selected offerings still need explicit negative evidence.
const dishChoiceIdentities = new Set(["pizza", "world-value:BURGER", "world-value:SUSHI"]);
function selectedDishExclusionScope(request: LibrarianRequest, fact: LibrarianFact): string | null {
    if (fact.key !== "food.dish" || fact.modality !== "EXCLUDED" || fact.value.kind !== "TEXT"
        || !dishChoiceIdentities.has(librarianConcept(fact.value.text) ?? "") || fact.subjectIds.length !== 1) return null;
    const id = fact.subjectIds[0]!;
    return request.entities.some(e => e.id === id && e.kind === "ACTIVITY")
        && request.facts.some(f => f.key === "food.dish" && f.modality === "REQUIRED"
            && f.subjectIds.length === 1 && f.subjectIds[0] === id && f.value.kind === "TEXT"
            && dishChoiceIdentities.has(librarianConcept(f.value.text) ?? "")) ? id : null;
}
function selectedDishExclusion(fact: LibrarianFact, request: LibrarianRequest, profile: ExperienceProfile,
    state: State, atoms: readonly Atom[], visit: VisitWindow): LibrarianFactAssessment {
    const scope = selectedDishExclusionScope(request, fact);
    const excluded = fact.value.kind === "TEXT" ? librarianConcept(fact.value.text) : null;
    const choices = request.facts.filter(f => f.key === "food.dish" && f.modality === "REQUIRED"
        && f.subjectIds.length === 1 && f.subjectIds[0] === scope && f.value.kind === "TEXT"
        && dishChoiceIdentities.has(librarianConcept(f.value.text) ?? ""));
    const proofs = choices.flatMap(f => atoms.filter(a => a.report.factId === f.id && a.report.state === "MET")
        .flatMap(a => a.witnesses.filter(w => w.offerIds.length && !w.conditionUnresolved
            && w.offerIds.every(id => state.offerIds.includes(id)) && join(state,w) !== null)
            .map(w => ({fact:f,witness:w}))));
    const ids = sorted(proofs.flatMap(p => p.witness.offerIds));
    const offers = profile.offers.filter(o => ids.includes(o.id));
    const declarations = offers.flatMap(o => [o.name, ...o.properties.filter(p =>
        ["food.dish","experience.activity"].includes(p.key)
        && librarianConditions(p.conditions,visit) !== "FAILED").flatMap(p =>
            p.state === "KNOWN" && typeof p.value === "string" ? [p.value] : [])]);
    const conflicting = excluded !== null && declarations.some(text =>
        declaredExperienceConcepts(text,"ITEM_LIST").includes(excluded));
    const uncertain = offers.some(o => o.properties.some(p => p.key === "food.dish"
        && (p.state !== "KNOWN" || typeof p.value !== "string" || librarianConditions(p.conditions,visit) === "UNKNOWN")));
    const explicitlyChosen = choices.some(f => f.value.kind === "TEXT" && librarianConcept(f.value.text) === excluded);
    const stateValue = explicitlyChosen ? "FAILED" : !proofs.length || conflicting || uncertain ? "UNKNOWN" : "MET";
    return {factId:fact.id,family:fact.key,modality:fact.modality,state:stateValue,
        reason:explicitlyChosen ? "EXCLUDED_DISH_SELECTED" : stateValue === "MET" ? "EXCLUDED_DISH_NOT_SELECTED" : "SELECTED_DISH_EXCLUSION_UNPROVEN",
        evidenceHashes:sorted(proofs.flatMap(p=>p.witness.evidenceHashes).concat(contentHash({policy:"SELECTED_DISH_EXCLUSION@1",excluded,offers}))),
        offerIds:ids,areaIds:sorted(proofs.flatMap(p=>p.witness.areaIds))};
}

/** Confirm an undated, flexible same-spot combination, never a timed route or
 * a reservation. Own recurring timetables must have a common daytime window;
 * fixed programmes and dated validity stay unresolved. Both offers must belong
 * to this one profile; no SAME_PLACE fact is invented or added to the request. */
function sameSpotSequence(request: LibrarianRequest, factIds: readonly string[], reports: readonly LibrarianFactAssessment[],
    profile: ExperienceProfile, world: ProductWorldView, visit: VisitWindow): {state:MatchTruth;reason:string;hashes:readonly string[]} {
    const unknown = {state:"UNKNOWN" as const,reason:"MULTI_VISIT_SEQUENCE_NOT_SUPPORTED",hashes:[]};
    if (visit.requested) return unknown;
    const facts = factIds.map(id => request.facts.find(f => f.id === id));
    if (facts.some(f => !f || !["experience.activity","food.drink","food.meal","offer.kind"].includes(f.key)
        || f.subjectIds.length !== 1 || !request.entities.some(e=>e.id===f.subjectIds[0] && e.kind==="ACTIVITY"))) return unknown;
    if (new Set(facts.map(f=>f!.subjectIds[0])).size !== facts.length) return unknown;
    const proof = reports.filter(r => factIds.includes(r.factId));
    if (proof.length !== factIds.length || proof.some(r => r.state !== "MET" || !r.offerIds.length)) return unknown;
    const ids = sorted(proof.flatMap(r=>r.offerIds));
    const offers = profile.offers.filter(o=>ids.includes(o.id));
    const flexible = ["PERMANENT_EXHIBITION","SPECIAL_EXHIBITION","SELF_GUIDED_VISIT","VISIT","CAFE","DRINKS","GASTRONOMY"];
    if (!offers.length || offers.some(o => !flexible.includes(o.kind) || o.validFrom !== null || o.validUntil !== null
        || o.properties.some(p=>["experience.activity","food.drink","participation.permission"].includes(p.key)
            && librarianConditions(p.conditions,visit) !== "MET")
        || o.properties.some(p=>["participation.booking","participation.entry_mode"].includes(p.key)
            && (p.state !== "KNOWN" || typeof p.value !== "string" || !["NOT_REQUIRED","RECOMMENDED"].includes(experienceBookingMode(p.value) ?? ""))))) return unknown;
    // A contradictory order is not rescued by shared opening hours.
    const edges = new Map<string,string[]>();
    for (const b of request.bindings.filter(b=>b.kind==="SEQUENCE" && b.factIds.every(id=>reports.some(r=>r.factId===id)))) for(let i=1;i<b.factIds.length;i++) {
        const from=b.factIds[i-1]!,to=b.factIds[i]!;edges.set(from,[...(edges.get(from)??[]),to]);
    }
    const visiting=new Set<string>(),done=new Set<string>();
    const cyclic=(id:string):boolean=>{if(visiting.has(id))return true;if(done.has(id))return false;visiting.add(id);
        if((edges.get(id)??[]).some(cyclic))return true;visiting.delete(id);done.add(id);return false;};
    if([...edges.keys()].some(cyclic))return {state:"FAILED",reason:"SEQUENCE_ORDER_CONFLICT",hashes:[]};
    const minutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3));
    const inherited = regularOpeningWeek(world,{version:ACCEPTED_SOURCE_POLICY.policyVersion,configured:true,authorizedTrustStates:["VERIFIED"]});
    const weekdays=["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY","SUNDAY"];
    const schedule=(o:ExperienceOffer)=>o.schedule.length ? o.schedule : inherited.rows.flatMap(row=>
        row.intervals.map(interval=>({weekday:weekdays.indexOf(row.day)+1,start:interval.start,end:interval.end})));
    const mergeIntervals=(rows:readonly (readonly [number,number])[]):readonly (readonly [number,number])[]=>{
        const result:[number,number][]=[];
        for(const row of [...rows].sort((a,b)=>a[0]-b[0] || a[1]-b[1])){
            const previous=result.at(-1);
            if(previous && row[0]<=previous[1])previous[1]=Math.max(previous[1],row[1]);
            else result.push([row[0],row[1]]);
        }
        return result;
    };
    const overlaps = Array.from({length:7},(_,day)=>day+1).some(day=>{
        let intervals=mergeIntervals((inherited.rows.find(row=>row.day===weekdays[day-1])?.intervals??[])
            .map(row=>[minutes(row.start),minutes(row.end)<=minutes(row.start)?1440:minutes(row.end)] as const));
        for(const offer of offers){
            const available=mergeIntervals(schedule(offer).filter(row=>row.weekday===day)
                .map(row=>[minutes(row.start),minutes(row.end)<=minutes(row.start)?1440:minutes(row.end)] as const));
            const next:(readonly [number,number])[]=[];
            let left=0,right=0;
            while(left<intervals.length && right<available.length){
                const a=intervals[left]!,b=available[right]!;
                const start=Math.max(a[0],b[0]),end=Math.min(a[1],b[1]);
                if(start<end)next.push([start,end]);
                if(a[1]<b[1])left++;else right++;
            }
            intervals=next;
            if(!intervals.length)return false;
        }
        return intervals.length>0;
    });
    if(!overlaps)return {state:"UNKNOWN",reason:"SAME_SPOT_SEQUENCE_HOURS_NOT_PROVEN",hashes:[]};
    return {state:"MET",reason:"SAME_SPOT_FLEXIBLE_SEQUENCE_CONFIRMED",
        hashes:[contentHash({policy:"UNDATED_FLEXIBLE_SAME_SPOT_SEQUENCE@1",factIds,offers}),
            ...(offers.some(o=>!o.schedule.length) ? inherited.basisEntryHashes : [])]};
}
function prepareScenario(request: LibrarianRequest, scenario: Scenario, timezone: string | null, now: string) {
    const preferenceIds = new Set(scenario.preferredIds);
    const referenced = new Set(collectFacts(request.logic));
    const branchEntities = new Set(request.facts.filter(f => scenario.ids.includes(f.id)).flatMap(f => f.subjectIds));
    const selected = request.facts.filter(f => scenario.ids.includes(f.id) || f.modality === "CONTEXT" && !referenced.has(f.id) && (!f.subjectIds.some(id => ["ACTIVITY", "OFFER", "AREA"].includes(request.entities.find(e => e.id === id)?.kind ?? "")) || f.subjectIds.some(id => branchEntities.has(id))));
    const activeRequest = { ...request, facts: selected.map(f => preferenceIds.has(f.id) ? { ...f, modality: "PREFERRED" as const } : f) };
    const visitFacts = selected.filter(f => f.modality !== "PREFERRED" && !preferenceIds.has(f.id));
    const visit = createLibrarianVisitWindow(visitFacts, timezone, now);
    const temporalVisits = new Map(selected.filter(f => LIBRARIAN_FAMILY_STRATEGIES[f.key] === "TEMPORAL").map(f => [f.id,
        f.modality === "PREFERRED" || preferenceIds.has(f.id)
            ? createLibrarianVisitWindow([...visitFacts, { ...f, modality: "REQUIRED" }], timezone, now)
            : visit]));
    return { scenario, selected, activeRequest, preferenceIds, visit, temporalVisits };
}

/** Select among equally eligible physical alternatives using authored audience
 * and explicit requested format. This never asserts age eligibility or changes
 * a hard duty; generic visits prefer ordinary exhibitions over special formats. */
function offerVisitFit(request: LibrarianRequest, facts: readonly LibrarianFact[], profile: ExperienceProfile | null, state: State, visit: VisitWindow): {readonly purposeMismatch: number; readonly specialization: number} {
    if (!profile) return {purposeMismatch:0,specialization:0};
    const companion = librarianCompanionContext(request, facts);
    const childVisit = companion.familyWithMinor && companion.hasYoungChild
        || facts.some(f => f.modality === "REQUIRED" && f.value.kind === "TEXT"
            && ["children_activity", "children_course"].includes(librarianConcept(f.value.text) ?? ""));
    const offers = profile.offers.filter(o => state.offerIds.includes(o.id));
    const purpose = librarianVisitPurpose(facts);
    const purposeMismatch = offers.filter(o => purpose === "COFFEE" ? o.kind !== "CAFE"
        : purpose === "DRINKS" ? !["DRINKS", "APERITIF"].includes(o.kind) : false).length;
    const specialization = offers.reduce((score, offer) => {
        const childSpecific = offer.kind === "CHILDREN_COURSE" || offer.properties.some(p =>
            p.key === "participation.audience" && p.state === "KNOWN" && typeof p.value === "string"
            && /^(?:nur (?:für )?)?(?:kinder|kleinkinder|jugendliche|familien)(?:\s|$)/iu.test(librarianTerm(p.value))
            && !/\b(?:und erwachsene|alle altersgruppen)\b/iu.test(p.value)
            && librarianConditions(p.conditions, visit) === "MET");
        const explicitFormat = facts.some(f => ["REQUIRED", "PREFERRED"].includes(f.modality)
            && ["experience.activity", "offer.kind", "participation.format"].includes(f.key)
            && f.value.kind === "TEXT" && (OFFER_CONCEPTS[offer.kind] ?? []).includes(librarianConcept(f.value.text) ?? "")
            && !["museum", "exhibition", "visit", "open_discovery"].includes(librarianConcept(f.value.text) ?? ""));
        const programme = offer.kind === "GUIDED_TOUR" || hasOfferModule(offer.kind, "instructed");
        // Accompanying a child does not turn an adult meal or room into a child offer.
        const childActivityVisit = childVisit && !hasOfferModule(offer.kind, "food") && !hasOfferModule(offer.kind, "stay");
        return score + (childSpecific !== childActivityVisit ? 1 : 0) + (programme && !explicitFormat ? 1 : 0);
    }, 0);
    return {purposeMismatch,specialization};
}

function assessScenario(request: LibrarianRequest, world: ProductWorldView, prepared: ReturnType<typeof prepareScenario>, now: string, semantics: LibrarianSemanticIndex | null, profiles: Map<string, ExperienceProfile>): Omit<LibrarianCandidate, "candidateHash"> {
    const { scenario, selected, activeRequest, preferenceIds, visit, temporalVisits } = prepared;
    const source = profileFor(world, visit, now, profiles), profile = source?.profile ?? null;
    // Availability is pure for this immutable world and visit window. Reuse
    // its proof across witnesses/states instead of rebuilding calendar data.
    const availabilityByVisit = new WeakMap<VisitWindow, Map<string, ReturnType<typeof librarianOfferAvailability>>>();
    const offerAvailability: typeof librarianOfferAvailability = (offer, snapshot, window) => {
        let cache = availabilityByVisit.get(window);
        if (!cache) { cache = new Map(); availabilityByVisit.set(window, cache); }
        let value = cache.get(offer.id);
        if (!value) { const reserve = snapshot.eventOccurrence ? null : mealVisitReserve(request, selected, offer, window, now);
            value = snapshot.eventOccurrence ? eventVisitAvailability(snapshot.eventOccurrence, window) : librarianOfferAvailability(offer, snapshot, {
            ...window,
            // This is a confirmation policy, not an invented user constraint.
            // A brief overlap cannot confirm a relaxed, flexible meal visit.
            ...(reserve ? {mealVisitReserve:reserve} : !window.exact && !selected.some(f => f.key === "time.duration" && f.modality === "REQUIRED")
                && selected.some(f => f.modality === "REQUIRED" && fullMealDuty(f))
                && ((OFFER_CONCEPTS[offer.kind] ?? []).includes("meal") || offer.properties.some(p => p.key === "food.meal_extent"
                    && p.state === "KNOWN" && typeof p.value === "string" && librarianConcept(p.value) === "meal"))
                ? {minimumContinuousMinutes: Math.min(60, window.end - window.start)} : {}),
        }); if (reserve) value = {...value,mealVisitReserve:reserve}; cache.set(offer.id, value); }
        return value;
    };
    let states: readonly State[] = [emptyState()], limited = false;
    const reports: LibrarianFactAssessment[] = [], allAtoms: Atom[] = [];
    for (const id of scenario.ids) {
        const fact = request.facts.find(f => f.id === id);
        if (!fact) {
            reports.push({ factId: id, family: "extension", modality: request.extensions.find(e => e.id === id)?.modality ?? "REQUIRED", state: "UNKNOWN", reason: "OPEN_EXTENSION_REQUIRES_BOUND_EVIDENCE", evidenceHashes: [], offerIds: [], areaIds: [] });
            continue;
        }
        const a = atom(activeRequest, fact, world, profile, source?.hash ?? null, visit, preferenceIds.has(fact.id), semantics, offerAvailability);
        allAtoms.push(a);
        reports.push(a.report);
        const deferred = LIBRARIAN_FAMILY_STRATEGIES[fact.key] === "PRICE" || LIBRARIAN_FAMILY_STRATEGIES[fact.key] === "TEMPORAL" || fact.key === "people.count";
        if (!neutral(fact) && fact.modality !== "PREFERRED" && !preferenceIds.has(fact.id) && !deferred && !librarianRankingPreference(fact.modality) && a.report.state === "MET") {
            // Retain exactly the same traversal prefix, but stop constructing
            // discarded Cartesian combinations as soon as overflow is proven.
            const joined: State[] = [];
            let overflow = false;
            outer: for (const state of states) for (const witness of a.witnesses) {
                const next = join(state, witness);
                if (!next) continue;
                if (joined.length === MAX_STATES) { overflow = true; break outer; }
                joined.push(next);
            }
            if (overflow) limited = true;
            states = joined;
        }
    }
    if (!states.length)
        reports.push({ factId: "__scope__", family: "binding", modality: "REQUIRED", state: "UNKNOWN", reason: "REQUIRED_FACTS_HAVE_NO_COMMON_SCOPED_WITNESS", evidenceHashes: [], offerIds: [], areaIds: [] });
    // Avoid arbitrary pricing from one of many physical alternatives. Each state
    // is evaluated separately and complete fits win over unknown cheaper claims.
    const scored = states.map(state => {
        const next = reports.map(r => {
            const fact = selected.find(f => f.id === r.factId);
            if (!fact)
                return r;
            if (r.reason === "DEFERRED_TO_SELECTED_ACTIVITY_EXCLUSION" && profile)
                return selectedActivityExclusion(fact, activeRequest, profile, state, allAtoms, visit);
            if (r.reason === "DEFERRED_TO_SELECTED_DISH_EXCLUSION" && profile)
                return selectedDishExclusion(fact, activeRequest, profile, state, allAtoms, visit);
            if (fact.key === "people.count" && !["CONTEXT", "NOT_REQUIRED"].includes(r.modality))
                return { ...jointCapacity(fact, profile, state, visit), modality: r.modality };
            if (LIBRARIAN_FAMILY_STRATEGIES[fact.key] === "PRICE")
                return { ...jointPrice(fact, selected, request, profile, state, visit, world.eventOccurrence !== undefined), modality: r.modality };
            if (r.reason === "DEFERRED_TO_SCOPED_DOMAIN_EVALUATION") {
                // Evaluate the rule against the selected consumption/activity,
                // never an unrelated coffee, workshop or tour at the same venue.
                const physicalSubjects = fact.subjectIds.filter(id => request.entities.some(entity => entity.id === id && ["ACTIVITY", "OFFER", "AREA"].includes(entity.kind)));
                const owned = physicalSubjects.length ? state.chargeOfferIds.filter(id => physicalSubjects.some(subject => state.assignments[`owner:${subject}:offer:${id}`] === id)) : state.chargeOfferIds;
                const relevantIds = owned.length ? owned : state.chargeOfferIds.length ? [] : state.offerIds;
                const selectedProfile = profile ? { ...profile, offers: profile.offers.filter(offer => relevantIds.includes(offer.id)) } : null;
                const domain = fact.key === "food.delivery" ? takeawayEvidence(fact,world,selectedProfile) : fact.key === "budget.qualitative" ? qualitativePriceEvidence(fact, world, selectedProfile) : bookingEvidence(fact, selected, world, selectedProfile, visit);
                const rows = (profile && !relevantIds.length ? [] : domain ?? []).filter(row => (!row.offerId || relevantIds.includes(row.offerId)) && (!row.areaId || !state.areaIds.length || state.areaIds.includes(row.areaId)));
                const truths = rows.map(row => fact.modality === "EXCLUDED" ? row.state === "MET" ? "FAILED" : row.state === "FAILED" ? "MET" : "UNKNOWN" : row.state);
                const truth: MatchTruth = truths.some(value => value === "FAILED") ? "FAILED" : !truths.length || truths.includes("UNKNOWN") ? "UNKNOWN" : "MET";
                const decisive = rows.find(row => row.state === "FAILED") ?? rows.find(row => row.state === "UNKNOWN") ?? rows[0];
                return { ...r, state: truth, reason: decisive?.reason ?? "DOMAIN_OFFER_SCOPE_UNBOUND", evidenceHashes: sorted(rows.flatMap(row => row.sourceHashes).concat(rows.map(row => contentHash({ policy: LIBRARIAN_KNOWLEDGE_POLICY, row })))), offerIds: relevantIds, areaIds: state.areaIds, domainEvidence: rows };
            }
            if (LIBRARIAN_FAMILY_STRATEGIES[fact.key] === "TEMPORAL") {
                const temporalVisit = temporalVisits.get(fact.id)!;
                if (temporalVisit.undatedDayPhase)
                    return { ...r, state: "UNKNOWN" as const, reason: "UNDATED_DAYPART_NO_OPENING_CLAIM", evidenceHashes: [], offerIds: state.offerIds, areaIds: state.areaIds };
                const availability = state.offerIds.map(id => offerAvailability(profile!.offers.find(o => o.id === id)!, world, temporalVisit));
                // A venue-only request uses venue hours. It must not invent an
                // offer schedule merely because a scoped profile exists.
                if (!state.offerIds.length && !allAtoms.some(atom => selected.some(f => f.id === atom.report.factId && offerDuty(f)) && atom.report.offerIds.length > 0)) availability.push(world.eventOccurrence ? eventVisitAvailability(world.eventOccurrence, temporalVisit) : librarianVenueAvailability(world, temporalVisit));
                const stateValue: MatchTruth = !temporalVisit.complete || !availability.length ? "UNKNOWN" : availability.some(a => a.state === "FAILED") ? "FAILED" : availability.some(a => a.state === "UNKNOWN") ? "UNKNOWN" : "MET";
                if (stateValue === "UNKNOWN" && temporalVisit.complete)
                    return { ...r, state: "UNKNOWN" as const, reason: availability.some(a => a.reason === "QUICK_MEAL_DURATION_NOT_SUITABLE") ? "QUICK_MEAL_DURATION_NOT_SUITABLE"
                        : availability.some(a => a.reason === "MEAL_VISIT_RESERVE_NOT_PROVEN") ? "MEAL_VISIT_RESERVE_NOT_PROVEN"
                        : availability.some(a => a.reason === "MEAL_VISIT_WINDOW_TOO_SHORT_TO_CONFIRM") ? "MEAL_VISIT_WINDOW_TOO_SHORT_TO_CONFIRM" : "VISIT_TIME_UNCONFIRMED", evidenceHashes: sorted(availability.flatMap(a => a.hashes)), offerIds: state.offerIds, areaIds: state.areaIds };
                return { ...r, state: stateValue, reason: stateValue === "MET" ? "JOINT_VISIT_TIME_CONFIRMED" : "VISIT_TIME_OR_AVAILABILITY_NOT_PROVEN", evidenceHashes: sorted(availability.flatMap(a => a.hashes)), offerIds: state.offerIds, areaIds: state.areaIds };
            }
            const sourceAtom = allAtoms.find(a => a.report.factId === r.factId);
            if (sourceAtom && r.state === "MET") {
                if (librarianRankingPreference(r.modality)) {
                    // An exhibit's theme is evidence for its own programme.
                    // Shared building or room cannot prove it for another offer.
                    const topicOffers = fact.key === "experience.theme" ? state.offerIds.filter(offerId =>
                        !fact.subjectIds.length || fact.subjectIds.some(id => state.assignments[`owner:${id}:offer:${offerId}`] === offerId)) : [];
                    const compatible = sourceAtom.witnesses.filter(w => join(state, w) !== null
                        && (!topicOffers.length || w.offerIds.every(id => topicOffers.includes(id))));
                    if (!compatible.length && sourceAtom.witnesses.length)
                        return { ...r, state: "UNKNOWN" as const, reason: "RANKING_DETAIL_NOT_PROVEN_FOR_SELECTED_OFFER", evidenceHashes: [], offerIds: [], areaIds: [] };
                    return { ...r, evidenceHashes: sorted(compatible.flatMap(w => w.evidenceHashes)), offerIds: sorted(compatible.flatMap(w => w.offerIds)), areaIds: sorted(compatible.flatMap(w => w.areaIds)) };
                }
                const witnesses = sourceAtom.witnesses.filter(w => w.offerIds.every(id => state.offerIds.includes(id)) && w.areaIds.every(id => state.areaIds.includes(id)) && Object.entries(w.assignments).every(([key, value]) => state.assignments[key] === undefined || state.assignments[key] === value)
                    && (!(fact.key.startsWith("atmosphere.") || fact.key === "experience.character") || !state.chargeOfferIds.length || w.offerIds.every(id => state.chargeOfferIds.includes(id))));
                if (sourceAtom.witnesses.length && !witnesses.length)
                    return {...r, state: "UNKNOWN" as const, reason: "REQUIRED_DETAIL_NOT_PROVEN_FOR_SELECTED_OFFER", evidenceHashes: [], offerIds: [], areaIds: []};
                return { ...r, evidenceHashes: sorted(witnesses.flatMap(w => w.evidenceHashes)), offerIds: sorted(witnesses.flatMap(w => w.offerIds)), areaIds: sorted(witnesses.flatMap(w => w.areaIds)),
                    ...(r.domainEvidence ? { domainEvidence: r.domainEvidence.filter(row => (!row.offerId || state.offerIds.includes(row.offerId)) && (!row.areaId || state.areaIds.includes(row.areaId))) } : {}) };
            }
            return r;
        });
        if (!profile && next.some(r => r.reason === "LEGACY_TYPED_PRESENCE_CONFIRMED" && ["experience.activity", "offer.kind"].includes(r.family)))
            next.push({ factId: "legacy:offer-scope", family: "binding", modality: "REQUIRED", state: "UNKNOWN", reason: "LEGACY_OFFER_DETAILS_UNRESOLVED", evidenceHashes: [], offerIds: [], areaIds: [] });
        if (!profile && next.some(r => ["LEGACY_TYPED_DISCOVERY_SUPPORT", "LEGACY_TYPED_PRESENCE_CONFIRMED"].includes(r.reason)) && visit.requested) {
            const gate = librarianVenueAvailability(world, visit);
            next.push({ factId: "legacy:venue-time", family: "eligibility", modality: "REQUIRED", state: gate.state, reason: gate.reason, evidenceHashes: gate.hashes, offerIds: [], areaIds: [] });
        }
        if (profile) for (const id of state.offerIds) {
            const availability = offerAvailability(profile.offers.find(o => o.id === id)!, world, visit);
            if (availability.state !== "MET") next.push({ factId: `availability:${id}`, family: "eligibility", modality: "REQUIRED", state: availability.state, reason: availability.reason, evidenceHashes: availability.hashes, offerIds: [id], areaIds: state.areaIds });
            if (availability.mealVisitReserve) next.push({factId:`planning:${id}`,family:"planning",modality:"CONTEXT",state:"CONTEXT",reason:"MEAL_VISIT_PLANNING_RESERVE",
                evidenceHashes:[availability.mealVisitReserve.sourceHash],offerIds:[id],areaIds:state.areaIds,mealVisitReserve:availability.mealVisitReserve});
        }
        const offerParticipants = Object.fromEntries(state.offerIds.map(id => [id, sorted(selected.filter(f =>
            offerDuty(f) && f.modality === "REQUIRED"
            && next.some(r => r.factId === f.id && r.offerIds.includes(id))).flatMap(f => f.subjectIds)
            .filter(personId => request.entities.some(e => e.id === personId && e.kind === "PERSON")))]));
        const offerSubjects = Object.fromEntries(state.offerIds.map(id => [id, sorted(selected.filter(f =>
            next.some(r => r.factId === f.id && r.state === "MET" && r.offerIds.includes(id))).flatMap(f => f.subjectIds))]));
        for (const gate of librarianGlobalEligibility({ request, facts: selected, world, visit, profile, offerIds: state.offerIds, offerParticipants, offerSubjects, areaIds: state.areaIds, now }))
            next.push({ factId: `eligibility:${gate.reason}${gate.ageRequirement ? `:${contentHash({rule:gate.ageRequirement,offers:gate.offerIds??[]}).slice(0,16)}` : ""}`, family: "eligibility", modality: gate.modality ?? "REQUIRED", state: gate.state, reason: gate.reason, evidenceHashes: gate.hashes, offerIds: gate.offerIds ?? state.offerIds, areaIds: state.areaIds, ...(gate.ageRequirement ? {ageRequirement:gate.ageRequirement} : {}) });
        const active = request.bindings.filter(b => b.factIds.every(id => scenario.ids.includes(id)));
        for (const b of active) if (b.kind !== "SAME_PLACE") {
            const assessed = b.kind === "SEQUENCE" && profile && !world.eventOccurrence
                ? sameSpotSequence(activeRequest,b.factIds,next,profile,world,visit)
                : {state:"UNKNOWN" as const,reason:b.kind === "SEQUENCE" ? "MULTI_VISIT_SEQUENCE_NOT_SUPPORTED" : "SIMULTANEOUS_CAPACITY_NOT_PROVEN",hashes:[]};
            next.push({ factId: `binding:${contentHash(b).slice(0, 12)}`, family: "binding", modality: "REQUIRED",
                state:assessed.state,reason:assessed.reason,evidenceHashes:assessed.hashes,offerIds:state.offerIds,areaIds:state.areaIds });
        }
        const proof = librarianDecisionProof(request, next, selected.map(f => f.id));
        const failures = next.filter(r => proof.failedFactIds.includes(r.factId)), unknown = next.filter(r => proof.unknownFactIds.includes(r.factId));
        const preferenceMatches = next.filter(r => r.modality === "PREFERRED" && r.state === "MET" && (!allAtoms.find(a => a.report.factId === r.factId)?.witnesses.length || allAtoms.find(a => a.report.factId === r.factId)!.witnesses.some(w => join(state, w) !== null))).map(r => r.factId);
        return { state, next, failures, unknown, preferences: preferenceMatches, offerFit: offerVisitFit(activeRequest, selected, profile, state, visit), tieBreaker: contentHash(state) };
    }).sort((a, b) => a.failures.length - b.failures.length || a.unknown.length - b.unknown.length || b.preferences.length - a.preferences.length || a.state.offerIds.length - b.state.offerIds.length || a.offerFit.purposeMismatch - b.offerFit.purposeMismatch || a.offerFit.specialization - b.offerFit.specialization || a.state.areaIds.length - b.state.areaIds.length || a.tieBreaker.localeCompare(b.tieBreaker));
    const best = scored[0], facts = (best?.next ?? reports).map(r => limited && r.state === "FAILED" && !["LOCATION", "eligibility"].includes(r.family) ? { ...r, state: "UNKNOWN" as const, reason: "WITNESS_SEARCH_LIMIT" } : r).map(r => {
        const diagnosis = r.state === "UNKNOWN" ? librarianDiagnosis(r.reason) : undefined;
        return diagnosis ? { ...r, diagnosis } : r;
    });
    const decisionProof = librarianDecisionProof(request, facts, selected.map(f => f.id));
    const failed = decisionProof.failedFactIds, unknown = decisionProof.unknownFactIds;
    const unresolved = request.diagnostics.filter(d => d.code !== "UNUSED_ENTITY" && (d.code === "CROSS_BRANCH_BINDING" ? d.relatedIds.every(id => scenario.ids.includes(id)) : d.relatedIds.some(id => scenario.ids.includes(id))));
    const core = decisionProof.semanticFit === "SUPPORTED";
    const status = failed.length ? "INELIGIBLE" : unknown.length || limited || unresolved.length || !core || best?.state.uncertain ? "PARTIAL" : "CONFIRMED";
    return { spotId: world.spot.spotId, name: world.spot.identity.name, status, facts, decisionProof, selectedFactIds: selected.map(f => f.id), inactiveFactIds: sorted([...request.facts, ...request.extensions].filter(f => !selected.some(s => s.id === f.id) && !scenario.ids.includes(f.id)).map(f => f.id)), matchedPreferences: sorted(best?.preferences ?? []), unknownFactIds: sorted(unknown), failedFactIds: sorted(failed), offerIds: best?.state.offerIds ?? [], areaIds: best?.state.areaIds ?? [], limitations: sorted([...(limited ? ["WITNESS_SEARCH_LIMIT"] : []), ...(!core ? ["NO_EXPERIENCE_REQUEST"] : []), ...unresolved.map(d => d.code)]), snapshotHash: world.snapshotHash, alternativeOrder: scenario.order, conditionalPlans: [] };
}
const compareCandidates = (a: Pick<LibrarianCandidate, "status" | "matchedPreferences" | "unknownFactIds" | "spotId">, b: Pick<LibrarianCandidate, "status" | "matchedPreferences" | "unknownFactIds" | "spotId">) => ({ CONFIRMED: 0, PARTIAL: 1, INELIGIBLE: 2 }[a.status] - { CONFIRMED: 0, PARTIAL: 1, INELIGIBLE: 2 }[b.status] || a.unknownFactIds.length - b.unknownFactIds.length || b.matchedPreferences.length - a.matchedPreferences.length || a.spotId.localeCompare(b.spotId));
/** No input prose or spot descriptions are interpreted. Receives the frozen
 * Luna contract and manifest-bound catalog, preserving every active family. */
function runLibrarianCatalogSearch(input: {
    readonly request: LibrarianRequest;
    readonly catalog: readonly unknown[];
    readonly authority: {
        readonly city: string;
        readonly now: string;
        readonly authorizedLocalities?: readonly string[];
    };
    readonly eventViews?: readonly ProductWorldView[];
    readonly conditionEvidence?: readonly LibrarianConditionEvidence[];
    readonly limit?: number;
}, semantics: LibrarianSemanticIndex | null): { readonly result: Readonly<LibrarianSearchResult>; readonly worlds: readonly ProductWorldView[] } {
    const request = prepareLibrarianRequest({ contractVersion: LUNA_LIBRARIAN_CONTRACT_VERSION, output: input.request.raw, sourceText: input.request.source.sourceText, reference: input.request.source.reference });
    if (request.requestHash !== input.request.requestHash)
        failure("request_hash_mismatch");
    if (!Number.isFinite(Date.parse(input.authority.now)) || !input.authority.city.trim())
        failure("authority_invalid");
    if (input.catalog.length > 1000)
        failure("catalog_limit");
    const limit = input.limit ?? 6;
    if (!Number.isInteger(limit) || limit < 1 || limit > 1500)
        failure("result_limit");
    const policyLocalities = librarianDiscoveryLocalities(input.authority.city);
    const localities = input.authority.authorizedLocalities ?? policyLocalities;
    if (!localities.length || localities.some(city => !policyLocalities.some(allowed => localityKey(city) === localityKey(allowed))))
        failure("authority_region_invalid");
    const evaluationPlan = compileLibrarianPlan(request, semantics);
    const worlds = [...input.catalog.map(binding => parseProductWorldResolverBinding(binding, input.authority.city, input.authority.authorizedLocalities ?? librarianDiscoveryLocalities(input.authority.city))), ...(input.eventViews ?? [])];
    if ((input.eventViews?.length ?? 0) > 500 || worlds.length > 1500) failure("catalog_limit");
    if (new Set(worlds.map(w => w.spot.spotId)).size !== worlds.length)
        failure("duplicate_spot");
    const conditionIds = sorted(request.weatherConditions.filter(c => c.role !== "CONTEXT").map(c => c.id)), unknownConditions = new Set<string>();
    const dates = new Set(request.facts.flatMap(f =>
        f.value.kind === "DATE" && f.value.operator === "EQ" && f.modality !== "EXCLUDED" ? [f.value.date] : []));
    const date = dates.size === 1 ? [...dates][0] : null;
    const evaluationTime = Date.parse(input.authority.now);
    const evidenceForRequest = (input.conditionEvidence ?? []).filter(e =>
        e.requestHash === request.requestHash && e.localDate === date
        && /^[a-f0-9]{64}$/.test(e.sourceHash) && Date.parse(e.validUntil) > evaluationTime);
    const matchingCity = localityKey(input.authority.city);
    const scenariosByWeather = new Map<string, readonly Scenario[]>();
    const preparation = new WeakMap<Scenario, Map<string | null, ReturnType<typeof prepareScenario>>>();
    const candidates: readonly LibrarianCandidate[] = worlds.map(world => {
        if (world.eventOccurrence && (!["PUBLISHED","SCHEDULED"].includes(world.eventOccurrence.eventStatus) || world.eventOccurrence.occurrenceStatus !== "SCHEDULED" || world.eventOccurrence.ticketStatus === "SOLD_OUT")) {
            const body = {spotId:world.spot.spotId,name:world.spot.identity.name,status:"INELIGIBLE" as const,facts:[],selectedFactIds:[],inactiveFactIds:[],matchedPreferences:[],unknownFactIds:[],failedFactIds:["EVENT_NOT_SCHEDULED"],offerIds:[],areaIds:[],limitations:["EVENT_NOT_SCHEDULED"],snapshotHash:world.snapshotHash,alternativeOrder:[],conditionalPlans:[]};
            const assessed = {...body, decisionProof: librarianDecisionProof(request, body.facts, body.selectedFactIds)};
            return {...assessed,candidateHash:contentHash(assessed)};
        }
        const truths = new Map<string, boolean>();
        const unknown: string[] = [];
        const spotLocality = localityKey(world.spot.location.locality ?? "");
        for (const id of conditionIds) {
            const evidence = evidenceForRequest.filter(e => e.conditionId === id
                && ("spotId" in e ? e.spotId === world.spot.spotId : localityKey(e.city) === matchingCity && matchingCity === spotLocality));
            const values = new Set(evidence.map(e => e.state));
            if (values.size === 1 && !values.has("UNKNOWN"))
                truths.set(id, evidence[0]!.state === "TRUE");
            else {
                unknown.push(id);
                unknownConditions.add(id);
            }
        }
        if (unknown.length > 6) {
            const body = { spotId: world.spot.spotId, name: world.spot.identity.name, status: "PARTIAL" as const, facts: [], selectedFactIds: [], inactiveFactIds: request.facts.map(f => f.id), matchedPreferences: [], unknownFactIds: request.facts.filter(f => !neutral(f)).map(f => f.id), failedFactIds: [], offerIds: [], areaIds: [], limitations: ["WEATHER_BRANCH_LIMIT"], snapshotHash: world.snapshotHash, alternativeOrder: [], conditionalPlans: [] };
            const assessed = {...body, decisionProof: librarianDecisionProof(request, body.facts, body.selectedFactIds)};
            return { ...assessed, candidateHash: contentHash(assessed) };
        }
        const outcomes: Omit<LibrarianCandidate, "candidateHash">[] = [];
        const profiles = new Map<string, ExperienceProfile>();
        const timezone = world.spot.location.timezone;
        const conditionsByOutcome: {
            conditionId: string;
            truth: boolean;
        }[][] = [];
        for (let mask = 0; mask < 2 ** unknown.length; mask++) {
            const assignment = new Map(truths);
            unknown.forEach((id, i) => assignment.set(id, !!(mask & (1 << i))));
            const weatherKey = conditionIds.map(id => assignment.get(id) ? "1" : "0").join("");
            let choices = scenariosByWeather.get(weatherKey);
            if (!choices) {
                try { choices = scenarios(request.logic, assignment); }
                catch { choices = []; }
                // Bound reuse for requests with spot-specific evidence and many conditions.
                if (scenariosByWeather.size < 64) scenariosByWeather.set(weatherKey, choices);
            }
            const scored = choices.map(s => {
                let byTimezone = preparation.get(s);
                if (!byTimezone) { byTimezone = new Map(); preparation.set(s, byTimezone); }
                let prepared = byTimezone.get(timezone);
                if (!prepared) {
                    prepared = prepareScenario(request, s, timezone, input.authority.now);
                    byTimezone.set(timezone, prepared);
                }
                return assessScenario(request, world, prepared, input.authority.now, semantics, profiles);
            }).sort((a, b) => compareCandidates(a, b) || a.alternativeOrder.join(".").localeCompare(b.alternativeOrder.join(".")));
            if (!scored.length)
                failure("scenario_limit");
            outcomes.push(scored[0]!);
            conditionsByOutcome.push([...assignment].map(([conditionId, truth]) => ({ conditionId, truth })));
        }
        const best = [...outcomes].sort(compareCandidates)[0]!;
        const status: LibrarianCandidate["status"] = outcomes.every(o => o.status === "CONFIRMED") ? "CONFIRMED" : outcomes.every(o => o.status === "INELIGIBLE") ? "INELIGIBLE" : "PARTIAL";
        const common = (rows: readonly (readonly string[])[]) => sorted(rows[0] ?? []).filter(id => rows.every(row => row.includes(id)));
        const multiple = outcomes.length > 1, selectedIds = multiple ? common(outcomes.map(o => o.selectedFactIds)) : best.selectedFactIds;
        const body = { ...best, status, selectedFactIds: selectedIds, inactiveFactIds: multiple ? common(outcomes.map(o => o.inactiveFactIds)) : best.inactiveFactIds,
            facts: multiple ? best.facts.filter(f => selectedIds.includes(f.factId)) : best.facts,
            offerIds: multiple ? common(outcomes.map(o => o.offerIds)) : best.offerIds, areaIds: multiple ? common(outcomes.map(o => o.areaIds)) : best.areaIds,
            unknownFactIds: sorted([...outcomes.flatMap(o => o.unknownFactIds), ...(unknown.length && status !== "CONFIRMED" ? unknown.map(id => `condition:${id}`) : [])]),
            failedFactIds: multiple ? common(outcomes.map(o => o.failedFactIds)) : best.failedFactIds,
            matchedPreferences: multiple ? common(outcomes.map(o => o.matchedPreferences)) : best.matchedPreferences,
            conditionalPlans: multiple ? outcomes.map((o, i) => ({ conditions: conditionsByOutcome[i]!, status: o.status, facts: o.facts, offerIds: o.offerIds, areaIds: o.areaIds })) : [],
            limitations: sorted([...outcomes.flatMap(o => o.limitations), ...(unknown.length && status !== "CONFIRMED" ? ["WEATHER_CONDITION_UNKNOWN"] : [])]) };
        const assessed = {...body, decisionProof: multiple ? combineLibrarianDecisionProof(outcomes.map(o => o.decisionProof), status === "CONFIRMED" ? [] : unknown) : best.decisionProof};
        return { ...assessed, candidateHash: contentHash(assessed) };
    });
    const catalogHash = contentHash(worlds.map(w => ({ spotId: w.spot.spotId, snapshotHash: w.snapshotHash })).sort((a, b) => a.spotId.localeCompare(b.spotId)));
    const hasScenarioVisitEvidence = (facts: readonly LibrarianFactAssessment[]) => {
        if (!librarianMandatoryEvidenceSatisfied(facts)) return false;
        // Geography, time and price alone do not establish an experience.
        return facts.some(f => f.state === "MET" && f.modality === "REQUIRED"
            && !["LOCATION", "TEMPORAL", "PRICE", "CONTEXT"].includes(
                LIBRARIAN_FAMILY_STRATEGIES[f.family as keyof typeof LIBRARIAN_FAMILY_STRATEGIES] ?? "CONTEXT"));
    };
    const hasVisitEvidence = (c: LibrarianCandidate) => c.status === "CONFIRMED"
        && c.unknownFactIds.length === 0 && c.failedFactIds.length === 0
        && (c.conditionalPlans.length
            ? c.conditionalPlans.every(plan => plan.status === "CONFIRMED" && hasScenarioVisitEvidence(plan.facts))
            : hasScenarioVisitEvidence(c.facts));
    const unresolved = candidates.filter(c => c.status !== "INELIGIBLE" && !hasVisitEvidence(c)).sort(compareCandidates);
    const ranked = candidates.filter(hasVisitEvidence).sort(compareCandidates).slice(0, limit);
    const excluded = candidates.filter(c => c.status === "INELIGIBLE").sort(compareCandidates);
    const body = { unresolved, evaluationPlan, contractVersion: LIBRARIAN_MATCHING_VERSION, requestHash: request.requestHash, languageHash: semantics ? contentHash({ builtIn: LIBRARIAN_LANGUAGE.hash, worldLanguage: LIBRARIAN_WORLD_LANGUAGE_VERSION, placeTypes: LIBRARIAN_PLACE_TYPE_LANGUAGE, meaningRegistry: semantics.registry.registryHash }) : contentHash({ builtIn: LIBRARIAN_LANGUAGE.hash, worldLanguage: LIBRARIAN_WORLD_LANGUAGE_VERSION, placeTypes: LIBRARIAN_PLACE_TYPE_LANGUAGE }), catalogHash, evaluatedAt: input.authority.now, ranked, excluded, unresolvedFamilyKeys: sorted(candidates.flatMap(c => [...c.facts, ...c.conditionalPlans.flatMap(p => p.facts)].filter(f => f.state === "UNKNOWN").map(f => f.family))), conditionEvidenceHash: contentHash(input.conditionEvidence ?? []), conditionUnknownIds: sorted([...unknownConditions]) };
    return { result: deepFreeze({ ...body, resultHash: contentHash(body) }), worlds };
}
export type LibrarianSearchInput = Parameters<typeof runLibrarianCatalogSearch>[0];
export const searchLibrarianCatalog = (input: LibrarianSearchInput) => runLibrarianCatalogSearch(input, null).result;
/** Same validated search, retaining its request-local snapshots for Product. */
export const searchLibrarianCatalogWithWorlds = (input: LibrarianSearchInput) => runLibrarianCatalogSearch(input, null);
/** Compile reviewed semantic data once at trusted server startup; requests
 * cannot replace approval hashes or inject their own meaning associations. */
export function createLibrarianCatalogMatcher(configuration: {
    readonly meaningRegistry: unknown;
    readonly acceptedRegistryHashes: readonly string[];
}) {
    const semantics = new LibrarianSemanticIndex(parseAcceptedLibrarianMeaningRegistry(configuration.meaningRegistry, configuration.acceptedRegistryHashes));
    return (input: LibrarianSearchInput) => runLibrarianCatalogSearch(input, semantics).result;
}
