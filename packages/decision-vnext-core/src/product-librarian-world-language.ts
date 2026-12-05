import { SPOT_GROUPS, SPOT_TYPE_CATALOG, OFFER_CATALOG, OFFER_CONCEPTS, spotTypeSupports, experienceActivitySupports, PLACE_TYPE_AUTHORING_OPTIONS, librarianTerm, emptyExperienceConditions, WORLD_OFFER_CONCEPTS, WORLD_VALUE_LABELS, librarianConcept, sameLibrarianText, type AtmosphereContext, type ExperienceConditions } from "@backyrd/world-knowledge-core";
import { contentHash, deepFreeze } from "./canonical.js";
import { librarianFacilityConcept } from "./product-librarian-language.js";
import type { LibrarianFact } from "./product-luna-librarian.js";
import type { ProductWorldView } from "./product-world-resolver-binding.js";
import { librarianConditions, type MatchTruth, type VisitWindow } from "./product-librarian-time.js";
export const LIBRARIAN_WORLD_LANGUAGE_VERSION = "backyrd.decision-vnext.world-language@11" as const;
export type LegacyLanguageAssessment = {
    readonly state: MatchTruth;
    readonly reason: string;
    readonly hashes: readonly string[];
};
const beverageTokens = ["BEER", "CRAFT_BEER", "WINE", "NATURAL_WINE", "COCKTAILS", "NON_ALCOHOLIC_DRINKS", "COFFEE", "TEA", "SPIRITS"];
/** Positive beverage discovery at the whole venue. Callers must establish an
 * independent beverage visit; this does not identify an offer, area or price. */
export function assessLibrarianVenueBeverage(fact: LibrarianFact, world: ProductWorldView): LegacyLanguageAssessment | null {
    if (fact.key !== "food.drink" || fact.value.kind !== "TEXT" || !["REQUIRED", "PREFERRED"].includes(fact.modality)) return null;
    const value = fact.value.text;
    const rows = world.facts.filter(row => row.key === "offering.groups" && row.freshness === "CURRENT"
        && row.trust === "VERIFIED" && row.resolution === "KNOWN_VALUE" && row.authorizedUseCases?.includes("DISCOVERY")
        && Array.isArray(row.value) && row.value.some(token => typeof token === "string" && beverageTokens.includes(token)
            && sameLibrarianText(WORLD_VALUE_LABELS[token] ?? token, value)));
    if (!rows.length) return null;
    return {state: "MET", reason: "VERIFIED_VENUE_BEVERAGE_PRESENCE", hashes: [...rows.map(row => row.entryHash),
        contentHash({version: LIBRARIAN_WORLD_LANGUAGE_VERSION, source: "offering.groups", scope: "SPOT_BEVERAGE", value})].sort()};
}
/** Exact labels and tokens from the same taxonomy used by Admin and Owner.
 * This reads structured Luna values, never source prose or venue names. */
const placeTypesByTerm = new Map(PLACE_TYPE_AUTHORING_OPTIONS.filter(option => option.state === "CANONICAL").flatMap(option =>
    [option.label, option.value, option.value.replaceAll("_", " "), ...(SPOT_TYPE_CATALOG.find(t=>t.kind===option.value)?.aliases??[])].map(label => [librarianTerm(label), option.value] as const)));
const venueGroupsByTerm = new Map(SPOT_GROUPS.filter(group => group.id !== "OTHER").flatMap(group =>
    [group.id,group.label].map(label => [librarianTerm(label),group.id] as const)));
venueGroupsByTerm.set("accommodation","STAY");
venueGroupsByTerm.set("unterkunft","STAY");
venueGroupsByTerm.set("unterkünfte","STAY");
/** Broad venue requests use the same category taxonomy as authoring. They do
 * not establish a particular service, room, admission rule or bookable night. */
export function requestedLibrarianVenueGroup(fact: LibrarianFact): string | null {
    return fact.key === "offer.kind" && fact.value.kind === "TEXT" && librarianConcept(fact.value.text) === null
        ? venueGroupsByTerm.get(librarianTerm(fact.value.text)) ?? null : null;
}
export function assessLibrarianVenueGroup(fact: LibrarianFact, world: ProductWorldView): LegacyLanguageAssessment | null {
    const group=requestedLibrarianVenueGroup(fact);
    if (!group) return null;
    const rows=world.facts.filter(row=>row.freshness === "CURRENT" && row.trust === "VERIFIED" && row.resolution === "KNOWN_VALUE"
        && row.authorizedUseCases?.includes(fact.modality === "EXCLUDED" ? "HARD_CONSTRAINTS" : "DISCOVERY")
        && (row.key === "classification.primary_category" && row.value === group
            || row.key === "classification.place_types" && Array.isArray(row.value)
                && row.value.some(type=>SPOT_TYPE_CATALOG.some(entry=>entry.kind === type && entry.group === group))));
    return {state:rows.length ? fact.modality === "EXCLUDED" ? "FAILED" : "MET" : "UNKNOWN",
        reason:rows.length ? "VERIFIED_VENUE_CATEGORY" : "REQUESTED_VENUE_CATEGORY_NOT_PROVEN",hashes:rows.map(row=>row.entryHash)};
}
/** A primary-purpose signal for every canonical domain, not just gastronomy.
 * Multiple independent goals must agree on a group; mixed visits keep their
 * existing scope/ranking rather than inventing a dominant activity. */
export function librarianPrimaryPurposeGroups(facts: readonly LibrarianFact[]): readonly string[] {
    const goals=facts.filter(f=>f.modality === "REQUIRED" && ["experience.activity","offer.kind","food.meal","food.drink","condition.children"].includes(f.key));
    if (!goals.length) return [];
    let common: Set<string> | null=null;
    for (const fact of goals) {
        if (fact.value.kind !== "TEXT") return [];
        const venueGroup=requestedLibrarianVenueGroup(fact), place=requestedLibrarianPlaceType(fact), concept=librarianConcept(fact.value.text);
        const groups=venueGroup ? [venueGroup] : place ? SPOT_TYPE_CATALOG.filter(type=>type.kind===place).map(type=>type.group)
            : concept ? OFFER_CATALOG.filter(offer=>(OFFER_CONCEPTS[offer.kind]??[]).includes(concept)).map(offer=>offer.group) : [];
        if (!groups.length) return [];
        common=common === null ? new Set<string>(groups) : new Set<string>(groups.filter(group=>common!.has(group)));
    }
    return [...(common??[])].sort();
}
// One-way category inclusion. A subtype proves its parent, never the reverse.
const placeTypeChildren: Readonly<Record<string,readonly string[]>> = deepFreeze(Object.fromEntries(SPOT_TYPE_CATALOG.map(t=>[t.kind,SPOT_TYPE_CATALOG.filter(actual=>spotTypeSupports(actual.kind,t.kind)).map(actual=>actual.kind)])));
export const LIBRARIAN_PLACE_TYPE_LANGUAGE = deepFreeze({
    labels: PLACE_TYPE_AUTHORING_OPTIONS.filter(option => option.state === "CANONICAL").map(option => ({ value: option.value, label: option.label })),
    children: placeTypeChildren,
});
export function requestedLibrarianPlaceType(fact: LibrarianFact): string | null {
    if (fact.value.kind !== "TEXT" || !["offer.kind", "experience.activity"].includes(fact.key)) return null;
    const direct = placeTypesByTerm.get(librarianTerm(fact.value.text));
    if (direct) return direct;
    if (["public_park", "öffentliche grünanlage", "öffentlicher park"].includes(librarianTerm(fact.value.text))) return "PARK";
    const concept = librarianConcept(fact.value.text);
    return concept && ["restaurant", "bar", "zoo", "museum"].includes(concept) ? concept.toUpperCase() : null;
}
/** Finding a verified venue type is the authorized DISCOVERY use case, even
 * when the user requires that type. It never proves admission, prices or law.
 * Hard exclusions retain their separate authorization.
 * Classification is venue evidence, not proof of a drink, meal, facility or
 * service schedule. Missing positive labels cannot establish absence. */
export function assessLibrarianPlaceType(fact: LibrarianFact, world: ProductWorldView): LegacyLanguageAssessment | null {
    const desired = requestedLibrarianPlaceType(fact);
    if (!desired) return null;
    const row = world.facts.find(row => row.key === "classification.place_types");
    const supported = row && row.freshness === "CURRENT" && row.trust === "VERIFIED" && row.resolution === "KNOWN_VALUE"
        && Array.isArray(row.value) && row.value.some(token => typeof token === "string" && (placeTypeChildren[desired] ?? [desired]).includes(token));
    if (!supported || !row) return { state: "UNKNOWN", reason: "REQUESTED_SPOT_TYPE_NOT_PROVEN", hashes: [] };
    const hashes = [row.entryHash, contentHash({ version: LIBRARIAN_WORLD_LANGUAGE_VERSION, desired, types: row.value })];
    const authorized = row.authorizedUseCases?.includes(fact.modality === "EXCLUDED" ? "HARD_CONSTRAINTS" : "DISCOVERY") === true;
    if (!authorized) return { state: "UNKNOWN", reason: "SPOT_TYPE_USE_NOT_AUTHORIZED", hashes };
    return { state: fact.modality === "EXCLUDED" ? "FAILED" : "MET", reason: fact.modality === "EXCLUDED" ? "EXCLUDED_SPOT_TYPE_PRESENT" : "VERIFIED_SPOT_TYPE", hashes };
}
const amenityConcepts: Readonly<Record<string, string>> = { TOILET: "toilet", HIGH_CHAIR: "high_chair", CHANGING_TABLE: "changing_table", PARKING: "parking", WIFI:"wifi", PLAY_AREA: "playground", COVERED_OUTDOOR: "covered", TERRACE: "terrace", STROLLER_SPACE: "stroller" };
const days = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
/** Translation of typed, validated World values only. No source prose, venue
 * names, inferred areas, fabricated offerings or changed authorization. */
export function assessLegacyLibrarianFact(fact: LibrarianFact, world: ProductWorldView, visit: VisitWindow): LegacyLanguageAssessment {
    const placeType = librarianFacilityConcept(fact) ? null : assessLibrarianPlaceType(fact, world);
    if (placeType) return placeType;
    const unknown = (reason = "LEGACY_FAMILY_OR_VALUE_UNPROVEN", hashes: readonly string[] = []): LegacyLanguageAssessment => ({ state: "UNKNOWN", reason, hashes });
    if (fact.value.kind !== "TEXT")
        return unknown();
    const value = fact.value.text, concept = librarianConcept(value);
    const evidence: {
        hashes: readonly string[];
        hard: boolean;
        discovery: boolean;
        conditions: MatchTruth;
    }[] = [];
    const add = (row: ProductWorldView["facts"][number], data: unknown, condition: MatchTruth = "MET") => {
        if (row.freshness !== "CURRENT" || row.trust !== "VERIFIED" || row.resolution !== "KNOWN_VALUE" && row.resolution !== "KNOWN_TRUE")
            return;
        evidence.push({ hashes: [row.entryHash, contentHash({ version: LIBRARIAN_WORLD_LANGUAGE_VERSION, data })], hard: row.authorizedUseCases?.includes("HARD_CONSTRAINTS") === true, discovery: row.authorizedUseCases?.includes("DISCOVERY") === true, conditions: condition });
    };
    for (const row of world.facts) {
        if (row.key === "classification.place_types" && fact.key === "experience.activity" && concept
            && Array.isArray(row.value) && row.value.includes("ZOO") && experienceActivitySupports("zoo", concept))
            add(row, { key: row.key, token: "ZOO", activityRelation: { offered: "zoo", requested: concept }, scope: "SPOT_TYPE_DISCOVERY" });
        if (row.key === "amenity.features" && Array.isArray(row.value) && concept && librarianFacilityConcept(fact))
            for (const token of row.value)
                if (typeof token === "string" && amenityConcepts[token] === concept)
                    add(row, { key: row.key, token, scope: "SPOT" });
        if (row.key === "accessibility.step_free_entrance" && row.value === true && concept === "step_free" && ["offer.feature", "participation.accessibility"].includes(fact.key))
            add(row, { key: row.key, value: true, scope: "SPOT_ENTRANCE" });
        if (row.key === "offering.groups" && Array.isArray(row.value))
            for (const token of row.value) {
                if (typeof token !== "string")
                    continue;
                if (["experience.activity", "offer.kind"].includes(fact.key) && concept && (WORLD_OFFER_CONCEPTS[token] ?? []).includes(concept))
                    add(row, { key: row.key, token, concept, scope: "SPOT" });
                if (fact.key === "food.drink" && beverageTokens.includes(token) && sameLibrarianText(WORLD_VALUE_LABELS[token] ?? token, value))
                    add(row, { key: row.key, token, scope: "SPOT" });
            }
        if (row.key === "offering.onsite" && Array.isArray(row.value))
            for (const raw of row.value) {
                const entry = raw as {
                    kind: string;
                    relationship: string;
                    area: string | null;
                };
                const concepts: Readonly<Record<string, readonly string[]>> = { FULL_MEALS: ["meal"], SNACKS: ["snacks"], DRINKS: ["drinks"], CAFE: ["coffee"], BAR: ["bar"], RESTAURANT: ["restaurant"] };
                // Embedded facilities never become the whole visit or an independent offer.
                if (concept && (concepts[entry.kind] ?? []).includes(concept) && (fact.key === "offer.facility" || entry.relationship === "PART_OF_SPOT" && entry.area === null && ["offer.kind", "experience.activity"].includes(fact.key)))
                    add(row, { key: row.key, entry, scope: fact.key === "offer.facility" ? "FACILITY" : "SPOT" });
            }
        if (["food.cuisine", "food.dish", "food.diet"].includes(fact.key) && Array.isArray(row.value))
            for (const token of row.value) {
                if (typeof token !== "string")
                    continue;
                const direct = row.key === "offering.cuisines" && fact.key === "food.cuisine" || row.key === "offering.food_specialities" && fact.key === "food.dish";
                const dietary = fact.key === "food.diet" && ["offering.cuisines", "offering.food_specialities"].includes(row.key) && ["VEGAN", "VEGETARIAN", "VEGAN_DISHES", "VEGETARIAN_DISHES"].includes(token);
                if ((direct || dietary) && sameLibrarianText(WORLD_VALUE_LABELS[token] ?? token, value))
                    add(row, { key: row.key, token, scope: "SPOT" });
            }
        if (row.key === "context.atmosphere" && fact.key === "atmosphere.character" && Array.isArray(row.value))
            for (const raw of row.value) {
                const entry = raw as AtmosphereContext;
                if (!sameLibrarianText(WORLD_VALUE_LABELS[entry.atmosphere] ?? entry.atmosphere, value))
                    continue;
                const c = entry.conditions;
                // Rich legacy conditions remain unresolved instead of being discarded.
                const unsupported = !!(c.area || c.occasion || c.groupSize || c.ageContext || c.accompaniment || c.eventMode) || row.validFrom === undefined || row.validUntil === undefined;
                const condition: ExperienceConditions = { ...emptyExperienceConditions(), weekdays: c.days.map(d => days.indexOf(d) + 1), dayparts: c.dayparts, validFrom: row.validFrom?.slice(0, 10) ?? null, validUntil: row.validUntil?.slice(0, 10) ?? null };
                add(row, { key: row.key, entry, scope: c.area ? "NAMED_AREA" : "SPOT" }, unsupported ? "UNKNOWN" : librarianConditions(condition, visit));
            }

    }
    const active = evidence.filter(e => e.conditions !== "FAILED");
    const hashes = [...new Set(active.flatMap(e => e.hashes))].sort();
    if (!active.length)
        return unknown();
    if (fact.modality === "EXCLUDED")
        return unknown("LEGACY_PRESENCE_HAS_NO_MATCHED_VISIT_SCOPE", hashes);
    const preferred = fact.modality === "PREFERRED";
    if (active.some(e => e.conditions === "MET" && (preferred ? e.discovery : e.hard)))
        return { state: "MET", reason: "LEGACY_TYPED_PRESENCE_CONFIRMED", hashes };
    // Positive venue parking/WiFi presence is an authorized discovery attribute,
    // like venue type, not a legal/admission or accessibility guarantee.
    if (["parking","wifi"].includes(librarianFacilityConcept(fact) ?? "") && active.some(e=>e.conditions === "MET" && e.discovery))
        return {state:"MET",reason:"VERIFIED_VENUE_AMENITY_PRESENCE",hashes};
    if (active.some(e => e.conditions === "MET" && e.discovery))
        return unknown("LEGACY_TYPED_DISCOVERY_SUPPORT", hashes);
    return unknown(active.some(e => e.conditions !== "MET") ? "LEGACY_CONDITIONS_OR_AREA_UNRESOLVED" : "LEGACY_SOURCE_USE_NOT_AUTHORIZED", hashes);
}

/** Canonical boolean access facts, including negative evidence. Generic
 * wheelchair access is not equivalent to one accessible seat or terrace. */
export function assessLibrarianAccessibility(fact: LibrarianFact, world: ProductWorldView): LegacyLanguageAssessment | null {
    if (fact.key !== "participation.accessibility" || fact.value.kind !== "TEXT") return null;
    const term = librarianTerm(fact.value.text);
    const specific = new Map([
        ["stufenlos", "accessibility.step_free_entrance"], ["stufenfrei", "accessibility.step_free_entrance"], ["step_free", "accessibility.step_free_entrance"],
        ["rollstuhlgängiges WC", "accessibility.accessible_toilet"], ["rollstuhlgerechtes WC", "accessibility.accessible_toilet"], ["accessible_toilet", "accessibility.accessible_toilet"],
    ].map(([label, key]) => [librarianTerm(label!), key!]));
    const key = specific.get(term);
    const generic = ["rollstuhlgängig", "rollstuhlgerecht", "barrierefrei", "wheelchair", "wheelchair_accessible"].some(label => librarianTerm(label) === term);
    if (!key && !generic) return null;
    const rows = world.facts.filter(row => row.freshness === "CURRENT" && row.trust === "VERIFIED"
        && ["KNOWN_TRUE", "KNOWN_FALSE"].includes(row.resolution) && typeof row.value === "boolean"
        && row.authorizedUseCases?.includes("HARD_CONSTRAINTS") && row.authorizedUseCases.includes("ACCESSIBILITY") && (key ? row.key === key : row.key.startsWith("accessibility.")));
    const value = (name: string) => rows.find(row => row.key === name)?.value;
    let state: MatchTruth = "UNKNOWN";
    if (key && rows.length) state = rows[0]!.value === true ? "MET" : "FAILED";
    if (generic) {
        const inside = value("accessibility.accessible_indoor"), outside = value("accessibility.accessible_outdoor");
        const seats = value("accessibility.accessible_seating"), entrance = value("accessibility.step_free_entrance"), paths = value("accessibility.wheelchair_paths");
        if (inside === false && outside === false || seats === false) state = "FAILED";
        else if ((inside === true || outside === true) && seats === true && entrance === true && paths === true) state = "MET";
    }
    if (fact.modality === "EXCLUDED") state = state === "MET" ? "FAILED" : state === "FAILED" ? "MET" : "UNKNOWN";
    return { state, reason: generic ? "DOCUMENTED_WHEELCHAIR_ACCESS_DETAILS" : "DOCUMENTED_ACCESS_REQUIREMENT", hashes: rows.map(row => row.entryHash) };
}
