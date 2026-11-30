#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { contentHash } from '../../packages/decision-vnext-core/dist/canonical.js';
import { validateBetaFeedbackPackage } from '../../packages/decision-vnext-core/dist/beta-feedback-learning.js';
import { NUKNUK_UNDERSTANDING_VERSION } from '../../packages/decision-vnext-core/dist/nuknuk-understanding.js';
import { auditUnderstandingDataset, understandingSplitHash, exportCompactSearchUnderstandingDataset } from '../../packages/decision-vnext-core/dist/nuknuk-understanding-learning.js';

export function betaFeedbackDataset(rows, splitPlan) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 200 || !Array.isArray(splitPlan)) throw Error('feedback_export_invalid');
  const splits = new Map(splitPlan.map(p => [p.scenarioGroup, p.split]));
  const cases = rows.map(row => {
    if (!/^[a-f0-9-]{36}$/i.test(row.id) || !Number.isSafeInteger(row.revision) || row.revision < 1
      || !/^[a-f0-9]{64}$/.test(row.source_hash) || !/^[a-f0-9]{64}$/.test(row.review?.reviewer_hash)
      || !Number.isFinite(Date.parse(row.review?.reviewed_at))) throw Error('feedback_provenance_invalid');
    const p = validateBetaFeedbackPackage(row.package);
    const content = { version: NUKNUK_UNDERSTANDING_VERSION, task: 'INTERPRET_REQUEST',
      query: p.query, reference: p.reference, target: p.target, context: null,
      provenance: { kind: 'DEIDENTIFIED_COMMISSIONED_EXAMPLE', reference: `beta-${row.id}` }, trainingPermission: 'APPROVED' };
    const hash = contentHash(content);
    return { id: `beta-${row.id}`, scenarioGroup: p.scenario_group, split: splits.get(p.scenario_group), content, contentHash: hash,
      reviews: ['SEMANTICS', 'PRIVACY_AND_SOURCE_USE'].map(kind => ({ kind, verdict: 'ACCEPT', contentHash: hash,
        reviewer: `admin-${row.review.reviewer_hash.slice(0, 32)}`, reviewedAt: new Date(row.review.reviewed_at).toISOString(),
        reviewerKind: 'HUMAN', note: 'Authenticated Admin explicitly reviewed this exact Beta package. One reviewer, two review categories; no independent gold claim.' })) };
  });
  const dataset = { version: 'backyrd.nuknuk-understanding-dataset@1', splitPlan, cases };
  const audit = auditUnderstandingDataset(dataset, understandingSplitHash(splitPlan));
  if (!audit.exportReady) throw Error('feedback_export_not_ready');
  return dataset;
}
export function betaFeedbackReceipt(rows) {
  return rows.map(row => ({ id: row.id, revision: row.revision, packageHash: contentHash(row.package), sourceHash: row.source_hash }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
export function verifyBetaFeedbackBundle(rows, dataset, manifest, files) {
  if (manifest.version !== 'backyrd.beta-feedback-export@1'
    || manifest.bundle?.instructionProfile !== 'COMPACT_SEARCH_V7_R10'
    || contentHash(betaFeedbackReceipt(rows)) !== contentHash(manifest.sources)) throw Error('feedback_export_stale');
  const expected = betaFeedbackDataset(rows, dataset.splitPlan);
  if (contentHash(expected) !== manifest.datasetHash || contentHash(dataset) !== manifest.datasetHash) throw Error('feedback_dataset_changed');
  const bundle = exportCompactSearchUnderstandingDataset(expected, understandingSplitHash(expected.splitPlan), 'R10');
  if (contentHash(files) !== bundle.manifest.filesHash || contentHash(bundle.manifest) !== contentHash(manifest.bundle)) throw Error('feedback_training_files_changed');
  return true;
}
async function fetchEligible(ids) {
  const base = new URL(process.env.SUPABASE_URL ?? '');
  if (base.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(base.hostname)) throw Error('feedback_export_url_invalid');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw Error('feedback_export_credentials_missing');
  const response = await fetch(new URL('/rest/v1/rpc/export_product_feedback_learning_v1', base), { method: 'POST',
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_ids: ids }), signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw Error(`feedback_export_unavailable_${response.status}`);
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length !== ids.length || new Set(rows.map(r => r.id)).size !== ids.length
    || rows.some(r => !ids.includes(r.id))) throw Error('feedback_export_withdrawn_expired_or_unreviewed');
  return rows;
}
async function main() {
  const [mode, inputPath, planPath, outPath] = process.argv.slice(2);
  if (mode === '--check') {
    const manifest = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
    if (manifest.version !== 'backyrd.beta-feedback-export@1' || !Array.isArray(manifest.sources)) throw Error('feedback_manifest_invalid');
    const rows = await fetchEligible(manifest.sources.map(r => r.id));
    const directory = dirname(resolve(inputPath));
    const dataset = JSON.parse(await readFile(resolve(directory, 'dataset.json'), 'utf8'));
    const files = {};
    for (const split of ['train', 'valid', 'test']) files[split] = (await readFile(resolve(directory, `${split}.jsonl`), 'utf8'))
      .split('\n').filter(line => line.trim()).map(line => JSON.parse(line));
    verifyBetaFeedbackBundle(rows, dataset, manifest, files);
    process.stdout.write('All exported cases are still eligible at this check. No training started.\n'); return;
  }
  if (mode !== '--export' || !inputPath || !planPath || !outPath) throw Error('Usage: --export ids.json split-plan.json output-directory | --check manifest.json');
  const ids = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 200 || new Set(ids).size !== ids.length
    || ids.some(id => typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id))) throw Error('feedback_ids_invalid');
  const rows = await fetchEligible(ids);
  const dataset = betaFeedbackDataset(rows, JSON.parse(await readFile(resolve(planPath), 'utf8')));
  const bundle = exportCompactSearchUnderstandingDataset(dataset, understandingSplitHash(dataset.splitPlan), 'R10');
  const directory = resolve(outPath); await mkdir(directory, { recursive: true, mode: 0o700 });
  const manifest = { version: 'backyrd.beta-feedback-export@1', exportedAt: new Date().toISOString(),
    sources: betaFeedbackReceipt(rows), datasetHash: contentHash(dataset), bundle: bundle.manifest,
    trainingStarted: false, releaseAuthorized: false, requiresFreshEligibilityCheckBeforeTraining: true };
  const files = { 'dataset.json': JSON.stringify(dataset, null, 2), 'manifest.json': JSON.stringify(manifest, null, 2),
    ...Object.fromEntries(Object.entries(bundle.files).map(([key, values]) => [`${key}.jsonl`, values.map(v => JSON.stringify(v)).join('\n') + '\n'])) };
  for (const [name, body] of Object.entries(files)) await writeFile(resolve(directory, name), body, { mode: 0o600, flag: 'wx' });
  process.stdout.write(`Exported ${rows.length} reviewed cases. No training or release started.\n`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { process.stderr.write(`${error instanceof Error ? error.message : 'feedback_export_failed'}\n`); process.exitCode = 1; });
}
