#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyCertificationRun } from './verify-certification-run.mjs';
import { verifyProductReleaseManifest } from './product-release-manifest.mjs';

export function selectBackendCertificationRun(successfulMainRuns, requestedRunId) {
  if (!Array.isArray(successfulMainRuns) || !successfulMainRuns.length) throw new Error('backend_release_green_main_gate_required');
  return requestedRunId ?? successfulMainRuns[0].databaseId;
}
export function backendDispatchArgs({ sourceSha, runId, manifestHash }) {
  if (!/^[a-f0-9]{40}$/.test(sourceSha ?? '') || !Number.isSafeInteger(Number(runId)) || Number(runId) <= 0 || !/^[a-f0-9]{64}$/.test(manifestHash ?? '')) throw new Error('backend_release_identity_invalid');
  return ['workflow', 'run', 'supabase-production.yml', '--repo', 'PhiluLan/backyrd', '--ref', 'main', '-f', `canonical_main_sha=${sourceSha}`, '-f', 'release_confirmation=DEPLOY_SUPABASE_PRODUCTION', '-f', `certification_run_id=${runId}`, '-f', `release_manifest_hash=${manifestHash}`];
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let temp;
  try {
    const args = Object.fromEntries(process.argv.slice(2).flatMap((key, index, all) => key.startsWith('--') ? [[key.slice(2), all[index + 1]]] : []));
    const sourceSha = args.sha;
    if (!/^[a-f0-9]{40}$/.test(sourceSha ?? '')) throw new Error('backend_release_exact_sha_required');
    const git = values => execFileSync('git', values, { encoding: 'utf8' }).trim();
    git(['fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main']);
    git(['merge-base', '--is-ancestor', sourceSha, 'refs/remotes/origin/main']);
    if (git(['rev-parse', 'HEAD']) !== sourceSha || git(['status', '--porcelain', '--untracked-files=no'])) throw new Error('backend_release_clean_exact_checkout_required');
    const gh = values => execFileSync('gh', values, { encoding: 'utf8', maxBuffer: 12 * 1024 * 1024 });
    const runs = JSON.parse(gh(['run', 'list', '--repo', 'PhiluLan/backyrd', '--workflow', 'risk-gate.yml', '--commit', sourceSha, '--event', 'push', '--status', 'success', '--json', 'databaseId', '--limit', '5']));
    const runId = selectBackendCertificationRun(runs, args.run);
    if (!runId) throw new Error('backend_release_green_main_certification_required');
    const api = path => JSON.parse(gh(['api', `repos/PhiluLan/backyrd/actions/runs/${runId}${path}`]));
    verifyCertificationRun({ run: api(''), jobs: api('/jobs?per_page=100').jobs, sourceSha, repository: 'PhiluLan/backyrd', canonicalManualSource: true });
    temp = mkdtempSync(join(tmpdir(), 'backyrd-backend-release-'));
    gh(['run', 'download', String(runId), '--repo', 'PhiluLan/backyrd', '--name', `backyrd-product-release-${sourceSha}`, '--dir', temp]);
    const raw = JSON.parse(readFileSync(join(temp, 'release-manifest.json')));
    const manifest = verifyProductReleaseManifest({ artifactDir: temp, expectedHash: raw.manifestHash, expectedSourceSha: sourceSha, expectedMode: 'POST_MERGE_MAIN', expectedDeliveryTarget: 'PRODUCT', checkoutRoot: process.cwd() });
    const command = backendDispatchArgs({ sourceSha, runId, manifestHash: manifest.manifestHash });
    if (args.execute !== 'YES') console.log(JSON.stringify({ status: 'VERIFIED_NOT_DEPLOYED', sourceSha, runId, manifestHash: manifest.manifestHash, command }));
    else console.log(gh(command));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { if (temp) rmSync(temp, { recursive: true, force: true }); }
}
