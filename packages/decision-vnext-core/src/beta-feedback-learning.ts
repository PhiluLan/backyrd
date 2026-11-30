import { buildUnderstandingCasePair } from './nuknuk-understanding-learning.js';
import { NUKNUK_UNDERSTANDING_VERSION } from './nuknuk-understanding.js';
import { schema } from './schema.js';
import { contentHash } from './canonical.js';

const approvedPackage = schema.object({
  query: schema.string({ min: 1, max: 8000, pattern: /\S/u }),
  reference: schema.object({ now: schema.string({ pattern: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/ }), timezone: schema.literal('Europe/Zurich') }),
  target: { parse(v: unknown): unknown { return structuredClone(v); } },
  scenario_group: schema.string({ min: 1, max: 100, pattern: /^[A-Za-z][A-Za-z0-9_.:-]*$/ }),
  semantics_reviewed: schema.literal(true), privacy_reviewed: schema.literal(true),
});
/** Both the Admin write path and final service export use the actual model validator. */
export function validateBetaFeedbackPackage(value: unknown) {
  const parsed = approvedPackage.parse(value);
  if (!Number.isFinite(Date.parse(parsed.reference.now))) throw Error('feedback_reference_invalid');
  const content = { version: NUKNUK_UNDERSTANDING_VERSION, task: 'INTERPRET_REQUEST' as const,
    query: parsed.query, reference: parsed.reference, target: parsed.target, context: null,
    provenance: { kind: 'DEIDENTIFIED_COMMISSIONED_EXAMPLE' as const, reference: parsed.scenario_group },
    trainingPermission: 'APPROVED' as const };
  const pair = buildUnderstandingCasePair(content);
  if (contentHash(parsed.target) !== contentHash(pair.target)) throw Error('feedback_target_requires_canonical_review');
  return { ...parsed, target: pair.target };
}
