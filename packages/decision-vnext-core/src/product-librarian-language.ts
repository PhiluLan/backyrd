import { contentHash, deepFreeze } from "./canonical.js";
import { LUNA_LIBRARIAN_FACT_KEYS } from "./product-luna-librarian-assets.js";
import type { LibrarianFact, LunaFactKey } from "./product-luna-librarian.js";
export const LIBRARIAN_MATCHING_VERSION = "backyrd.decision-vnext.librarian-matching@77" as const;
import { EXPERIENCE_LANGUAGE_CONCEPTS, EXPERIENCE_LANGUAGE_DATA, EXPERIENCE_QUESTIONS, BOOLEAN_CONCEPTS, librarianConcept, librarianTerm, type ExperienceProperty } from "@backyrd/world-knowledge-core";
export { librarianTerm, librarianConcept, sameLibrarianText, OFFER_CONCEPTS, AREA_CONCEPTS, BOOLEAN_CONCEPTS } from "@backyrd/world-knowledge-core";
/** Suitability is explicit product knowledge, not a venue-type heuristic. */
export const librarianAllAgesSuitability = (property: ExperienceProperty): boolean =>
    property.key === "participation.age_suitability" && property.state === "KNOWN" && typeof property.value === "string"
    && ["alle altersgruppen", "all ages", "tous ages", "tous âges"].includes(librarianTerm(property.value));
/** Known celebration goals share activity evidence without changing the model's
 * family, polarity or scope. A birthday mentioned only as context stays context;
 * arbitrary outcomes, themes and free prose never enter this bridge. */
const celebrationFamilies = ["experience.activity", "offer.kind", "experience.outcome"] as const;
export function librarianCelebrationConcept(fact: {readonly key: string; readonly value: unknown}): string | null {
    if (!(celebrationFamilies as readonly string[]).includes(fact.key)
        || !fact.value || typeof fact.value !== "object" || !("text" in fact.value)
        || typeof fact.value.text !== "string") return null;
    const concept = librarianConcept(fact.value.text);
    return ["party", "birthday_party", "children_birthday"].includes(concept ?? "") ? concept : null;
}
export function librarianFactStrategy(fact: {readonly key: LunaFactKey; readonly value: unknown}): LibrarianFamilyStrategy {
    return librarianCelebrationConcept(fact) ? "STRUCTURED" : LIBRARIAN_FAMILY_STRATEGIES[fact.key];
}
/** One visit-purpose policy for choosing an offer and ranking a venue. Uses
 * active typed duties, not the source sentence or unselected alternatives. */
export function librarianVisitPurpose(facts: readonly LibrarianFact[]): "COFFEE" | "DRINKS" | "GASTRONOMY" | null {
    const duties = facts.filter(f => f.modality === "REQUIRED");
    const foodConcepts = new Set(["pizzeria", "meal", "lunch", "dinner", "breakfast", "brunch", "snacks", "aperitif", "drinks", "coffee"]);
    const foodKeys = ["experience.activity", "offer.kind", "food.meal", "food.drink", "food.dish"];
    const consumption = duties.filter(f => foodKeys.includes(f.key));
    const otherCore = duties.some(f => ["experience.activity", "offer.kind", "condition.children"].includes(f.key)
        && (f.value.kind !== "TEXT" || !foodConcepts.has(librarianConcept(f.value.text) ?? "")))
        || duties.some(f => ["offer.feature", "offer.facility"].includes(f.key) && f.value.kind === "TEXT" && librarianConcept(f.value.text) === "playground")
        || duties.some(f => f.key === "experience.outcome" && librarianCelebrationConcept(f));
    if (!consumption.length || otherCore) return null;
    const coffee = consumption.some(f => f.value.kind === "TEXT" && librarianConcept(f.value.text) === "coffee")
        && consumption.every(f => f.value.kind === "TEXT" && (librarianConcept(f.value.text) === "coffee"
            || f.key === "food.dish" && ["world-value:CAKE", "world-value:BAKED_GOODS"].includes(librarianConcept(f.value.text) ?? "")));
    if (coffee) return "COFFEE";
    const barDrinks = new Set(["world-value:BEER", "world-value:CRAFT_BEER", "world-value:WINE", "world-value:NATURAL_WINE", "world-value:COCKTAILS", "world-value:SPIRITS"]);
    const drinks = consumption.some(f => f.value.kind === "TEXT" && (f.key === "food.drink" && barDrinks.has(librarianConcept(f.value.text) ?? "")
            || ["drinks", "aperitif"].includes(librarianConcept(f.value.text) ?? "")))
        && consumption.every(f => f.value.kind === "TEXT" && (f.key === "food.drink" || ["drinks", "aperitif"].includes(librarianConcept(f.value.text) ?? "")));
    return drinks ? "DRINKS" : "GASTRONOMY";
}
/** Additional compatible evidence fields, never replacements for the original
 * field. Value meaning, scope, conditions and authority are checked separately. */
export const LIBRARIAN_PROPERTY_SOURCE_ALIASES: Readonly<Partial<Record<LunaFactKey, readonly string[]>>> = deepFreeze({
    "atmosphere.conversation": ["atmosphere.character"],
    "participation.entry_mode": ["participation.booking"],
    "participation.expertise": ["sport.level"],
    "participation.requirement": ["stay.minimum_nights"],
    "participation.permission": ["participation.audience"],
    "experience.activity": ["food.drink"],
    "food.drink": ["experience.activity"],
    "experience.character": ["atmosphere.character"],
    "offer.facility": ["offer.feature", ...Object.keys(EXPERIENCE_LANGUAGE_DATA.booleanConcepts)],
    "offer.kind": ["stay.room_type"],
    "offer.area": ["location.setting"],
    "participation.accessibility": ["amenity.step_free", "amenity.stroller"],
    "offer.feature": ["atmosphere.music", "experience.activity", ...Object.keys(EXPERIENCE_LANGUAGE_DATA.booleanConcepts)],
    "atmosphere.music": ["experience.activity"],
    "condition.children": ["experience.activity"],
    "food.meal": ["food.meal_extent"],
    "food.option": ["food.meal_extent", "food.diet"],
    "food.diet": ["food.option"],
    "offer.weather_suitability": ["location.setting", "condition.weather_protection"],
});
export const librarianPropertySourceKeys = (family: LunaFactKey, acceptedSemanticKeys: readonly string[] = []): readonly string[] =>
    [...new Set([family, ...(LIBRARIAN_PROPERTY_SOURCE_ALIASES[family] ?? []), ...acceptedSemanticKeys])].sort();
export function librarianExternalConsumptionKind(fact: LibrarianFact): "FOOD" | "DRINK" | null {
    if (fact.key !== "participation.permission" || fact.value.kind !== "TEXT") return null;
    const concept = librarianConcept(fact.value.text);
    return concept === "own_food" ? "FOOD" : concept === "own_drinks" ? "DRINK" : null;
}
/** Known facility concepts may be expressed as a kind, activity or feature.
 * Preserve the original fact/family/modality; only its evidence vocabulary is
 * shared. This is bounded by the canonical boolean catalogue, not free prose. */
export const LIBRARIAN_FACILITY_REQUEST_FAMILIES = Object.freeze(["offer.kind", "experience.activity", "offer.facility", "offer.feature"]);
export function librarianFacilityConcept(fact: LibrarianFact): string | null {
    if (fact.value.kind !== "TEXT" || !LIBRARIAN_FACILITY_REQUEST_FAMILIES.includes(fact.key)) return null;
    const concept = librarianConcept(fact.value.text);
    return concept && (Object.values(BOOLEAN_CONCEPTS).includes(concept) || concept === "wifi") ? concept : null;
}
/** A meal/snack extent may be expressed as the consumption activity or its
 * catering field. Only these exact concepts share this evidence source. */
export const LIBRARIAN_MEAL_EXTENT_REQUEST_FAMILIES = Object.freeze(["experience.activity", "offer.kind", "food.meal", "food.option"]);
export function librarianMealExtentConcept(fact: LibrarianFact): string | null {
    if (fact.value.kind !== "TEXT" || !LIBRARIAN_MEAL_EXTENT_REQUEST_FAMILIES.includes(fact.key)) return null;
    const concept = librarianConcept(fact.value.text);
    return concept === "meal" || concept === "snacks" ? concept : null;
}
export function librarianFactPropertySourceKeys(fact: LibrarianFact, acceptedSemanticKeys: readonly string[] = []): readonly string[] {
    const facility = librarianFacilityConcept(fact);
    return [...new Set([...librarianPropertySourceKeys(fact.key, acceptedSemanticKeys),
        ...(librarianCelebrationConcept(fact) ? ["experience.activity"] : []),
        ...(fact.key === "participation.permission" && fact.value.kind === "TEXT"
            && ["dogs_allowed", "dogs_not_allowed"].includes(librarianConcept(fact.value.text) ?? "") ? ["rule.pet_access"] : []),
        ...(librarianMealExtentConcept(fact) ? ["food.meal_extent"] : []),
        ...(fact.value.kind === "TEXT" && librarianConcept(fact.value.text) === "children_activity"
            && ["condition.children", "experience.activity", "offer.kind"].includes(fact.key) ? ["participation.age_suitability"] : []),
        ...(facility ? ["offer.facility", "offer.feature", ...Object.entries(BOOLEAN_CONCEPTS).filter(([,concept]) => concept === facility).map(([key]) => key)] : [])])].sort();
}
const inputOnly = new Set<string>(["people.identity", "people.relationship", "people.role", "people.age", "people.age_bounds", "people.count", "people.pet", "people.mobility_aid", "people.experience", "people.capability", "people.participation", "budget.scope", "budget.coverage", "budget.cost_treatment", "budget.flexibility", "time.original", "time.reference", "time.relation", "time.timezone", "time.duration_quality", "location.return", "location.transport_after_visit", "ranking.requested_evidence"]);
const temporal = new Set<string>(["time.date", "time.date_start", "time.date_end", "time.clock", "time.clock_start", "time.clock_end", "time.clock_bounds", "time.day_phase", "time.weekday"]);
export type LibrarianFamilyStrategy = "CONTEXT" | "TEMPORAL" | "PRICE" | "LOCATION" | "STRUCTURED" | "SCOPED_PROPERTY" | "BOOKING" | "QUALITATIVE_PRICE" | "TAKEAWAY" | "UNSUPPORTED";
const propertyKeys = new Set(EXPERIENCE_QUESTIONS.map(question => question.key));
const structuredKeys = new Set(["experience.activity", "offer.kind", "food.meal", "offer.area", "offer.facility", "offer.feature", "participation.accessibility", "time.duration", "route.length", "offer.capacity", "people.count"]);
function familyStrategy(key: LunaFactKey): LibrarianFamilyStrategy {
    if (inputOnly.has(key)) return "CONTEXT";
    if (temporal.has(key)) return "TEMPORAL";
    if (["budget.maximum", "budget.target", "budget.amount"].includes(key)) return "PRICE";
    if (["location.destination", "location.country", "location.area", "location.proximity", "location.distance"].includes(key)) return "LOCATION";
    if (["participation.booking", "participation.entry_mode"].includes(key)) return "BOOKING";
    if (key === "food.delivery") return "TAKEAWAY";
    if (key === "budget.qualitative") return "QUALITATIVE_PRICE";
    if (structuredKeys.has(key)) return "STRUCTURED";
    // A valid request field is not automatically an implemented capability.
    // Only fields with actual canonical evidence sources use property matching.
    return librarianPropertySourceKeys(key).some(source => propertyKeys.has(source)) ? "SCOPED_PROPERTY" : "UNSUPPORTED";
}
/** Every frozen family is explicitly carried into evaluation. Missing spot
 * support produces UNKNOWN, never a replacement family or silent omission. */
export const LIBRARIAN_FAMILY_STRATEGIES: Readonly<Record<LunaFactKey, LibrarianFamilyStrategy>> = Object.freeze(Object.fromEntries(Object.values(LUNA_LIBRARIAN_FACT_KEYS).flat().map(key => [key, familyStrategy(key)])) as Record<LunaFactKey, LibrarianFamilyStrategy>);

/** Only an explicit preference may affect ordering without blocking admission.
 * Field families never override the modality supplied by the meaning plan. */
export const librarianRankingPreference = (modality: string): boolean => modality === "PREFERRED";

/** Shared admission invariant, checked again when building Product assessments.
 * Context and NOT_REQUIRED are not duties; unsupported duties stay UNKNOWN. */
export function librarianMandatoryEvidenceSatisfied(facts: readonly {
    readonly modality: string; readonly state: string;
}[]): boolean {
    return facts.filter(f => f.modality === "REQUIRED" || f.modality === "EXCLUDED")
        .every(f => f.state === "MET");
}

export const LIBRARIAN_LANGUAGE = deepFreeze({ version: LIBRARIAN_MATCHING_VERSION, concepts: EXPERIENCE_LANGUAGE_CONCEPTS,
    hash: contentHash({version: LIBRARIAN_MATCHING_VERSION, experienceLanguage: EXPERIENCE_LANGUAGE_DATA, propertySourceAliases: LIBRARIAN_PROPERTY_SOURCE_ALIASES, facilityRequestFamilies: LIBRARIAN_FACILITY_REQUEST_FAMILIES, mealExtentRequestFamilies: LIBRARIAN_MEAL_EXTENT_REQUEST_FAMILIES, celebrationFamilies, strategies: LIBRARIAN_FAMILY_STRATEGIES}) });

// Ranking and evaluation use one version authority. New evaluator versions must
// never silently fall back to the unrelated legacy situation-only filter.
export const PRODUCT_LIBRARIAN_EVALUATOR_VERSION = "decision-vnext-librarian-evaluator@29" as const;
export const PRODUCT_EVENT_LIBRARIAN_EVALUATOR_VERSION = "decision-vnext-librarian-evaluator@30" as const;
export const LIBRARIAN_EVALUATOR_VERSIONS: readonly string[] = Object.freeze([
    ...[1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(version => `decision-vnext-librarian-evaluator@${version}`),
    "decision-vnext-librarian-evaluator@15", "decision-vnext-librarian-evaluator@16",
    "decision-vnext-librarian-evaluator@17", "decision-vnext-librarian-evaluator@18",
    "decision-vnext-librarian-evaluator@19", "decision-vnext-librarian-evaluator@20",
    "decision-vnext-librarian-evaluator@21", "decision-vnext-librarian-evaluator@22",
    "decision-vnext-librarian-evaluator@23", "decision-vnext-librarian-evaluator@24",
    "decision-vnext-librarian-evaluator@25", "decision-vnext-librarian-evaluator@26",
    "decision-vnext-librarian-evaluator@27", "decision-vnext-librarian-evaluator@28",
    PRODUCT_LIBRARIAN_EVALUATOR_VERSION, PRODUCT_EVENT_LIBRARIAN_EVALUATOR_VERSION,
]);
