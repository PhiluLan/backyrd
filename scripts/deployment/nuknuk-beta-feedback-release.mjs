import { DEFERRED_BOOKING_MIGRATIONS, hasNuknukActivityRestoreIdentity } from './isolated-research-migration.mjs';

export const BETA_FEEDBACK_SCOPE = 'backyrd.nuknuk-beta-feedback-delivery-scope@1.0';
export const BETA_FEEDBACK_MIGRATIONS = Object.freeze([
  Object.freeze({ path: 'supabase/migrations/20261127214029_spot_knowledge_searchable_offer_details.sql', sha256: 'c33b2bf7e1b1fa94c000f843046e67eb4ac59b95dfe3986d61554d19acff5a64' }),
  Object.freeze({ path: 'supabase/migrations/20261130092504_nuknuk_beta_feedback.sql', sha256: 'ad3d8007f35023ca4aeef5b9df1c0d2856e157266e9b4c36592c297ca9bf6bf7' }),
  Object.freeze({ path: 'supabase/migrations/20261130104523_allow_verified_consent_event_erasure.sql', sha256: '9310bd8a8c626d8e56eabcbb80fc17830cf7b412abc61d24ce92c36af03087e8' }),
]);
export const BETA_FEEDBACK_FUNCTIONS = Object.freeze(['decision-admin-diagnostic', 'decision-v13', 'generate-data-export']);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rows = values => values.map(({ path, sha256 }) => ({ path, sha256 })).sort((a,b) => a.path.localeCompare(b.path));

export function scopeBetaFeedbackMigrations({ pending, scope, baseSha, deployFunctions, authDeploy, retiredFunctions = [] }) {
  if (scope?.contractVersion !== BETA_FEEDBACK_SCOPE || scope.executionAuthorized !== false
    || scope.baseSha !== baseSha || authDeploy || retiredFunctions.length
    || !equal(scope.migrations, BETA_FEEDBACK_MIGRATIONS)
    || !equal(scope.functions, BETA_FEEDBACK_FUNCTIONS) || !equal(deployFunctions, BETA_FEEDBACK_FUNCTIONS)
    || !equal(scope.deferredMigrations, DEFERRED_BOOKING_MIGRATIONS)
    || !Number.isSafeInteger(scope.backupRunId) || scope.backupRunId < 1
    || !hasNuknukActivityRestoreIdentity(scope.restoreDrill)
    || !equal(rows(pending), rows([...DEFERRED_BOOKING_MIGRATIONS, ...BETA_FEEDBACK_MIGRATIONS]))) {
    throw new Error('nuknuk_beta_feedback_delivery_scope_invalid');
  }
  return { pendingMigrations: BETA_FEEDBACK_MIGRATIONS, deferredMigrations: DEFERRED_BOOKING_MIGRATIONS, isolatedResearchScope: scope };
}

export function verifiedBetaFeedbackRecovery(plan, additive, migrations) {
  const scope = plan.isolatedResearchScope;
  return scope?.contractVersion === BETA_FEEDBACK_SCOPE && scope.executionAuthorized === false
    && !plan.authDeploy && !plan.authConfig?.deploy && !(plan.retiredFunctions ?? []).length
    && equal(scope.functions, BETA_FEEDBACK_FUNCTIONS) && equal(plan.deployFunctions, BETA_FEEDBACK_FUNCTIONS)
    && equal(migrations, BETA_FEEDBACK_MIGRATIONS) && equal(scope.migrations, migrations)
    && equal(scope.deferredMigrations, DEFERRED_BOOKING_MIGRATIONS)
    && additive?.restoreDrillStatus === 'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS'
    && hasNuknukActivityRestoreIdentity(scope.restoreDrill)
    && equal(additive.restoreDrillReceipt, scope.restoreDrill);
}
