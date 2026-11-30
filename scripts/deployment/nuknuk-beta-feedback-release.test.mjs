import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BETA_FEEDBACK_MIGRATIONS, BETA_FEEDBACK_FUNCTIONS, scopeBetaFeedbackMigrations, verifiedBetaFeedbackRecovery } from './nuknuk-beta-feedback-release.mjs';
import { DEFERRED_BOOKING_MIGRATIONS } from './isolated-research-migration.mjs';

const authority = JSON.parse(readFileSync(new URL('../../delivery/product-authority-v1.json', import.meta.url)));
const scope = authority.nuknukBetaFeedbackDeliveryScope;
const input = () => ({ scope: structuredClone(scope), baseSha: scope.baseSha, pending: [...DEFERRED_BOOKING_MIGRATIONS, ...BETA_FEEDBACK_MIGRATIONS], deployFunctions: [...BETA_FEEDBACK_FUNCTIONS], authDeploy: false });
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
