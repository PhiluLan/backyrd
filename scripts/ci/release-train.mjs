#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertGreenMain, api, gh, findBackendProof, downloadDeploymentProof, verifyBackendReady, REPO } from './release-proof-client.mjs';
import { publishWeb, vercelClient } from './release-web.mjs';
import { runtimeInput, backendPaths, clientRuntimePaths } from './release-runtime-input.mjs';

// Journal entries are observations, never permission to skip a remote check.
export async function runReleaseTrain({ sourceSha, execute = false, operations, record = () => {} }) {
  const results = [];
  const save = row => { results.push(row); record({ schemaVersion: 'backyrd.release-train@1', sourceSha, execute, steps: results }); };
  const backend = await operations.backend({ sourceSha, execute });
  save({ surface: 'backend', ...backend });
  if (!['BACKEND_VERIFIED', 'VERIFIED_NOT_DEPLOYED'].includes(backend.status)) throw Error('release_train_backend_not_verified');
  // A dry run may describe dependent clients, but must not activate them.
  for (const surface of ['admin', 'web', 'ios']) {
    const result = await operations[surface]({ sourceSha, execute, backend });
    save({ surface, ...result });
  }
  if (execute && operations.receipt) save({ surface: 'receipt', ...await operations.receipt({ sourceSha, backend }) });
  return { status: execute ? 'RELEASE_VERIFIED' : 'VERIFIED_NOT_DEPLOYED', sourceSha, steps: results };
}
export async function waitForWorkflow(runId, { read = api, pause = ms => new Promise(resolve => setTimeout(resolve, ms)), onProgress = () => {} } = {}) {
  if (!/^\d+$/.test(String(runId))) throw Error('release_workflow_run_unbound');
  let prior;
  for (;;) {
    const run = read(`actions/runs/${runId}`);
    if (run.status !== prior) { prior = run.status; onProgress({ runId, status: prior }); }
    if (run.status === 'completed') {
      if (run.conclusion !== 'success') throw Error(`release_workflow_failed:${runId}:${run.conclusion}`);
      return run;
    }
    await pause(5000);
  }
}
export function dispatchedRun(output) {
  const ids = [...String(output).matchAll(/https:\/\/github\.com\/PhiluLan\/backyrd\/actions\/runs\/(\d+)/g)].map(row => row[1]);
  if (new Set(ids).size !== 1) throw Error('release_dispatch_identity_unknown_reconcile_before_retry');
  return ids[0];
}
export function sameSurface(root, surface, sourceSha, liveSha) {
  return /^[a-f0-9]{40}$/.test(liveSha ?? '') && runtimeInput(root, sourceSha, clientRuntimePaths(root, sourceSha, surface)) === runtimeInput(root, liveSha, clientRuntimePaths(root, liveSha, surface));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = Object.fromEntries(process.argv.slice(2).flatMap((key, i, all) => key.startsWith('--') ? [[key.slice(2), all[i + 1]]] : []));
    const root = process.cwd(), sourceSha = args.sha, execute = args.execute === 'YES';
    execFileSync('git', ['fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'], { stdio: 'pipe' });
    assertGreenMain(root, sourceSha);
    if (execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== sourceSha || execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim()) throw Error('release_train_clean_exact_checkout_required');
    const config = JSON.parse(readFileSync('delivery/web-release-projects.json'));
    const client = vercelClient(config);
    const output = resolve(args.output ?? `outputs/releases/${sourceSha}/release.json`);
    const record = row => { mkdirSync(dirname(output), { recursive: true }); writeFileSync(output, JSON.stringify(row, null, 2) + '\n'); };
    let backendProof;
    const command = (path, values) => execFileSync(process.execPath, [path, ...values], { cwd: root, encoding: 'utf8', maxBuffer: 15 * 1024 * 1024 });
    const operations = {
      async backend() {
        // First inspect the newest actual attempt. An unsettled/failed attempt is
        // not permission to deploy a second time or to fall back to stale green.
        try { backendProof = findBackendProof({ root, sourceSha }); return verifyBackendReady({ root, sourceSha, proof: backendProof }); }
        catch (error) { if (error.message !== 'release_backend_dependencies_not_live') throw error; }
        if (!execute) return JSON.parse(command('scripts/ci/release-backend.mjs', ['--sha', sourceSha]));
        const runId = dispatchedRun(command('scripts/ci/release-backend.mjs', ['--sha', sourceSha, '--execute', 'YES']));
        record({ sourceSha, status: 'BACKEND_DISPATCHED', runId });
        await waitForWorkflow(runId, { onProgress: row => console.log(JSON.stringify(row)) });
        backendProof = downloadDeploymentProof(runId);
        return verifyBackendReady({ root, sourceSha, proof: backendProof });
      },
      async ios() {
        // Never re-publish an unchanged mobile surface. A new native runtime
        // still requires its native build; OTA cannot change native modules.
        const state = JSON.parse(readFileSync('delivery/production-state.json'));
        const live = state.mobile?.latestPublishedIos;
        if (sameSurface(root, 'ios', sourceSha, live?.sourceSha)) return { status: 'UNCHANGED', sourceSha: live.sourceSha };
        const run = assertGreenMain(root, sourceSha);
        const dir = resolve(`outputs/releases/${sourceSha}/ios-artifact`);
        mkdirSync(dir, { recursive: true });
        gh(['run', 'download', String(run), '--repo', REPO, '--name', `backyrd-product-release-${sourceSha}`, '--dir', dir]);
        const manifest = JSON.parse(readFileSync(resolve(dir, 'release-manifest.json')));
        const runtime = args.runtime ?? live?.runtimeVersion ?? live?.runtime;
        if (!runtime) throw Error('release_train_ios_runtime_required');
        if (!args.message) throw Error('release_train_ios_message_required');
        const result = command('scripts/ci/publish-certified-ios.mjs', ['--artifact', dir, '--source', sourceSha, '--hash', manifest.manifestHash, '--run', String(run), '--runtime', runtime, '--message', args.message, ...(execute ? ['--publish', 'YES'] : [])]);
        // EAS output is retained; this is a publish observation, not physical
        // device acceptance. The sealed helper verifies configuration/runtime.
        writeFileSync(resolve(dir, '../ios-publish.log'), result);
        return { status: execute ? 'PUBLISHED_DEVICE_ACCEPTANCE_PENDING' : 'VERIFIED_NOT_PUBLISHED', sourceSha, certificationRunId: run, manifestHash: manifest.manifestHash, runtime };
      },
    };
    const authority = JSON.parse(readFileSync('delivery/product-authority-v1.json'));
    if (authority.boundedDeliveryScope) operations.receipt = async () => {
      const result = command('scripts/ci/record-release.mjs', ['--backend-run', String(backendProof.runId), '--write', 'YES']);
      return JSON.parse(result);
    };
    for (const surface of ['admin', 'web']) operations[surface] = async () => {
      const remote = await client(`/v6/deployments?projectId=${config.projects[surface].id}&target=production&state=READY&limit=10`);
      // The latest promoted deployment is the serving surface, not a random
      // preview or a stale deployment from the middle of the list.
      const live = remote.deployments?.find(row => row.target === 'production' && row.readySubstate === 'PROMOTED');
      const liveSha = live?.gitSource?.sha ?? live?.meta?.githubCommitSha;
      if (sameSurface(root, surface, sourceSha, liveSha)) return { status: 'UNCHANGED', sourceSha: liveSha, deploymentId: live.uid ?? live.id };
      if (!execute && !backendProof) return { status: 'WAITING_FOR_BACKEND', sourceSha };
      return publishWeb({ root, config, surface, sourceSha, execute, backendProof, client, onProgress: row => console.log(JSON.stringify(row)) });
    };
    console.log(JSON.stringify(await runReleaseTrain({ sourceSha, execute, operations, record })));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
