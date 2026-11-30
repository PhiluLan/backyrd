import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { BETA_FEEDBACK_SCOPE, BETA_FEEDBACK_MIGRATIONS, BETA_FEEDBACK_FUNCTIONS, scopeBetaFeedbackMigrations, verifiedBetaFeedbackRecovery, betaFeedbackAppliedReceipt } from './nuknuk-beta-feedback-release.mjs';
import { DEFERRED_BOOKING_MIGRATIONS, SPOT_KNOWLEDGE_MIGRATION, prepareResearchMigrationWorkspace } from './isolated-research-migration.mjs';

const authority = JSON.parse(readFileSync(new URL('../../delivery/product-authority-v1.json', import.meta.url)));
// The original SQL delivery remains testable after the current release moves
// to code-only scope. These are fixture inputs, not new production authority.
const scope = {contractVersion:BETA_FEEDBACK_SCOPE,executionAuthorized:false,
  baseSha:'018fd76c3c6b76c7e558fa5e6f84c89d421f05f9',
  migrations:BETA_FEEDBACK_MIGRATIONS,deferredMigrations:DEFERRED_BOOKING_MIGRATIONS,
  functions:BETA_FEEDBACK_FUNCTIONS,backupRunId:46410037774,
  restoreDrill:{runId:43878789183,artifactId:14231428566,artifactDigest:'sha256:05df22f9723963b1cf7d0861bfed98154da461ab90405ed79a9ec1ce145323af'}};

test('applied Beta receipt recognizes only exact deployed bytes with verified source lineage',()=>{
 const state=JSON.parse(readFileSync(new URL('../../delivery/production-state.json',import.meta.url)));
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url));
 const original=state.supabase.nuknukBetaFeedbackRelease;
 assert.equal(betaFeedbackAppliedReceipt({},read,()=>true),null);
 assert.deepEqual(betaFeedbackAppliedReceipt(state,read,()=>true),original);
 for(const mutate of [
  r=>r.status='PENDING',r=>r.migrations.pop(),r=>r.migrations[0].sha256='0'.repeat(64),
  r=>r.migrations.push(DEFERRED_BOOKING_MIGRATIONS[0]),r=>r.sourceSha='invalid',
  r=>r.deploymentRunId=0,r=>r.manifestHash='invalid',
 ]){const value=structuredClone(state);mutate(value.supabase.nuknukBetaFeedbackRelease);
  assert.throws(()=>betaFeedbackAppliedReceipt(value,read,()=>true),/applied_receipt_invalid/);}
 assert.throws(()=>betaFeedbackAppliedReceipt(state,read,()=>false),/applied_receipt_invalid/);
 assert.throws(()=>betaFeedbackAppliedReceipt(state,()=>Buffer.from('changed bytes'),()=>true),/applied_receipt_invalid/);
});
const input = () => ({ scope: structuredClone(scope), baseSha: scope.baseSha, pending: [...DEFERRED_BOOKING_MIGRATIONS, ...BETA_FEEDBACK_MIGRATIONS], deployFunctions: [...BETA_FEEDBACK_FUNCTIONS], authDeploy: false });
test('production migration workspace preserves exact approved SQL and physically excludes Booking', () => {
  assert.equal(BETA_FEEDBACK_MIGRATIONS.some(m => m.path === SPOT_KNOWLEDGE_MIGRATION.path), false);
  const output = mkdtempSync(join(tmpdir(), 'beta-migration-install-'));
  const plan = { isolatedResearchScope: scope, baseSha: scope.baseSha, pendingMigrations: BETA_FEEDBACK_MIGRATIONS,
    deferredMigrations: DEFERRED_BOOKING_MIGRATIONS, deployFunctions: BETA_FEEDBACK_FUNCTIONS, authConfig: {deploy:false}, retiredFunctions:[] };
  prepareResearchMigrationWorkspace(plan, new URL('../..', import.meta.url).pathname, output);
  for (const entry of BETA_FEEDBACK_MIGRATIONS) {
    assert.equal(createHash('sha256').update(readFileSync(join(output, entry.path))).digest('hex'), entry.sha256);
  }
  for (const entry of DEFERRED_BOOKING_MIGRATIONS) assert.equal(existsSync(join(output, entry.path)), false);
});
test('Beta release selects exact authorized SQL and functions while excluding Booking', () => {
  const result = scopeBetaFeedbackMigrations(input());
  assert.deepEqual(result.pendingMigrations, BETA_FEEDBACK_MIGRATIONS);
  assert.deepEqual(result.deferredMigrations, DEFERRED_BOOKING_MIGRATIONS);
  const plan = { ...result, deployFunctions: BETA_FEEDBACK_FUNCTIONS };
  assert.equal(verifiedBetaFeedbackRecovery(plan, authority.additiveProductMigrationScope, BETA_FEEDBACK_MIGRATIONS), true);
  assert.equal(verifiedBetaFeedbackRecovery({ ...plan, authDeploy: true }, authority.additiveProductMigrationScope, BETA_FEEDBACK_MIGRATIONS), false);
  assert.equal(verifiedBetaFeedbackRecovery(plan, { ...authority.additiveProductMigrationScope, restoreDrillReceipt: {} }, BETA_FEEDBACK_MIGRATIONS), false);
});
test('Beta release rejects SQL, Auth, function, retirement, base and recovery drift', () => {
  for (const mutate of [
    v => v.pending.push({path:'supabase/migrations/other.sql',sha256:'0'.repeat(64)}),
    v => v.pending[4] = {...v.pending[4],sha256:'0'.repeat(64)},
    v => v.authDeploy = true,
    v => v.retiredFunctions = ['decision-v13'],
    v => v.deployFunctions.push('safety-evaluate'),
    v => v.baseSha = '0'.repeat(40),
    v => v.scope.restoreDrill = {},
    v => v.scope.executionAuthorized = true,
  ]) { const value = input(); mutate(value); assert.throws(() => scopeBetaFeedbackMigrations(value), /delivery_scope_invalid/); }
});
