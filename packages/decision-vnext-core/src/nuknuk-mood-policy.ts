import { librarianConcept } from "@backyrd/world-knowledge-core";
import type { LunaMeaningOutput, LunaExpression } from "./product-luna-librarian.js";

export const NUKNUK_MOOD_PREFERENCE_POLICY = "backyrd.descriptive-mood-preference@1" as const;
// Ground the existing Product rule in actual descriptive words, independently
// of the requested domain. Never soften an unmentioned generated constraint.
const descriptors: Readonly<Record<string, RegExp>> = {
    cozy: /\b(?:gemütlich\w*|gemuetlich\w*|gm[üu]etlich\w*|cozy|cosy)\b/iu,
    relaxed: /\b(?:entspannt\w*|entspannend\w*|relaxed)\b/iu,
    romantic: /\b(?:romantisch\w*|romantic)\b/iu,
    lively: /\b(?:lebhaft\w*|lively)\b/iu,
    "world-value:SOCIABLE": /\b(?:gesellig\w*|sociable)\b/iu,
    "world-value:ELEGANT": /\b(?:elegant\w*)\b/iu,
    "world-value:CASUAL": /\b(?:lässig\w*|laessig\w*|casual)\b/iu,
    "world-value:CREATIVE": /\b(?:kreativ\w*|creative)\b/iu,
};
const strictOrAmbiguous = /\b(?:muss|müssen|muess\w*|mues\w*|unbedingt|zwingend\w*|ausschliesslich|ausschließlich|nur|brauche\w*|benötig\w*|benoetig\w*|bruuche\w*|erforderlich\w*|entscheidend\w*|voraussetzung\w*|must|required|only|absolutely|doit|obligatoire|nicht|kein\w*|ohne|nöd|nid|never|not|no|sans|pas|wenn|falls|if|unless)\b/iu;
function conjunctive(logic: LunaExpression | null): boolean {
    return logic === null || logic.kind === "FACT" || logic.kind === "ALL" && logic.children.every(conjunctive);
}

/** Enforce the existing descriptive-mood rule at the understanding boundary.
 * Preserve strictness when functional/negative/conditional language or richer
 * logic could change its meaning. No new fact, mood or source value is added.
 * The Bibliothekar itself still obeys every REQUIRED/EXCLUDED typed fact. */
export function normalizeDescriptiveMoodPreferences(query: string, meaning: LunaMeaningOutput): LunaMeaningOutput {
    if (strictOrAmbiguous.test(query) || !conjunctive(meaning.logic) || meaning.weatherConditions.length) return meaning;
    const facts = meaning.facts.map(fact => {
        if (fact.modality !== "REQUIRED" || fact.key !== "atmosphere.character" || !("text" in fact.value)) return fact;
        const concept = librarianConcept(fact.value.text);
        return concept && descriptors[concept]?.test(query) ? {...fact, modality: "PREFERRED" as const} : fact;
    });
    return facts.some((fact, index) => fact !== meaning.facts[index]) ? {...meaning, facts} : meaning;
}
