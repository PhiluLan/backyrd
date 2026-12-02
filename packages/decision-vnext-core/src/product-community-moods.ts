import { librarianConcept } from "@backyrd/world-knowledge-core";
import { contentHash, withContentHash } from "./canonical.js";
import { schema, identifier, timestamp } from "./schema.js";
import type { LibrarianRequest, LunaExpression } from "./product-luna-librarian.js";
import { DecisionProductCandidateAssessmentSchema, type DecisionProductCandidateAssessment } from "./product-v1-contracts.js";

/** Guest descriptions are subjective evidence. They never authorize eligibility,
 * a hard condition, an offering, an opening time, or a personal preference. */
export const COMMUNITY_MOOD_POLICY = "backyrd-community-mood-product-fit-v1";
const rowSchema = schema.object({
  spotId: identifier, conceptKey: schema.string({ pattern: /^mood\.[a-z0-9_]+$/, max: 100 }),
  communityScore: schema.number({ min: 0, max: 1 }),
  conceptContributors: schema.number({ integer: true, min: 1 }),
  eligibleContributors: schema.number({ integer: true, min: 3 }), rebuiltAt: timestamp,
});
const rowsSchema = schema.array(rowSchema, { max: 33000 });
// Only governed one-to-one correspondences. In particular loud != lively.
const moodConcepts: Readonly<Record<string, string>> = {
  cozy: "mood.cozy", quiet: "mood.quiet", loud: "mood.loud", relaxed: "mood.relaxed",
  romantic: "mood.romantic", lively: "mood.lively", urban: "mood.urban", elegant: "mood.elegant",
  authentic: "mood.authentic", modern: "mood.modern", rustic: "mood.rustic", playful: "mood.playful",
};
function unconditionalIds(node: LunaExpression): readonly string[] {
  if (node.kind === "FACT") return [node.factId];
  if (node.kind === "ALL") return node.children.flatMap(unconditionalIds);
  // No mood may leak from an unselected alternative or conditional branch.
  return [];
}

const vocabularySchema = schema.array(schema.object({ conceptKey: schema.string({ pattern: /^mood\.[a-z0-9_]+$/, max: 100 }), expression: schema.string({ min: 1, max: 100 }) }), { max: 4000 });
const normalize = (value: string) => value.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
export function communityMoodEvidence(raw: unknown, now: string, vocabulary?: unknown) {
  if (raw === undefined) return { rows: [], vocabulary: undefined, unavailable: false };
  try {
    const parsed = rowsSchema.parse(raw);
    const keys = new Set<string>();
    for (const row of parsed) {
      const key = `${row.spotId}:${row.conceptKey}`;
      if (keys.has(key) || row.conceptContributors > row.eligibleContributors
          || Date.parse(row.rebuiltAt) > Date.parse(now)) throw new Error("community_mood_evidence_invalid");
      keys.add(key);
    }
    const approved = vocabulary === undefined ? undefined : new Map<string, string>();
    if (approved) for (const item of vocabularySchema.parse(vocabulary)) {
      const expression = normalize(item.expression);
      if (approved.has(expression) && approved.get(expression) !== item.conceptKey) throw new Error("community_mood_vocabulary_ambiguous");
      approved.set(expression, item.conceptKey);
    }
    return { rows: parsed, vocabulary: approved, unavailable: false };
  } catch {
    // Optional evidence degrades to neutral; never discard an otherwise useful search.
    return { rows: [], vocabulary: undefined, unavailable: true };
  }
}

export function applyCommunityMoodFit(candidate: DecisionProductCandidateAssessment, meaning: LibrarianRequest,
  evidence: ReturnType<typeof communityMoodEvidence>): DecisionProductCandidateAssessment {
  const ids = new Set(meaning.raw.logic === null ? meaning.facts.map(f => f.id) : unconditionalIds(meaning.logic));
  const requested = new Set(meaning.facts.flatMap(fact => {
    if (!ids.has(fact.id) || !["REQUIRED", "PREFERRED"].includes(fact.modality)
        || !["atmosphere.character", "atmosphere.noise"].includes(fact.key) || fact.value.kind !== "TEXT") return [];
    if (evidence.vocabulary) {
      const approved = evidence.vocabulary.get(normalize(fact.value.text));
      return approved ? [approved] : [];
    }
    // Compatibility with local/older contexts only. Production v8 supplies the
    // governed registry, including Swiss aliases and Admin merges/blocks.
    const concept = librarianConcept(fact.value.text)?.replace(/^world-value:/, "").toLowerCase();
    return concept && moodConcepts[concept] ? [moodConcepts[concept]!] : [];
  }));
  const matched = evidence.rows.filter(row => row.spotId === candidate.candidateId && requested.has(row.conceptKey));
  if (!matched.length && !evidence.unavailable) return candidate;
  const { assessmentHash: _hash, ...body } = candidate;
  const evidenceSourceHash = contentHash({ policy: COMMUNITY_MOOD_POLICY, requested: [...requested].sort(), rows: matched });
  const fit = requested.size ? matched.reduce((sum, row) => sum + row.communityScore, 0) / requested.size : 0;
  return DecisionProductCandidateAssessmentSchema.parse(withContentHash({
    ...body,
    ...(matched.length ? { communityMood: { fit, matchedConcepts: matched.map(row => row.conceptKey).sort(), evidenceSourceHash } } : {}),
    limitations: [...new Set([...body.limitations, ...(evidence.unavailable ? ["COMMUNITY_MOOD_EVIDENCE_UNAVAILABLE"] : [])])].slice(0, 30),
    reasons: matched.length ? [...body.reasons.slice(0, 59), {
      reasonCode: "COMMUNITY_MOOD_FIT", domain: "CONTEXT", sourceHash: evidenceSourceHash,
      statementDe: "Gäste beschreiben diesen Ort mit der von dir gewünschten Atmosphäre. Das sind persönliche Eindrücke.", confirmed: true,
    }] : body.reasons,
  }, "assessmentHash"));
}

const moodTasteConcepts: Readonly<Record<string, string>> = {
  "mood.cozy": "vibe.cozy", "mood.quiet": "vibe.quiet", "mood.relaxed": "vibe.relaxed",
  "mood.lively": "vibe.lively", "mood.romantic": "vibe.romantic", "mood.urban": "vibe.urban",
  "mood.elegant": "vibe.elegant", "mood.authentic": "character.authentic_character", "mood.playful": "vibe.playful",
};
/** Presence at this venue, never a declaration that this user likes it. */
export function communityTasteEvidence(spotId: string, evidence: ReturnType<typeof communityMoodEvidence>) {
  const rows = evidence.rows.filter(row => row.spotId === spotId && row.communityScore >= 0.5 && row.conceptContributors >= 3);
  return { concepts: rows.flatMap(row => moodTasteConcepts[row.conceptKey] ? [moodTasteConcepts[row.conceptKey]!] : []),
    sourceHash: contentHash({ policy: COMMUNITY_MOOD_POLICY, rows }) };
}
