import { DEFERRED_BOOKING_MIGRATIONS, hasNuknukActivityRestoreIdentity } from './isolated-research-migration.mjs';
import { createHash } from 'node:crypto';

export const BETA_FEEDBACK_SCOPE = 'backyrd.nuknuk-beta-feedback-delivery-scope@1.0';
export const BETA_FEEDBACK_MIGRATIONS = Object.freeze([
  Object.freeze({ path: 'supabase/migrations/20261130092504_nuknuk_beta_feedback.sql', sha256: 'ad3d8007f35023ca4aeef5b9df1c0d2856e157266e9b4c36592c297ca9bf6bf7' }),
  Object.freeze({ path: 'supabase/migrations/20261130104523_allow_verified_consent_event_erasure.sql', sha256: '9310bd8a8c626d8e56eabcbb80fc17830cf7b412abc61d24ce92c36af03087e8' }),
]);
export const BETA_FEEDBACK_FUNCTIONS = Object.freeze(['decision-admin-diagnostic', 'decision-v13', 'generate-data-export']);
export const ADMIN_PROFILE_SCOPE='backyrd.admin-profile-delivery-scope@1.0';
export const ADMIN_PROFILE_MIGRATIONS=Object.freeze([
 Object.freeze({path:'supabase/migrations/20261202174203_admin_current_metrics.sql',sha256:'ac234e8f1af04352e3bfb2023c4fde5750f1b03b8252d73f2d77dc8a27ce9647'}),
 Object.freeze({path:'supabase/migrations/20261202185138_admin_spot_bulk_changes.sql',sha256:'253a677327d251e13e2cbaa5df2639f6e5ec0b6412ef67fcaf637f3a3c5d9a71'}),
]);
export const COMMUNITY_CONTENT_SCOPE='backyrd.admin-community-content-delivery-scope@1.0';
export const COMMUNITY_CONTENT_MIGRATION=Object.freeze({path:'supabase/migrations/20261204130840_admin_community_content_removal_v1.sql',sha256:'09e63a6fc48e1071a031ffaaada690ae2acf735922c82a8d9d85e18c8f1cb385'});
export const COMMUNITY_CONTENT_MIGRATIONS=Object.freeze([COMMUNITY_CONTENT_MIGRATION]);
export const DECISION_RESULT_READ_FUNCTIONS=Object.freeze(['decision-admin-diagnostic','decision-v13']);
export const DECISION_RESULT_READ_SCOPE='backyrd.decision-completed-result-delivery-scope@1.0';
export const DECISION_RESULT_READ_MIGRATIONS=Object.freeze([Object.freeze({path:'supabase/migrations/20261205110117_decision_completed_result_resume_v1.sql',sha256:'9746f556640d8814b898ede37f8a6437ec126c71e540ab247efd2e51d78752fc'})]);
export const CONTEXT_V8_TIMEOUT_SCOPE='backyrd.decision-context-v8-timeout-delivery-scope@1.0';
export const CONTEXT_V8_TIMEOUT_MIGRATIONS=Object.freeze([
 Object.freeze({path:'supabase/migrations/20261205010631_decision_context_v8_timeout_budget_v1.sql',sha256:'32f51fa1752ab567b4b7f5c2f988c6947cbe01df129466c6298258ceb5c5ce83'}),
]);
export const MODERATION_INBOX_SCOPE='backyrd.admin-moderation-inbox-scope@1.0';
export const MODERATION_INBOX_MIGRATIONS=Object.freeze([Object.freeze({path:'supabase/migrations/20261205154012_admin_moderation_task_inbox_v1.sql',sha256:'a68138f5848a6874ebdc1cca63a303aac34a6698d93dfb1536930a17a1a664a1'})]);
export const REVIEW_ABUSE_HOLD_SCOPE='backyrd.review-abuse-prepublication-scope@1.0';
export const REVIEW_ABUSE_HOLD_MIGRATIONS=Object.freeze([Object.freeze({path:'supabase/migrations/20261205104551_review_direct_abuse_prepublication_hold_v1.sql',sha256:'e65f1400320bb043777123cdca2d176128335face211ef62336f155dd4d9c640'})]);
export const MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE='backyrd.moderation-media-snapshot-preparation-scope@1.0';
export const MODERATION_MEDIA_SNAPSHOT_PREPARATION_MIGRATIONS=Object.freeze([Object.freeze({path:'supabase/migrations/20261205085919_preserve_moderation_snapshots_on_media_alias_updates_v1.sql',sha256:'85b66acb3e8c4f148c3cd7523209a9183d55128a5ff33c4ebe1a7a15558fe6cf'})]);
export const MODERATION_MEDIA_CUTOVER_SCOPE='backyrd.moderation-media-cutover-scope@1.0';
export const MODERATION_MEDIA_CUTOVER_FUNCTIONS=Object.freeze(['safety-evaluate','safety-image-worker']);
export const MODERATION_MEDIA_CUTOVER_MIGRATIONS=Object.freeze([Object.freeze({path:'supabase/migrations/20261205063250_activate_protected_media_delivery_v1.sql',sha256:'4851109222da722bfdb477a2809285acf4f02519ad5db55657dd68b90c74d055'})]);
export const MODERATION_MEDIA_SCOPE='backyrd.moderation-media-preparation-scope@1.0';
export const MODERATION_MEDIA_MIGRATIONS=Object.freeze([{"path": "supabase/migrations/20261205035556_protect_moderated_media_access_v1.sql", "sha256": "dd236a57ee3117c0058c7b5f294a82da9b106681a0b5eb5b728fe937f191b9f6"}, {"path": "supabase/migrations/20261205041354_enforce_public_moderation_eligibility_v1.sql", "sha256": "50059e72f094678f37c7dc4eb4e1d45c8fcf3409055cdb8c83eb0c86c4c5188d"}, {"path": "supabase/migrations/20261205052401_align_product_context_registry_versions_v1.sql", "sha256": "e8a6ae541e2f0bb54e9f6e15dd3bf16686e7df508e925bf9763b4b4f3d1984a7"}].map(Object.freeze));
export const MODERATION_MEDIA_FUNCTIONS=Object.freeze(['content-media']);
export const MODERATION_CHAIN_SCOPE='backyrd.moderation-chain-delivery-scope@1.0';
export const MODERATION_CHAIN_MIGRATIONS=Object.freeze([Object.freeze({path:'supabase/migrations/20261205011234_harden_moderation_chain_v1.sql',sha256:'7d9969607467b59c161460eff6fdceb0474328fce1e034bc08155204a1a817fe'})]);
export const MODERATION_CHAIN_FUNCTIONS=Object.freeze(['safety-evaluate','safety-image-worker','safety-text-worker']);

/** Preserve the two existing secret-authenticated workers' observed gateway mode.
 * Every source identity is bound to the manually certified candidate. */
export function validateModerationFunctionBinding(scope,functions){
 if(![MODERATION_CHAIN_SCOPE,MODERATION_MEDIA_SCOPE,MODERATION_MEDIA_CUTOVER_SCOPE].includes(scope?.contractVersion))return;
 const expected=scope.contractVersion===MODERATION_MEDIA_CUTOVER_SCOPE?MODERATION_MEDIA_CUTOVER_FUNCTIONS:scope.contractVersion===MODERATION_MEDIA_SCOPE?MODERATION_MEDIA_FUNCTIONS:MODERATION_CHAIN_FUNCTIONS;
 const bindings=scope.functionSourceBindings;
 const selected=functions.filter(f=>f.deploy).sort((a,b)=>a.slug.localeCompare(b.slug));
 if(!Array.isArray(bindings)||JSON.stringify(bindings.map(b=>b.slug).sort())!==JSON.stringify(expected)
   ||JSON.stringify(selected.map(f=>f.slug))!==JSON.stringify(expected)
   ||selected.some(f=>{const b=bindings.find(b=>b.slug===f.slug);return !/^[a-f0-9]{64}$/.test(b?.sourceSetHash??'')||b.sourceSetHash!==f.sourceSetHash||f.verifyJwt!==(f.slug==='safety-evaluate')||b.verifyJwt!==f.verifyJwt;}))throw Error('moderation_function_binding_invalid');
}

const batchDefinition=scope=>scope?.contractVersion===MODERATION_INBOX_SCOPE
 ? {migrations:MODERATION_INBOX_MIGRATIONS,functions:[]}
: scope?.contractVersion===DECISION_RESULT_READ_SCOPE
 ? {migrations:DECISION_RESULT_READ_MIGRATIONS,functions:DECISION_RESULT_READ_FUNCTIONS}
: scope?.contractVersion===REVIEW_ABUSE_HOLD_SCOPE
 ? {migrations:REVIEW_ABUSE_HOLD_MIGRATIONS,functions:[]}
 : scope?.contractVersion===MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE
 ? {migrations:MODERATION_MEDIA_SNAPSHOT_PREPARATION_MIGRATIONS,functions:[],deferredMigrations:[...DEFERRED_BOOKING_MIGRATIONS,...MODERATION_MEDIA_CUTOVER_MIGRATIONS]}
 : scope?.contractVersion===MODERATION_MEDIA_CUTOVER_SCOPE
 ? {migrations:MODERATION_MEDIA_CUTOVER_MIGRATIONS,functions:MODERATION_MEDIA_CUTOVER_FUNCTIONS}
 : scope?.contractVersion===MODERATION_MEDIA_SCOPE
 ? {migrations:MODERATION_MEDIA_MIGRATIONS,functions:MODERATION_MEDIA_FUNCTIONS}
 : scope?.contractVersion===MODERATION_CHAIN_SCOPE
 ? {migrations:MODERATION_CHAIN_MIGRATIONS,functions:MODERATION_CHAIN_FUNCTIONS}
 : scope?.contractVersion===CONTEXT_V8_TIMEOUT_SCOPE
 ? {migrations:CONTEXT_V8_TIMEOUT_MIGRATIONS,functions:[]}
 : scope?.contractVersion===COMMUNITY_CONTENT_SCOPE
 ? {migrations:COMMUNITY_CONTENT_MIGRATIONS,functions:[]}
 : scope?.contractVersion===ADMIN_PROFILE_SCOPE
 ? {migrations:ADMIN_PROFILE_MIGRATIONS,functions:[]}
 : scope?.contractVersion===BETA_FEEDBACK_SCOPE?{migrations:BETA_FEEDBACK_MIGRATIONS,functions:BETA_FEEDBACK_FUNCTIONS}:null;
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rows = values => values.map(({ path, sha256 }) => ({ path, sha256 })).sort((a,b) => a.path.localeCompare(b.path));

/** Recognize only the two immutable, previously deployed Beta migrations.
 * A receipt never advances the global baseline across deferred Booking SQL. */
export function betaFeedbackAppliedReceipt(state, read, isAncestor) {
  const receipt = state?.supabase?.nuknukBetaFeedbackRelease;
  if (!receipt) return null;
  if (receipt.status !== 'APPLIED_AND_VERIFIED'
    || !equal(receipt.migrations, BETA_FEEDBACK_MIGRATIONS)
    || !/^[a-f0-9]{40}$/.test(receipt.sourceSha ?? '') || !isAncestor(receipt.sourceSha)
    || !Number.isSafeInteger(receipt.deploymentRunId) || receipt.deploymentRunId < 1
    || !/^[a-f0-9]{64}$/.test(receipt.manifestHash ?? '')
    || receipt.migrations.some(m => createHash('sha256').update(read(m.path)).digest('hex') !== m.sha256)) {
    throw new Error('nuknuk_beta_feedback_applied_receipt_invalid');
  }
  return receipt;
}

export function scopeBetaFeedbackMigrations({ pending, scope, baseSha, deployFunctions, authDeploy, retiredFunctions = [] }) {
  const definition=batchDefinition(scope);
  if (!definition || scope.executionAuthorized !== false
    || scope.baseSha !== baseSha || authDeploy || retiredFunctions.length
    || !equal(scope.migrations, definition.migrations)
    || !equal(scope.functions, definition.functions) || !equal(deployFunctions, definition.functions)
    || !equal(scope.deferredMigrations, definition.deferredMigrations ?? DEFERRED_BOOKING_MIGRATIONS)
    || !Number.isSafeInteger(scope.backupRunId) || scope.backupRunId < 1
    || !hasNuknukActivityRestoreIdentity(scope.restoreDrill)
    || !equal(rows(pending), rows([...(definition.deferredMigrations ?? DEFERRED_BOOKING_MIGRATIONS), ...definition.migrations]))) {
    throw new Error('nuknuk_beta_feedback_delivery_scope_invalid');
  }
  return { pendingMigrations: definition.migrations, deferredMigrations: definition.deferredMigrations ?? DEFERRED_BOOKING_MIGRATIONS, isolatedResearchScope: scope };
}

export function verifiedBetaFeedbackRecovery(plan, additive, migrations) {
  const scope = plan.isolatedResearchScope;
  const definition=batchDefinition(scope);
  return !!definition && scope.executionAuthorized === false
    && !plan.authDeploy && !plan.authConfig?.deploy && !(plan.retiredFunctions ?? []).length
    && equal(scope.functions, definition.functions) && equal(plan.deployFunctions, definition.functions)
    && equal(migrations, definition.migrations) && equal(scope.migrations, migrations)
    && equal(scope.deferredMigrations, definition.deferredMigrations ?? DEFERRED_BOOKING_MIGRATIONS)
    && additive?.restoreDrillStatus === 'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS'
    && hasNuknukActivityRestoreIdentity(scope.restoreDrill)
    && equal(additive.restoreDrillReceipt, scope.restoreDrill);
}

/** A separate receipt for the exact Admin pair; it never advances Booking. */
export function adminProfileAppliedReceipt(state,read,isAncestor){
 const receipt=state?.supabase?.adminProfileRelease;
 if(!receipt)return null;
 if(receipt.status!=='APPLIED_AND_VERIFIED'||!equal(receipt.migrations,ADMIN_PROFILE_MIGRATIONS)
  ||!/^[a-f0-9]{40}$/.test(receipt.sourceSha??'')||!isAncestor(receipt.sourceSha)
  ||!Number.isSafeInteger(receipt.deploymentRunId)||receipt.deploymentRunId<1
  ||!/^[a-f0-9]{64}$/.test(receipt.manifestHash??'')
  ||receipt.migrations.some(m=>createHash('sha256').update(read(m.path)).digest('hex')!==m.sha256))throw Error('admin_profile_applied_receipt_invalid');
 return receipt;
}

/** Exact completed community-content DDL; the global Booking baseline stays unchanged. */
export function communityContentAppliedReceipt(state,read,isAncestor){
 return boundedBatchAppliedReceipt(state,read,isAncestor,'adminCommunityContentRelease',COMMUNITY_CONTENT_MIGRATIONS,'admin_community_content_applied_receipt_invalid');
}

export function contextV8TimeoutAppliedReceipt(state,read,isAncestor){
 return boundedBatchAppliedReceipt(state,read,isAncestor,'decisionContextV8TimeoutRelease',CONTEXT_V8_TIMEOUT_MIGRATIONS,'decision_context_v8_timeout_applied_receipt_invalid');
}

export function decisionResultReadAppliedReceipt(state,read,isAncestor){
 return boundedBatchAppliedReceipt(state,read,isAncestor,'decisionCompletedResultRelease',DECISION_RESULT_READ_MIGRATIONS,'decision_completed_result_applied_receipt_invalid');
}

function boundedBatchAppliedReceipt(state,read,isAncestor,key,migrations,error){
 const receipt=state?.supabase?.[key];
 if(!receipt)return null;
 if(receipt.status!=='APPLIED_AND_VERIFIED'||!equal(receipt.migrations,migrations)
  ||!/^[a-f0-9]{40}$/.test(receipt.sourceSha??'')||!isAncestor(receipt.sourceSha)
  ||!Number.isSafeInteger(receipt.deploymentRunId)||receipt.deploymentRunId<1
  ||!/^[a-f0-9]{64}$/.test(receipt.manifestHash??'')
  ||receipt.migrations.some(m=>createHash('sha256').update(read(m.path)).digest('hex')!==m.sha256))throw Error(error);
 return receipt;
}

export function moderationChainAppliedReceipt(state,read,isAncestor){
 return boundedBatchAppliedReceipt(state,read,isAncestor,'moderationChainRelease',MODERATION_CHAIN_MIGRATIONS,'moderation_chain_applied_receipt_invalid');
}

export function moderationMediaAppliedReceipt(state,read,isAncestor){
 return boundedBatchAppliedReceipt(state,read,isAncestor,'moderationMediaPreparationRelease',MODERATION_MEDIA_MIGRATIONS,'moderation_media_applied_receipt_invalid');
}

export function moderationMediaCutoverAppliedReceipt(state,read,isAncestor){
 return boundedBatchAppliedReceipt(state,read,isAncestor,'moderationMediaCutoverRelease',MODERATION_MEDIA_CUTOVER_MIGRATIONS,'moderation_media_cutover_applied_receipt_invalid');
}

export function moderationMediaSnapshotPreparationAppliedReceipt(state,read,isAncestor){
 return boundedBatchAppliedReceipt(state,read,isAncestor,'moderationMediaSnapshotPreparationRelease',MODERATION_MEDIA_SNAPSHOT_PREPARATION_MIGRATIONS,'moderation_media_snapshot_preparation_applied_receipt_invalid');
}

/** Only the pending media candidate may preserve an intermediate live core build.
 * The caller has verified both applied-receipt lineage and the bound source tree;
 * Production additionally verifies the actual live gateway mode and bundle. */
export function hasPreservedModerationCandidateProof(scope,receipt,bound,candidate,appliedCore){
 return scope?.contractVersion === MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE
  && ['safety-evaluate','safety-image-worker'].includes(bound.slug)
  && receipt.sourceSha === appliedCore?.sourceSha
  && receipt.deploymentRunId === appliedCore?.deploymentRunId
  && /^[a-f0-9]{64}$/.test(bound.deferredCandidateSourceSetHash??'')
  && bound.deferredCandidateSourceSetHash === candidate.sourceSetHash
  && appliedCore.functions?.some(live => live.slug === bound.slug
    && live.sourceSetHash === bound.sourceSetHash && live.bundleHash === bound.bundleHash
    && live.version === bound.version && live.verifyJwt === bound.verifyJwt) === true;
}

/** The newer preparation must really be applied before inserting the older SQL. */
export function mediaCutoverNeedsOlderMigrationInsert(scope,pending,appliedPreparation){
 return appliedPreparation?.status === 'APPLIED_AND_VERIFIED'
  && equal(appliedPreparation.migrations,MODERATION_MEDIA_SNAPSHOT_PREPARATION_MIGRATIONS)
  && scope?.contractVersion === MODERATION_MEDIA_CUTOVER_SCOPE
  && equal(pending,MODERATION_MEDIA_CUTOVER_MIGRATIONS);
}

export function reviewAbuseHoldAppliedReceipt(state,read,isAncestor){
 return boundedBatchAppliedReceipt(state,read,isAncestor,'reviewAbusePrepublicationRelease',REVIEW_ABUSE_HOLD_MIGRATIONS,'review_abuse_prepublication_applied_receipt_invalid');
}

export function moderationInboxAppliedReceipt(state,read,isAncestor){
 return boundedBatchAppliedReceipt(state,read,isAncestor,'adminModerationInboxRelease',MODERATION_INBOX_MIGRATIONS,'admin_moderation_inbox_applied_receipt_invalid');
}
