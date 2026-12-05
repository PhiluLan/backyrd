import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { verifyReleaseReceipt } from './verify-release-receipt.mjs';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function fixture() {
  const repository = 'PhiluLan/backyrd', sourceSha = 'a'.repeat(40), planHash = 'b'.repeat(64);
  const auditBody = { result: 'PASS', canonicalMainSha: sourceSha, planHash, appliedMigrations: [{ path: 'one.sql', sha256: 'c'.repeat(64) }], deployFunctions: ['decision-v13'] };
  const audit = { ...auditBody, auditHash: hash(auditBody) };
  const body = { sourceSha, identity: { mode: 'POST_MERGE_MAIN' }, productionPlan: { planHash } };
  const manifest = { ...body, manifestHash: hash(body) };
  const receipt = { sourceSha, planHash, migrations: audit.appliedMigrations, functions: ['decision-v13'], manifestHash: manifest.manifestHash, auditHash: audit.auditHash };
  const deployment = { repository: { full_name: repository }, event: 'workflow_dispatch', path: '.github/workflows/supabase-production.yml', head_branch: 'main', status: 'completed', conclusion: 'success' };
  return { receipt, audit, manifest, deployment, repository };
}
test('a receipt is checked against independently downloaded deployment and certification artifacts', () => assert.equal(verifyReleaseReceipt(fixture()).status, 'PASS'));
for (const [name, mutate] of [
  ['failed deployment', x => x.deployment.conclusion = 'failure'],
  ['other repository', x => x.deployment.repository.full_name = 'evil/backyrd'],
  ['untrusted workflow', x => x.deployment.path = '.github/workflows/other.yml'],
  ['forged audit', x => x.audit.result = 'FAIL'],
  ['wrong manifest', x => x.receipt.manifestHash = 'f'.repeat(64)],
  ['wrong plan', x => x.receipt.planHash = 'f'.repeat(64)],
  ['expanded migration claims', x => x.receipt.migrations = []],
  ['expanded functions claims', x => x.receipt.functions = ['safety-evaluate']],
]) test('receipt rejects ' + name, () => { const x = fixture(); mutate(x); assert.throws(() => verifyReleaseReceipt(x)); });

import { newBoundedReceipts } from './verify-release-receipt.mjs';
test('new generic SQL claims need provider proof even when mixed with runtime changes',()=>{
 const receipt={schemaVersion:'backyrd.bounded-sql-release@1',status:'APPLIED_AND_VERIFIED'};
 assert.equal(newBoundedReceipts({supabase:{}},{supabase:{fixtureRelease:receipt}},{fixtureRelease:receipt}).length,1);
 assert.throws(()=>newBoundedReceipts({supabase:{}},{supabase:{fixtureRelease:receipt}},{fixtureRelease:{...receipt,sourceSha:'fake'}}),/pair_mismatch/);
 assert.throws(()=>newBoundedReceipts({supabase:{fixtureRelease:receipt}},{supabase:{fixtureRelease:{...receipt,status:'changed'}}},{}),/history_changed/);
});
