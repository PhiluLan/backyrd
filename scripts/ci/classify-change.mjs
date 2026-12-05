#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DECISION_FEEDBACK_IDENTITY_MIGRATION, NUKNUK_ACTIVITY_MIGRATION } from "../deployment/isolated-research-migration.mjs";
import { MODERATION_MEDIA_CUTOVER_MIGRATIONS, MODERATION_MEDIA_MIGRATIONS, COMMUNITY_CONTENT_MIGRATION } from "../deployment/nuknuk-beta-feedback-release.mjs";
import { releaseCertificationScope } from "./release-certification-scope.mjs";
import { classifyReleaseReceiptChange } from "./release-receipt-change.mjs";
import { resolveChangeContext } from "./resolve-change-context.mjs";
import { validatePendingMigrationCorrection } from "./validate-pending-migration-correction.mjs";

const git = (root, args) => execFileSync("git", args, {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 50 * 1024 * 1024,
  stdio: ["ignore", "pipe", "pipe"],
}).trim();
const gitBlob = (root, revisionPath) => execFileSync("git", ["show", revisionPath], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 50 * 1024 * 1024,
  stdio: ["ignore", "pipe", "pipe"],
});
const startsWithAny = (path, prefixes) => prefixes.some((prefix) => path === prefix || path.startsWith(prefix));
const unique = (values) => [...new Set(values)].sort();

const migrationSecurityPattern = /\b(?:create|alter|drop)\s+policy\b|\brow\s+level\s+security\b|\b(?:grant|revoke)\b|\bsecurity\s+definer\b|\bauth\.|\bstorage\./i;
const destructivePattern = /\btruncate\b|\bdrop\s+(?:table|schema|column|type)\b|\bdelete\s+from\b|\balter\s+table\b[^;]*\bdrop\b/i;
const provablyNonExecutableDocumentation = (path) => (
  /^(?:docs\/.*\.md|README\.md|AGENTS\.md)$/.test(path)
);
const dependencyManifestPattern = /(?:^|\/)package\.json$/;
const dependencyLockPattern = /(?:^|\/)package-lock\.json$/;

const normalizedStatements = (text) => text
  .replace(/--[^\n]*/g, "")
  .split(";")
  .map((statement) => statement.trim().replace(/\s+/g, " "))
  .filter(Boolean);

const canonicalSql = (text) => text
  .replace(/--[^\n]*/g, "")
  .replace(/\s+/g, " ")
  .trim()
  .toLowerCase();

const founderLivePurgeSignature = "public.backyrd_founder_live_idempotency_purge_expired_v1(integer)";
const certifiedFounderLivePurge = canonicalSql(`
create function public.backyrd_founder_live_idempotency_purge_expired_v1(p_limit integer default 500)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  perform founder_live_private.assert_service_authority_v1();
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'founder_live_idempotency_purge_limit_invalid' using errcode = '22023';
  end if;
  perform set_config('backyrd.founder_live_expired_purge', 'v1', true);
  with expired_keys as materialized (
    select scope_version, purpose, release_hash, artifact_hash, source_set_hash,
      response_contract_version, subject_digest, idempotency_key_digest
    from founder_live_private.idempotency_records_v1
    where expires_at <= clock_timestamp()
    order by expires_at
    limit p_limit
    for update skip locked
  )
  delete from founder_live_private.idempotency_records_v1 as target
  using expired_keys
  where target.scope_version = expired_keys.scope_version
    and target.purpose = expired_keys.purpose
    and target.release_hash = expired_keys.release_hash
    and target.artifact_hash = expired_keys.artifact_hash
    and target.source_set_hash = expired_keys.source_set_hash
    and target.response_contract_version = expired_keys.response_contract_version
    and target.subject_digest = expired_keys.subject_digest
    and target.idempotency_key_digest = expired_keys.idempotency_key_digest;
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;`);

function withoutCertifiedFounderLivePurge(text) {
  const definitions = [...text.matchAll(/create\s+function\s+public\.backyrd_founder_live_idempotency_purge_expired_v1\s*\(p_limit\s+integer\s+default\s+500\)[\s\S]*?\$\$\s*;/gi)];
  if (definitions.length !== 1 || canonicalSql(definitions[0][0]) !== certifiedFounderLivePurge) return text;
  const acl = normalizedStatements(text).map((statement) => statement.toLowerCase()).filter((statement) =>
    /^(?:grant|revoke)\b/.test(statement) && statement.includes("backyrd_founder_live_idempotency_purge_expired_v1"));
  const expectedAcl = [
    `revoke all on function ${founderLivePurgeSignature} from public, anon, authenticated`,
    `grant execute on function ${founderLivePurgeSignature} to service_role`,
  ].sort();
  if (JSON.stringify(acl.sort()) !== JSON.stringify(expectedAcl)) return text;
  const remainder = text.replace(definitions[0][0], "");
  if (/\b(?:delete\s+from|update|truncate)\s+founder_live_private\.idempotency_records_v1\b/i.test(remainder)) return text;
  return remainder;
}

export function isDestructiveMigration(text) {
  const statements = normalizedStatements(withoutCertifiedFounderLivePurge(text));
  for (const statement of statements) {
    if (!destructivePattern.test(statement)) continue;
    const replacement = statement.match(/^alter table ([a-z0-9_."]+) drop constraint(?: if exists)? ([a-z0-9_"]+)$/i);
    if (replacement) {
      const [, relation, constraint] = replacement;
      const addPattern = new RegExp(`^alter table ${relation.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} add constraint ${constraint.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} (?:check|exclude using gist) \\(`, "i");
      if (statements.some((candidate) => addPattern.test(candidate))) continue;
    }
    return true;
  }
  return false;
}

const approvedDiscoveryCounterMigrations = new Map([["supabase/migrations/20261012152228_world_knowledge_open_discovery_v2_3.sql", "79032ec9dc2ba5b1827772cd7f98f4a3f6a24cd4511d11a1e1f9a6548b6ee0d4"], ["supabase/migrations/20261014072400_world_knowledge_scoped_experience_cards_v2_4.sql", "52aa079748137e3edefa0dd6cac3f840ca75fa2d3f2272a5704b069fca5eb639"]]);
const discoveryCounterScope = "EXPIRED_ACTOR_SCOPED_DISCOVERY_PREPARATION_COUNTERS_ONLY";

function isApprovedDiscoveryCounterEntry(entry) {
  return entry?.scope === discoveryCounterScope
    && approvedDiscoveryCounterMigrations.has(entry.path)
    && approvedDiscoveryCounterMigrations.get(entry.path) === entry.sha256;
}

// Human approval applies only to these reviewed bytes, never to future SQL.
const approvedSpotEventMigration = Object.freeze({
  path: "supabase/migrations/20261018015918_spot_event_authoring_v1.sql",
  sha256: "e1d5608ce05a1149c16f2aac2220a7d8f313dfd83181f9c34440492d9c2e820b",
  scope: "GENERATED_FUTURE_EVENT_OCCURRENCES_OUTSIDE_SERIES_ONLY",
});
function isApprovedSpotEventEntry(entry) {
  return entry?.path === approvedSpotEventMigration.path
    && entry?.sha256 === approvedSpotEventMigration.sha256
    && entry?.scope === approvedSpotEventMigration.scope;
}

const isApprovedNuknukActivityRetention = entry =>
  entry?.path === NUKNUK_ACTIVITY_MIGRATION.path
  && entry.sha256 === NUKNUK_ACTIVITY_MIGRATION.sha256
  && entry.scope === "NUKNUK_ACTIVITY_OLDER_THAN_SEVEN_DAYS_ONLY";

const isApprovedBetaFeedbackRetention = entry =>
  entry?.path === "supabase/migrations/20261130092504_nuknuk_beta_feedback.sql"
  && entry.sha256 === "ad3d8007f35023ca4aeef5b9df1c0d2856e157266e9b4c36592c297ca9bf6bf7"
  && entry.scope === "BETA_FEEDBACK_CONSENT_ERASURE_AND_30_DAY_RETENTION_ONLY";

const isApprovedCommunityRemoval = entry => entry?.path===COMMUNITY_CONTENT_MIGRATION.path
 && entry.sha256===COMMUNITY_CONTENT_MIGRATION.sha256 && entry.scope==='ADMIN_COMMUNITY_CONTENT_REMOVAL_RPC_ONLY';

const isApprovedMediaCleanup = entry => entry?.scope==='DELETED_SOURCE_PRIVATE_MEDIA_BINDINGS_AND_EXPIRED_RATE_COUNTERS_ONLY'
 && MODERATION_MEDIA_MIGRATIONS.some(m=>m.path===entry.path && m.sha256===entry.sha256);

const isApprovedMediaCutover = entry => entry?.scope==='PROTECTED_MEDIA_TRANSPORT_AND_EXISTING_TWO_PHASE_PHOTO_DELETE_ONLY'
 && MODERATION_MEDIA_CUTOVER_MIGRATIONS.some(m=>m.path===entry.path && m.sha256===entry.sha256);

export function isAuthorizedBoundedMigration(path, text, trustAnchor) {
  const entries = trustAnchor.authorizedBoundedMigrations;
  if (!Array.isArray(entries)) return false;
  const match = entries.find((entry) => entry?.path === path);
  const acceptedScope = (match?.scope === "FEEDBACK_RPC_IDENTITY_REPLACEMENT_ONLY"
    && path === DECISION_FEEDBACK_IDENTITY_MIGRATION.path && match.sha256 === DECISION_FEEDBACK_IDENTITY_MIGRATION.sha256) || isApprovedNuknukActivityRetention(match) || isApprovedBetaFeedbackRetention(match) || isApprovedSpotEventEntry(match) || isApprovedCommunityRemoval(match)
    || isApprovedDiscoveryCounterEntry(match) || isApprovedMediaCleanup(match) || isApprovedMediaCutover(match)
    || match?.scope === "CONSENT_ERASURE_AND_EXPIRED_PRIVATE_IDEMPOTENCY_ONLY"
    || (match?.scope === "EXPIRED_PRIVATE_AI_INTENT_CACHE_ONLY"
      && path === "supabase/migrations/20261003111539_decision_ai_intent_cache_v1.sql")
    || (match?.scope === "EXPIRED_PRIVATE_AI_QUERY_CACHE_ONLY"
      && path === "supabase/migrations/20261003160222_decision_ai_query_cache_v1.sql"
      && match.sha256 === "02b6a2541629fde1ec767fe9851d353fa8bd4f08c6a90bbef72033d12cf45d3b");
  if (!match || typeof match.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(match.sha256)
    || !acceptedScope) return false;
  return createHash("sha256").update(text, "utf8").digest("hex") === match.sha256;
}

export function classifyChange({ root, context, policy }) {
  const statusLines = git(root, ["diff", "--name-status", `${context.baseSha}..${context.headSha}`]).split("\n").filter(Boolean);
  const changes = statusLines.map((line) => {
    const [status, first, second] = line.split("\t");
    return { status, path: second ?? first };
  });
  const changedFiles = changes.map(({ path }) => path);
  let trustAnchor;
  try {
    trustAnchor = JSON.parse(git(root, ["show", `${context.baseSha}:${policy.decisionTrustAnchor}`]));
  } catch {
    // One-time authority transitions may introduce the new anchor in the
    // candidate. Decision source prefixes still fail closed independently.
    trustAnchor = JSON.parse(git(root, ["show", `${context.headSha}:${policy.decisionTrustAnchor}`]));
  }
  if (!Array.isArray(trustAnchor.protectedSemanticSourceSet?.paths) || trustAnchor.protectedSemanticSourceSet.paths.length === 0) {
    throw new Error("decision_trust_anchor_invalid");
  }
  // The exact Founder/CTO-approved migration is introduced by this PR, so it
  // cannot yet appear in the base anchor. Import only its independently pinned
  // path, hash and scope from the candidate; all other authority stays on base.
  const candidateAnchor = JSON.parse(git(root, ["show", `${context.headSha}:${policy.decisionTrustAnchor}`]));
  trustAnchor.authorizedBoundedMigrations=[...(trustAnchor.authorizedBoundedMigrations??[]),
    ...(candidateAnchor.authorizedBoundedMigrations??[]).filter(entry=>isApprovedCommunityRemoval(entry)||isApprovedMediaCleanup(entry)||isApprovedMediaCutover(entry))];
  const approvedQueryCache = candidateAnchor.authorizedBoundedMigrations?.find((entry) =>
    entry?.path === "supabase/migrations/20261003160222_decision_ai_query_cache_v1.sql"
    && entry.sha256 === "02b6a2541629fde1ec767fe9851d353fa8bd4f08c6a90bbef72033d12cf45d3b"
    && entry.scope === "EXPIRED_PRIVATE_AI_QUERY_CACHE_ONLY");
  if (approvedQueryCache) {
    trustAnchor.authorizedBoundedMigrations = [
      ...(trustAnchor.authorizedBoundedMigrations ?? []), approvedQueryCache,
    ];
  }
  // Import only the two exact, separately authorized counter-cleanup files.
  const approvedDiscoveryCounters = (candidateAnchor.authorizedBoundedMigrations ?? [])
    .filter(isApprovedDiscoveryCounterEntry);
  trustAnchor.authorizedBoundedMigrations = [
    ...(trustAnchor.authorizedBoundedMigrations ?? []), ...approvedDiscoveryCounters,
  ];
  // The human-approved candidate is not yet present in Main's authority.
  // Import only its independently pinned path, hash and bounded scope.
  const approvedSpotEvents = (candidateAnchor.authorizedBoundedMigrations ?? []).filter(isApprovedSpotEventEntry);
  trustAnchor.authorizedBoundedMigrations = [
    ...(trustAnchor.authorizedBoundedMigrations ?? []), ...approvedSpotEvents,
    ...(candidateAnchor.authorizedBoundedMigrations ?? []).filter(isApprovedNuknukActivityRetention),
    ...(candidateAnchor.authorizedBoundedMigrations ?? []).filter(isApprovedBetaFeedbackRetention),
  ];
  const protectedDecisionPaths = new Set(trustAnchor.protectedSemanticSourceSet?.paths ?? []);
  const newMigrations = changes.filter(({ status, path }) => status === "A" && path.startsWith("supabase/migrations/"));
  const migrationMutations = changes.filter(({ status, path }) => status !== "A" && path.startsWith("supabase/migrations/"));
  let migrationCorrection = null;
  try { migrationCorrection = validatePendingMigrationCorrection({ root, baseSha: context.baseSha, headSha: context.headSha, changes }); } catch { /* surfaced below */ }
  const correctedMigrationPaths = new Set(migrationCorrection ? [migrationCorrection.migration.path] : []);
  const unauthorizedMigrationMutations = migrationMutations.filter(({ path }) => !correctedMigrationPaths.has(path));
  const migrationTexts = [...newMigrations, ...migrationMutations.filter(({ path }) => correctedMigrationPaths.has(path))]
    .map(({ path }) => ({ path, text: gitBlob(root, `${context.headSha}:${path}`) }));
  const migrationText = migrationTexts.map(({ text }) => text).join("\n");
  const productRuntimeMigration = migrationTexts.some(({ text }) =>
    /\b(?:create(?:\s+or\s+replace)?|alter|drop)\s+function\s+public\.backyrd_decision_vnext_product_/i.test(text));
  const testDeletion = changes.some(({ status, path }) => status === "D" && (path.includes("/test/") || /(?:^|\.)test\.[cm]?[jt]sx?$/.test(path)));
  const decisionConsumer = changedFiles.some((path) => startsWithAny(path, policy.decisionConsumerPrefixes ?? []));
  const pipelineControl = changedFiles.some((path) => startsWithAny(path, policy.decisionPipelineControlPrefixes ?? []));
  const unknown = changedFiles.some((path) => !startsWithAny(path, policy.knownRepositoryPrefixes ?? []));
  const workflowChange = changedFiles.some((path) => path.startsWith(".github/workflows/") || path === "package.json" || path === "package-lock.json");
  const supplyChain = changedFiles.some((path) => dependencyManifestPattern.test(path)
    || dependencyLockPattern.test(path)
    || path.startsWith(".github/workflows/"));
  const receiptOnly = classifyReleaseReceiptChange({ root, baseSha: context.baseSha, headSha: context.headSha, changedFiles });
  const shippedProductionState = changedFiles.includes("delivery/production-state.json");
  const deploymentControl = shippedProductionState || changedFiles.some((path) => path.startsWith("scripts/deployment/") || path.startsWith("supabase/production/") || path === ".github/workflows/supabase-production.yml");
  const documentationOnly = changedFiles.length > 0 && changedFiles.every(provablyNonExecutableDocumentation);
  const machineReadableDocumentation = changedFiles.some((path) => path.startsWith("docs/") && !path.endsWith(".md"));
  const integrationControl = changedFiles.some((path) => startsWithAny(path, policy.integrationControlPrefixes ?? []));
  const privilegedServer = changedFiles.some((path) => startsWithAny(path, policy.privilegedServerPrefixes ?? []));
  const boundedScopeChanged = Boolean(candidateAnchor.boundedDeliveryScope && JSON.stringify(candidateAnchor.boundedDeliveryScope) !== JSON.stringify(trustAnchor.boundedDeliveryScope));
  const productRelease = boundedScopeChanged || productRuntimeMigration || privilegedServer || (shippedProductionState && !receiptOnly) || changedFiles.some((path) => startsWithAny(path, policy.productReleasePrefixes ?? []));
  const retiredChanges = changes.filter(({ path }) => startsWithAny(path, policy.retiredPrefixes ?? []));
  const retiredMutation = retiredChanges.some(({ status }) => status !== "D");

  const flags = {
    receiptOnly: Boolean(receiptOnly),
    mobile: changedFiles.some((path) => startsWithAny(path, policy.surfacePrefixes.mobile)),
    web: changedFiles.some((path) => startsWithAny(path, policy.surfacePrefixes.web)),
    admin: changedFiles.some((path) => startsWithAny(path, policy.surfacePrefixes.admin)),
    shared: changedFiles.some((path) => startsWithAny(path, policy.surfacePrefixes.shared)),
    user: changedFiles.some((path) => startsWithAny(path, policy.surfacePrefixes.user ?? [])),
    world: changedFiles.some((path) => startsWithAny(path, policy.surfacePrefixes.world ?? [])),
    database: boundedScopeChanged || changedFiles.some((path) => startsWithAny(path, [...policy.databasePrefixes, ...(policy.databaseControlPrefixes ?? [])])),
    privilegedServer,
    authorizationBoundary: changedFiles.some((path) => startsWithAny(path, policy.authorizationPrefixes)) || migrationSecurityPattern.test(migrationText),
    decisionSemantics: changedFiles.some((path) => protectedDecisionPaths.has(path) || startsWithAny(path, policy.decisionSemanticPrefixes)),
    decisionEvaluation: productRuntimeMigration || changedFiles.some((path) => startsWithAny(path, policy.decisionEvaluationPrefixes)) || decisionConsumer,
    decisionConsumer,
    pipelineControl,
    testDeletion,
    unknown,
    workflowChange,
    supplyChain,
    deploymentControl,
    fullScopeRouting: false,
    documentationOnly,
    machineReadableDocumentation,
    integrationControl,
    productRelease,
    retiredSystem: retiredChanges.length > 0,
    retiredMutation,
    deliveryControl: changedFiles.some((path) => startsWithAny(path, policy.deliveryControlPrefixes)),
    releaseEvidence: changedFiles.some((path) => startsWithAny(path, policy.releaseEvidencePrefixes)),
    destructive: migrationTexts.some(({ path, text }) => isDestructiveMigration(text) && !isAuthorizedBoundedMigration(path, text, trustAnchor)),
    migrationMutation: unauthorizedMigrationMutations.length > 0,
  };
  const classes = [
    ...(flags.mobile ? ["mobile"] : []),
    ...(flags.web ? ["web"] : []),
    ...(flags.admin ? ["admin"] : []),
    ...(flags.shared ? ["shared-contract"] : []),
    ...(flags.user ? ["user-intelligence"] : []),
    ...(flags.world ? ["world-knowledge"] : []),
    ...(flags.database ? [flags.authorizationBoundary ? "authorization-boundary" : newMigrations.length ? "database-additive" : "database-control"] : []),
    ...(flags.privilegedServer ? ["privileged-server"] : []),
    ...(flags.decisionSemantics ? ["decision-semantics"] : []),
    ...(!flags.decisionSemantics && flags.decisionEvaluation ? ["decision-evaluation"] : []),
    ...(flags.decisionConsumer ? ["decision-consumer-contract"] : []),
    ...(flags.pipelineControl ? ["decision-pipeline-control"] : []),
    ...(flags.testDeletion ? ["test-routing-change"] : []),
    ...(flags.unknown ? ["unknown-change"] : []),
    ...(flags.workflowChange ? ["workflow-or-package-control"] : []),
    ...(flags.supplyChain ? ["dependency-supply-chain"] : []),
    ...(flags.deploymentControl ? ["deployment-control"] : []),
    ...(flags.documentationOnly ? ["documentation-only"] : []),
    ...(flags.machineReadableDocumentation ? ["machine-readable-documentation-contract"] : []),
    ...(flags.integrationControl ? ["integration-control-plane"] : []),
    ...(flags.productRelease ? ["product-release"] : []),
    ...(flags.retiredSystem ? ["retired-system-removal"] : []),
    ...(flags.deliveryControl ? ["delivery-control"] : []),
    ...(flags.releaseEvidence ? ["release-evidence"] : []),
    ...(flags.destructive ? ["destructive-production-operation"] : []),
  ];
  return {
    schemaVersion: "backyrd-change-plan-v2",
    context,
    receiptOnly,
    releaseCertification: releaseCertificationScope(flags),
    changedFiles: unique(changedFiles),
    classes: unique(classes.length ? classes : ["repository-only"]),
    flags,
    newMigrations: newMigrations.map(({ path }) => path).sort(),
    migrationMutations: migrationMutations.map(({ status, path }) => ({ status, path })),
    migrationCorrection: migrationCorrection ? { id: migrationCorrection.id, path: migrationCorrection.path,
      migration: migrationCorrection.migration } : null,
    requiredGates: unique([
      "repository-security",
      ...(flags.mobile ? ["mobile"] : []),
      ...(flags.web ? ["web"] : []),
      ...(flags.admin ? ["admin"] : []),
      ...(flags.shared ? ["shared"] : []),
      ...(flags.user ? ["user"] : []),
      ...(flags.world ? ["world"] : []),
      ...(flags.database ? ["database"] : []),
      ...(flags.decisionSemantics || flags.decisionEvaluation ? ["decision"] : []),
      ...(flags.supplyChain ? ["supply-chain"] : []),
      ...(flags.deliveryControl || flags.releaseEvidence || flags.privilegedServer || flags.pipelineControl || flags.testDeletion || flags.workflowChange || flags.machineReadableDocumentation || flags.integrationControl || flags.unknown ? ["delivery-policy"] : []),
      ...(flags.productRelease ? ["release-certification"] : []),
    ]),
    blockedReasons: unique([
      ...(flags.migrationMutation ? ["published_migration_mutation"] : []),
      ...(flags.destructive ? ["destructive_migration_requires_separate_founder_cto_authorization"] : []),
      ...(flags.unknown ? ["unknown_path_requires_explicit_risk_classification"] : []),
      ...(flags.retiredMutation ? ["retired_system_is_read_only_and_may_only_be_deleted"] : []),
    ]),
  };
}

// Reuse PR runtime *test* results for known publication-only edits. This does
// not relabel an artifact or authorize production. Main always seals its own
// exact tree, and production independently requires a real Main certificate.
const publicationOnlyPrDelta = (plan) => !plan.flags?.testDeletion
  && plan.changedFiles.length > 0
  && plan.changedFiles.every(path => /^docs\/operations\/.*\.md$/.test(path)
    || [".github/workflows/manual-product-artifact-certification.yml",
      "scripts/ci/release-process-optimization.test.mjs",
      "scripts/ci/publish-certified-ios.mjs", "scripts/ci/publish-certified-ios.test.mjs",
      "scripts/ci/release-backend.mjs", "scripts/ci/release-backend.test.mjs"].includes(path));

export function applyVerifiedGateResume({ fullPlan, deltaPlan, resume }) {
  if (!resume?.eligible) return fullPlan;
  if (resume.baseSha !== fullPlan.context.baseSha || resume.headSha !== fullPlan.context.headSha
    || deltaPlan.context.baseSha !== resume.previousHeadSha || deltaPlan.context.headSha !== resume.headSha) {
    throw new Error("gate_resume_plan_identity_mismatch");
  }
  const prior = new Set(resume.successfulGates ?? []);
  const delta = new Set(deltaPlan.requiredGates);
  const candidateTestReuse = fullPlan.context.eventName === "pull_request"
    && publicationOnlyPrDelta(deltaPlan)
    && resume.actualSuccessfulGates?.includes("release-certification");
  // Exact-Main artifacts never inherit a prior source identity. Only an actual
  // successful PR certification job can cover unchanged PR runtime test inputs.
  const identityBoundGates = new Set(["repository-security", ...(candidateTestReuse ? [] : ["release-certification"])]);
  // An ancestor's aggregate green result covers only its old routing rules.
  // Re-evaluate every selected gate when the rules themselves change.
  const routingControlChanged = deltaPlan.changedFiles.some(path => [
    "delivery/change-policy.json", "scripts/ci/classify-change.mjs",
    "scripts/ci/resolve-prior-gates.mjs", "scripts/ci/release-receipt-change.mjs", "scripts/ci/release-certification-scope.mjs", ".github/workflows/risk-gate.yml",
  ].includes(path));
  const reusable = routingControlChanged ? [] : fullPlan.requiredGates.filter((gate) => !identityBoundGates.has(gate) && (!delta.has(gate) || (gate === "release-certification" && candidateTestReuse)) && prior.has(gate));
  const reused = new Set(reusable);
  return {
    ...fullPlan,
    requiredGates: fullPlan.requiredGates.filter((gate) => !reused.has(gate)),
    gateResume: {
      contractVersion: "backyrd.incremental-gate-resume@1.0",
      previousHeadSha: resume.previousHeadSha,
      previousTree: resume.previousTree,
      deltaChangedFiles: deltaPlan.changedFiles,
      deltaRequiredGates: deltaPlan.requiredGates,
      priorSuccessfulGates: [...prior].sort(),
      reusedGates: reusable,
      candidateCertificationTestReuse: reusable.includes("release-certification")
        ? { kind: "PR_TEST_RESULTS_ONLY", productionArtifactAuthorized: false, freshMainCertificationRequired: true } : null,
    },
  };
}

const parseArgs = (argv) => Object.fromEntries(argv.reduce((items, value, index) => {
  if (value.startsWith("--")) items.push([value.slice(2), argv[index + 1]]);
  return items;
}, []));

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const root = resolve(args.root ?? new URL("../..", import.meta.url).pathname);
    const policy = JSON.parse(readFileSync(resolve(root, "delivery/change-policy.json"), "utf8"));
    const context = resolveChangeContext({
      root,
      eventName: args["event-name"] ?? "local",
      baseSha: args["base-sha"],
      headSha: args["head-sha"] ?? "HEAD",
      checkoutSha: args["checkout-sha"] ?? "HEAD",
      canonicalMainRef: args["canonical-main-ref"] ?? "refs/remotes/origin/main",
    });
    const fullPlan = classifyChange({ root, context, policy });
    let plan = fullPlan;
    if (args["resume-evidence"]) {
      const resume = JSON.parse(readFileSync(resolve(args["resume-evidence"]), "utf8"));
      if (resume.eligible) {
        const deltaPlan = classifyChange({ root, context: { ...context, baseSha: resume.previousHeadSha }, policy });
        plan = applyVerifiedGateResume({ fullPlan, deltaPlan, resume });
      }
    }
    if (args.output) {
      const { writeFileSync } = await import("node:fs");
      writeFileSync(resolve(args.output), `${JSON.stringify(plan, null, 2)}\n`, { flag: "w" });
    }
    process.stdout.write(`${JSON.stringify(plan)}\n`);
    if (plan.blockedReasons.length) process.exitCode = 2;
  } catch (error) {
    process.stderr.write(`change_classification_blocked:${error.message}\n`);
    process.exitCode = 1;
  }
}
