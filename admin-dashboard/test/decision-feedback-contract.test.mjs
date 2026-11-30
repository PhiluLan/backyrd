import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('../../packages/shared/src/decision-feedback.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const { parseDecisionFeedbackHistory, parseDecisionFeedbackPage, feedbackDisplayLines, feedbackInterpretationLines, feedbackCandidateNames, feedbackCandidateDescriptions, feedbackObject } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const fixture = () => ({ decision_id: 'decision-test', created_at: '2026-11-30T10:00:00Z', expires_at: '2026-12-30T10:00:00Z',
  snapshot: { version: 1, query: 'Mit em Zug nach Zug', interpretation: { targetCity: 'Zug' }, meaning: null, candidates: [{ presentation: { name: 'Testcafé', locality: 'Zug' } }] }, feedback: [] });
test('history preserves exact captured query and unknown historical meaning', () => {
  const rows = parseDecisionFeedbackHistory([fixture()]);
  assert.equal(rows[0].snapshot.query, 'Mit em Zug nach Zug');
  assert.deepEqual(feedbackDisplayLines(rows[0].snapshot.meaning), ['Nicht aufgezeichnet']);
  assert.deepEqual(feedbackCandidateNames(rows[0].snapshot.candidates), ['Testcafé · Zug']);
});
test('untrusted history is bounded and validates receipts instead of casting them', () => {
  for (const value of [null, Array(21).fill(fixture()), [{ ...fixture(), snapshot: {} }],
    [{ ...fixture(), feedback: [{ id: 'x', review_status: 'approved' }] }],
    [{ ...fixture(), snapshot: { ...fixture().snapshot, candidates: [{}] } }],
    [{ ...fixture(), created_at: 'yesterday' }]]) assert.throws(() => parseDecisionFeedbackHistory(value));
  const deep = {}; let cursor = deep; for (let i = 0; i < 25; i++) cursor = cursor.child = {};
  assert.throws(() => feedbackObject(deep));
});
test('deterministic display retains negation, modality and subject binding', () => {
  const lines = feedbackDisplayLines({ facts: [{ key: 'food.vegan', modality: 'NOT_REQUIRED', subjectIds: ['group'] }] }).join('\n');
  assert.match(lines, /Nicht erforderlich/); assert.match(lines, /group/);
  assert.match(feedbackDisplayLines({ targetCity: 'Zug' }).join('\n'), /Suchort: Zug/);
  assert.deepEqual(feedbackDisplayLines({ label: 'COFFEE', primaryIntent: 'COFFEE' }), ['label: COFFEE', 'Vorhaben: Kaffee trinken']);
  assert.deepEqual(feedbackInterpretationLines({ targetCity: 'Zug', interpretationHash: 'private-hash', rawTextPersisted: false }), ['Suchort: Zug']);
  const descriptions = feedbackCandidateDescriptions([{ presentation: { name: 'Café', locality: 'Zug' }, tier: 'UNCONFIRMED_FALLBACK', actualAvailability: 'unknown',
    reasons: [{ statement: 'Besuch noch abklären', confirmed: false }] }]);
  assert.deepEqual(descriptions[0].status, ['Noch unbestätigter Vorschlag', 'Öffnungszeit nicht bestätigt']);
  assert.deepEqual(descriptions[0].reasons, ['Nicht bestätigt: Besuch noch abklären']);
});

test('history consent is explicit server state, never inferred from an empty list or a failed consent read', () => {
  assert.equal(parseDecisionFeedbackPage({ history_enabled: false, model_improvement_enabled: true, rows: [] }).historyEnabled, false);
  assert.throws(() => parseDecisionFeedbackPage({ rows: [] }));
  assert.throws(() => parseDecisionFeedbackPage({ history_enabled: false, model_improvement_enabled: false, rows: [fixture()] }));
});
