import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(new URL('../../packages/shared/src/decision-feedback-presentation.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const { decisionFeedbackUnderstanding } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const fact = (id, key, value, modality = 'REQUIRED', subjectIds = []) => ({ id, key, value, modality, subjectIds, basis: 'EXPLICIT' });
const fixture = facts => ({ query: 'Heute Abend gemütlich in Basel ein Bier trinken', interpretation: {
  targetCity: 'Basel', primaryIntent: null, group: { adultPresent: false }, budget: { perPerson: false, amount: null },
}, meaning: { facts, entities: [], extensions: [], bindings: [], weatherConditions: [], uncertainties: [], logic: null } });
test('shows actual drinks and atmosphere instead of misleading empty legacy metadata', () => {
  const snapshot = fixture([fact('a', 'food.drink', { text: 'beer' }), fact('b', 'atmosphere.character', { text: 'cozy' }),
    fact('c', 'time.date', { date: '2026-11-30', operator: 'EQ', timezone: 'Europe/Zurich' })]);
  const result = decisionFeedbackUnderstanding(snapshot);
  assert.equal(result.complete, true);
  assert.deepEqual(result.lines, ['Suchort: Basel', 'Wichtig: Getränke: Bier', 'Wichtig: Atmosphäre: gemütlich', 'Wichtig: Datum: 30.11.2026']);
  assert.doesNotMatch(result.lines.join('\n'), /nicht angegeben|Erwachsene|perPerson|calibrationLabel/);
});
test('missing meaning stays explicitly unavailable and never reconstructs wishes from user text', () => {
  const snapshot = fixture([]); snapshot.meaning = null;
  const result = decisionFeedbackUnderstanding(snapshot);
  assert.equal(result.complete, false);
  assert.match(result.lines.join('\n'), /nicht aufgezeichnet/);
  assert.doesNotMatch(result.lines.join('\n'), /Bier|gemütlich/);
});
test('keeps optional, excluded and unnecessary wishes distinct and bound to actual subjects', () => {
  const snapshot = fixture([fact('a', 'food.diet', { text: 'vegan' }, 'REQUIRED', ['child']),
    fact('b', 'offer.area', { text: 'indoor' }, 'EXCLUDED'), fact('c', 'food.meal', { text: 'meal' }, 'NOT_REQUIRED'),
    fact('d', 'food.drink', { text: 'wine' }, 'PREFERRED')]);
  snapshot.meaning.entities = [{ id: 'child', kind: 'PERSON', label: 'mein Kind', members: [] }];
  const lines = decisionFeedbackUnderstanding(snapshot).lines.join('\n');
  assert.match(lines, /Wichtig: Ernährung: vegan \(für mein Kind\)/);
  assert.match(lines, /Ausgeschlossen: Bereich: drinnen/);
  assert.match(lines, /Nicht erforderlich: Mahlzeit: Essen/);
  assert.match(lines, /Wenn möglich: Getränke: Wein/);
});
test('preserves alternatives, weather branches and co-location instead of inventing simultaneous requirements', () => {
  const snapshot = fixture([fact('a', 'experience.activity', { text: 'Museum' }), fact('b', 'experience.activity', { text: 'Park' })]);
  snapshot.meaning.logic = { kind: 'IF', conditionFactId: 'rain', then: { kind: 'ANY', strength: 'REQUIRED', children: [
    { kind: 'FACT', factId: 'a' }, { kind: 'FACT', factId: 'b' }] }, else: { kind: 'FACT', factId: 'b' } };
  snapshot.meaning.weatherConditions = [{ id: 'rain', role: 'CONDITIONAL', state: 'RAIN', detail: null }];
  snapshot.meaning.bindings = [{ kind: 'SAME_PLACE', factIds: ['a', 'b'] }];
  const lines = decisionFeedbackUnderstanding(snapshot).lines;
  assert.match(lines[1], /Wenn Regen:.*Eine dieser Optionen:.*Museum.* ODER .*Park.*; sonst:.*Park/);
  assert.match(lines[2], /Am selben Ort:.*Museum.*Park/);
  assert.equal(lines.length, 3);
});
test('keeps duration scope and included travel, and numeric bounds', () => {
  const snapshot = fixture([fact('a', 'time.duration', { amount: 90, unit: 'MINUTES', operator: 'LTE', measurementScope: 'AVAILABLE_TOTAL', includes: ['TRAVEL', 'RETURN'] }),
    fact('b', 'time.clock_start', { time: '18:30', operator: 'GTE' })]);
  const lines = decisionFeedbackUnderstanding(snapshot).lines.join('\n');
  assert.match(lines, /höchstens 90 Minuten insgesamt verfügbar, inklusive Anreise, Rückweg/);
  assert.match(lines, /Beginn: mindestens 18:30 Uhr/);
});
