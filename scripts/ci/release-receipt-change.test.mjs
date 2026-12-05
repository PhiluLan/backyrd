import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyReleaseReceiptChange } from './release-receipt-change.mjs';
const statePath = 'delivery/production-state.json', authorityPath = 'delivery/product-authority-v1.json';
function scenario(mutate = () => {}, extra = []) {
  const root = mkdtempSync(join(tmpdir(), 'receipt-change-test-'));
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const put = (state, authority) => { writeFileSync(join(root, statePath), JSON.stringify(state)); writeFileSync(join(root, authorityPath), JSON.stringify(authority)); };
  const commit = () => { git(['add', '.']); git(['commit', '-qm', 'fixture']); return git(['rev-parse', 'HEAD']); };
  try {
    git(['init', '-qb', 'main']); git(['config', 'user.email', 'test@example.invalid']); git(['config', 'user.name', 'Test']); mkdirSync(join(root, 'delivery'));
    const scope = { functions: ['decision-v13'], executionAuthorized: false };
    let state = { mobile: { update: 'unchanged' }, supabase: { shippedSourceSha: 'a'.repeat(40) } }, authority = { codeOnlyDeliveryScope: scope, runtimeScope: { route: 'decision-v13' } };
    put(state, authority); commit();
    delete authority.codeOnlyDeliveryScope; authority.testDeliveryScope = { functions: [], migrations: ['one'] }; state.supabase.additiveProductMigrationScope = { migrations: ['one'] };
    put(state, authority); const baseSha = commit();
    const receipt = { status: 'APPLIED_AND_VERIFIED', sourceSha: baseSha, manifestHash: 'b'.repeat(64), auditHash: 'c'.repeat(64), certificationRunId: 1, deploymentRunId: 2 };
    authority.completedTestScope = authority.testDeliveryScope; delete authority.testDeliveryScope;
    state.supabase.completedTestMigrationScope = state.supabase.additiveProductMigrationScope; delete state.supabase.additiveProductMigrationScope;
    authority.codeOnlyDeliveryScope = scope; authority.testRelease = receipt; state.supabase.testRelease = structuredClone(receipt);
    mutate(state, authority);
    put(state, authority); const headSha = commit();
    return classifyReleaseReceiptChange({ root, baseSha, headSha, changedFiles: [statePath, authorityPath, 'docs/operations/test.md', ...extra] });
  } finally { rmSync(root, { recursive: true, force: true }); }
}
test('append-only receipt with exact scope archives and previously reviewed code scope is fast', () => assert.equal(scenario()?.receipts.length, 1));
for (const [label, mutate, extra] of [
  ['old baseline changed', state => state.supabase.shippedSourceSha = 'd'.repeat(40)],
  ['Mobile receipt changed', state => state.mobile.update = 'unverified'],
  ['runtime policy changed', (_, authority) => authority.runtimeScope.route = 'unsafe'],
  ['expanded code scope', (_, authority) => authority.codeOnlyDeliveryScope.functions.push('new-function')],
  ['archived scope changed', (_, authority) => authority.completedTestScope.functions.push('new-function')],
  ['unmatched receipt', state => state.supabase.testRelease.auditHash = 'd'.repeat(64)],
  ['fake source', (state, authority) => { state.supabase.testRelease.sourceSha = authority.testRelease.sourceSha = 'f'.repeat(40); }],
  ['missing deployment identity', (state, authority) => { delete state.supabase.testRelease.deploymentRunId; delete authority.testRelease.deploymentRunId; }],
  ['new active migration permission', (_, authority) => authority.additiveProductMigrationScope = { executionAuthorized: true }],
  ['runtime file in same PR', () => {}, ['supabase/functions/decision-v13/vnext-only.ts']],
  ['machine readable documentation', () => {}, ['docs/operations/control.json']],
]) test('receipt optimization fails closed: ' + label, () => assert.equal(scenario(mutate, extra), null));
