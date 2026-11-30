import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { BETA_FEEDBACK_MIGRATIONS, BETA_FEEDBACK_FUNCTIONS, scopeBetaFeedbackMigrations, verifiedBetaFeedbackRecovery } from './nuknuk-beta-feedback-release.mjs';
import { DEFERRED_BOOKING_MIGRATIONS, SPOT_KNOWLEDGE_MIGRATION, prepareResearchMigrationWorkspace } from './isolated-research-migration.mjs';

const authority = JSON.parse(readFileSync(new URL('../../delivery/product-authority-v1.json', import.meta.url)));
const scope = authority.nuknukBetaFeedbackDeliveryScope;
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
