import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBetaFeedbackPackage } from '../dist/beta-feedback-learning.js';
import { draftUnderstandingDataset } from '../../../scripts/decision-diagnostics/nuknuk-understanding-cases.mjs';
import { betaFeedbackDataset, betaFeedbackReceipt, verifyBetaFeedbackBundle } from '../../../scripts/decision-diagnostics/nuknuk-beta-feedback-export.mjs';
import { contentHash } from '../dist/canonical.js';
import { exportCompactSearchUnderstandingDataset, understandingSplitHash } from '../dist/nuknuk-understanding-learning.js';
const original = draftUnderstandingDataset().cases[0];
const trainingPackage = () => ({ query: original.content.query, reference: original.content.reference,
  target: structuredClone(original.content.target), scenario_group: original.scenarioGroup,
  semantics_reviewed: true, privacy_reviewed: true });
const row = () => ({ id: '23000000-0000-4000-8000-000000000001', revision: 1, package: trainingPackage(),
  source_hash: 'a'.repeat(64), review: { reviewer_hash: 'b'.repeat(64), reviewed_at: '2026-11-30T10:00:00.000Z' } });
test('a reviewed Beta target uses the same source-bound model validator as existing training', () => {
  assert.deepEqual(validateBetaFeedbackPackage(trainingPackage()).target, trainingPackage().target);
  for (const patch of [{ semantics_reviewed: false }, { privacy_reviewed: false }, { target: {} },
    { query: '' }, { reference: { now: 'yesterday', timezone: 'Europe/Zurich' } }, { scenario_group: '' }]) {
    assert.throws(() => validateBetaFeedbackPackage({ ...trainingPackage(), ...patch }));
  }
});
test('authenticated review provenance is required; source revisions remain traceable', () => {
  const v = row(), plan = [{ scenarioGroup: original.scenarioGroup, split: 'TRAIN' }];
  const fixtures = draftUnderstandingDataset().cases.slice(0, 3);
  const splits = ['TRAIN', 'VALIDATION', 'TEST'];
  const rows = fixtures.map((c, i) => ({ ...row(), id: `23000000-0000-4000-8000-00000000000${i + 1}`,
    package: { ...trainingPackage(), query: c.content.query, reference: c.content.reference, target: c.content.target, scenario_group: c.scenarioGroup } }));
  const dataset = betaFeedbackDataset(rows, fixtures.map((c, i) => ({ scenarioGroup: c.scenarioGroup, split: splits[i] })));
  assert.equal(dataset.cases[0].content.provenance.kind, 'DEIDENTIFIED_COMMISSIONED_EXAMPLE');
  assert.equal(dataset.cases[0].reviews[0].reviewerKind, 'HUMAN');
  assert.equal(dataset.cases[0].reviews.length, 2);
  const bundle = exportCompactSearchUnderstandingDataset(dataset, understandingSplitHash(dataset.splitPlan), 'R10');
  assert.equal(bundle.manifest.instructionProfile, 'COMPACT_SEARCH_V7_R10');
  assert.deepEqual(Object.keys(JSON.parse(bundle.files.train[0].messages[2].content)), ['meaning']);
  assert.match(bundle.files.train[0].messages[0].content, /COMPACT_SEARCH_V7/);
  const manifest = { version: 'backyrd.beta-feedback-export@1', sources: betaFeedbackReceipt(rows), datasetHash: contentHash(dataset), bundle: bundle.manifest };
  assert.equal(verifyBetaFeedbackBundle(rows, dataset, manifest, bundle.files), true);
  assert.throws(() => verifyBetaFeedbackBundle(rows, dataset, manifest, { ...bundle.files, train: [] }), /training_files_changed/);
  assert.throws(() => verifyBetaFeedbackBundle(rows, { ...dataset, cases: [] }, manifest, bundle.files), /dataset_changed/);
  assert.throws(() => verifyBetaFeedbackBundle(rows.map(r => ({ ...r, revision: r.revision + 1 })), dataset, manifest, bundle.files), /export_stale/);
  for (const patch of [{ review: null }, { source_hash: null }, { revision: -1 }]) assert.throws(() => betaFeedbackDataset([{ ...v, ...patch }], plan));
  assert.notDeepEqual(betaFeedbackReceipt([v]), betaFeedbackReceipt([{ ...v, revision: 2 }]));
});
test('duplicate queries and missing or conflicting scenario assignments cannot enter an export', () => {
  const v = row();
  assert.throws(() => betaFeedbackDataset([v], []));
  assert.throws(() => betaFeedbackDataset([v, { ...v, id: '23000000-0000-4000-8000-000000000002' }], [{ scenarioGroup: original.scenarioGroup, split: 'TRAIN' }]));
  assert.throws(() => betaFeedbackDataset([v], [{ scenarioGroup: original.scenarioGroup, split: 'TRAIN' }, { scenarioGroup: original.scenarioGroup, split: 'TEST' }]));
});
