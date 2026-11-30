import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildNuknukR10SearchRequest } from '../dist/nuknuk-r10-profile.js';
import { buildNuknukCompactSearchRequest } from '../dist/nuknuk-understanding.js';
import { selectProductNuknuk } from '../dist/product-nuknuk-provider.js';

test('R10 routing preserves the existing audience and keeps untrained dialogue updates on Luna', () => {
  const base = { provider: 'nuknuk-personal', actorUserId: 'tester', personalUserId: 'tester', searchProfile: 'r10', query: 'Ein Café in Zug.' };
  assert.equal(selectProductNuknuk(base), true);
  assert.equal(selectProductNuknuk({ ...base, actorUserId: 'other' }), false);
  assert.equal(selectProductNuknuk({ ...base, provider: 'luna' }), false);
  assert.equal(selectProductNuknuk({ ...base, provider: 'nuknuk', actorUserId: 'other' }), true);
  for (const query of ['Ein Café in Zug. Ergänzung: Lieber morgen.', 'Ein Café.\nRückfrage: Wann möchtest du gehen?\nAntwort: Morgen.']) {
    assert.equal(selectProductNuknuk({ ...base, query }), false);
    assert.equal(selectProductNuknuk({ ...base, query, searchProfile: undefined }), true);
  }
});

test('R10 profile reproduces the accepted Mac system prompt while using the current schema', () => {
  const input = { query: 'Ich hätte Lust auf Pizza in Zürich.', reference: { now: '2026-11-29T11:00:00Z', timezone: 'Europe/Zurich' } };
  const prompt = buildNuknukR10SearchRequest(input);
  assert.equal(createHash('sha256').update(prompt.instructions).digest('hex'), '45665ea4c90167dd6331443544179169581e4fe1329b59c0b2b5753c32e294f5');
  assert.deepEqual(prompt.outputSchema, buildNuknukCompactSearchRequest(input).outputSchema);
  assert.equal(prompt.input, JSON.stringify({ request: input.query }));
  assert.equal(prompt.identity.profile, 'nuknuk.r10-compact-search@1');
});

test('R10 compatibility never freezes the clock or discards current source-bound constraints', () => {
  const query = 'Ich möchte morgen in Zug etwas für maximal CHF 40 pro Person unternehmen, aber nicht schwimmen.';
  const input = { query, reference: { now: '2034-03-28T23:20:00Z', timezone: 'Europe/Zurich' } };
  const prompt = buildNuknukR10SearchRequest(input);
  assert.ok(prompt.instructions.includes(input.reference.now));
  assert.ok(!prompt.instructions.includes('2026-11-29T11:00:00Z'));
  assert.ok(prompt.instructions.includes('ORIGINALGEBUNDENE GELDGRENZE:'));
  assert.ok(prompt.instructions.includes('ORIGINALGEBUNDENE AKTIVITÄTSABLEHNUNGEN:'));
  assert.notEqual(prompt.identity.promptHash, buildNuknukR10SearchRequest({ ...input, reference: { ...input.reference, now: '2034-03-29T23:20:00Z' } }).identity.promptHash);
});
