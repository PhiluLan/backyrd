#!/usr/bin/env node
import { DEFERRED_BOOKING_MIGRATIONS as BOUNDED_DEFERRED, hasNuknukActivityRestoreIdentity as boundedRestoreVerified } from "./isolated-research-migration.mjs";
import { boundedSqlApplied, scopeBoundedSql } from "./bounded-sql-release.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { dirname, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync } from "node:fs";
import { isExactPreappliedPriorityReceipt } from "../ci/product-additive-migration-scope.mjs";

import { NOV14_ADMIN_MIGRATIONS, NOV16_EAT_MIGRATIONS } from "./preapplied-admin-ledger.mjs";
import { moodLearningAppliedReceipt, nuknukFailureAppliedReceipt, spotKnowledgeAppliedReceipt, adminFeedbackInboxAppliedReceipt, DECISION_FEEDBACK_IDENTITY_SCOPE, DECISION_FEEDBACK_IDENTITY_MIGRATION, decisionFeedbackIdentityAppliedReceipt, nuknukActivityAppliedReceipt, scopeNuknukActivityMigrations, analyticsPageviewsAppliedReceipt, scopeAnalyticsPageviewsMigrations, ANALYTICS_PAGEVIEWS_MIGRATION, spotSearchFreshnessAppliedReceipt, baselPlaceSourcesAppliedReceipt, baselOvertureAppliedReceipt, worldResearchBatchesAppliedReceipt, baselPlaceImportCreateAppliedReceipt, spotCategoryApprovalAppliedReceipt, spotCrawlerAppliedReceipt, crawlerApprovalAppliedReceipt, crawlerBasicsAppliedReceipt, crawlerShortlistAppliedReceipt, crawlerVisitAppliedReceipt, decisionContextTimeoutAppliedReceipt, decisionProductFeedbackAppliedReceipt } from "./isolated-research-migration.mjs";
import { betaSocialAppliedReceipt, scopeBetaSocialMigrations, BETA_SOCIAL_FUNCTIONS, ANALYTICS_PRIVACY_REPAIR_MIGRATION, analyticsPrivacyAppliedReceipt, betaSecurityAppliedReceipt, scopeBetaSecurityMigrations, seasonalEventAppliedReceipt, scopeSeasonalEventMigrations, regionalDecisionAppliedReceipt, scopeRegionalDecisionMigrations, AREA_RESERVATION_MIGRATION, areaReservationAppliedReceipt, ADMIN_CATEGORY_MIGRATION, adminCategoryAppliedReceipt, researchAppliedReceipt, scopeResearchMigrations, scopeVoltaMigrations, voltaAppliedReceipt, RESEARCH_SAFETY_MIGRATION, RESEARCH_RHASSOUL_MIGRATION, researchRhassoulAppliedReceipt, RESEARCH_SAFETY_DEFERRED_FUNCTION_CHANGES } from "./isolated-research-migration.mjs";

import { moderationInboxAppliedReceipt, decisionResultReadAppliedReceipt, reviewAbuseHoldAppliedReceipt, hasPreservedModerationCandidateProof, mediaCutoverNeedsOlderMigrationInsert, moderationMediaSnapshotPreparationAppliedReceipt, moderationMediaCutoverAppliedReceipt, moderationMediaAppliedReceipt, moderationChainAppliedReceipt, validateModerationFunctionBinding, contextV8TimeoutAppliedReceipt, communityContentAppliedReceipt, adminProfileAppliedReceipt, scopeBetaFeedbackMigrations, betaFeedbackAppliedReceipt } from './nuknuk-beta-feedback-release.mjs';

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const HASH = /^[0-9a-f]{64}$/;
const stable = (value) => {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;
  return JSON.stringify(value);
};

const git = (repo, args, options = {}) => execFileSync("git", ["-C", repo, ...args], {
  encoding: "utf8",
  stdio: options.stdio ?? ["ignore", "pipe", "pipe"],
}).trimEnd();

const parseArgs = (argv) => {
  const values = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (!value.startsWith("--")) throw new Error(`unexpected_argument:${value}`);
    const key = value.slice(2);
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) values[key] = true;
    else { values[key] = next; index += 1; }
  }
  return values;
};

const parseScalar = (source) => {
  const value = source.trim();
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^"(?:[^"\\]|\\.)*"$/.test(value)) return JSON.parse(value);
  if (/^\[.*\]$/.test(value)) return JSON.parse(value);
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  throw new Error(`unsupported_config_value:${value}`);
};

export function validateWeatherContextDeliveryScope({scope,appliedSocial,functions,authDeploy,retiredFunctions}) {
  if(!scope)return null;
  const selected=functions.find(item=>item.slug==="weather-context");
  if(scope.contractVersion!=="backyrd.weather-context-delivery-scope@1.0" || scope.executionAuthorized!==false
    || !appliedSocial || scope.appliedSocialSourceSha!==appliedSocial.sourceSha
    || scope.function?.slug!=="weather-context" || !HASH.test(scope.function?.sourceSetHash??"")
    || !selected?.deploy || selected.verifyJwt!==true || selected.sourceSetHash!==scope.function.sourceSetHash
    || authDeploy || retiredFunctions.length)throw new Error("weather_context_delivery_scope_invalid");
  return "weather-context";
}

export const parseSupabaseFunctionConfig = (source) => {
  const functions = new Map();
  const globalLines = [];
  let current = null;
  for (const originalLine of source.split(/\r?\n/)) {
    const line = originalLine.trim();
    const section = line.match(/^\[functions\.([^\]]+)\]$/);
    if (section) {
      current = section[1];
      if (functions.has(current)) throw new Error(`duplicate_function_config:${current}`);
      functions.set(current, { slug: current, values: {}, normalizedLines: [] });
      continue;
    }
    if (/^\[[^\]]+\]$/.test(line)) current = null;
    if (!current) {
      if (line && !line.startsWith("#")) globalLines.push(line);
      continue;
    }
    if (!line || line.startsWith("#")) continue;
    const assignment = line.match(/^([A-Za-z0-9_]+)\s*=\s*(.+)$/);
    if (!assignment) throw new Error(`unsupported_function_config_line:${current}:${line}`);
    const [, key, raw] = assignment;
    const parsed = parseScalar(raw);
    functions.get(current).values[key] = parsed;
    functions.get(current).normalizedLines.push(`${key}=${stable(parsed)}`);
  }
  for (const item of functions.values()) {
    item.configHash = sha256(item.normalizedLines.sort().join("\n"));
    item.enabled = item.values.enabled !== false;
    item.verifyJwt = item.values.verify_jwt !== false;
    item.entrypoint = item.values.entrypoint;
    if (item.enabled && typeof item.entrypoint !== "string") throw new Error(`enabled_function_entrypoint_missing:${item.slug}`);
  }
  return { functions, globalHash: sha256(globalLines.join("\n")) };
};

const repositoryAt = (repo, ref) => {
  const files = new Set(git(repo, ["ls-tree", "-r", "--name-only", ref]).split("\n").filter(Boolean));
  const read = (path) => {
    if (!files.has(path)) throw new Error(`repository_file_missing:${ref}:${path}`);
    return execFileSync("git", ["-C", repo, "show", `${ref}:${path}`]);
  };
  return { files, read, text: (path) => read(path).toString("utf8") };
};

const productionAuthConfig = (tree) => {
  const path = "supabase/production/auth-config.json";
  if (!tree.files.has(path)) return null;
  const document = JSON.parse(tree.text(path));
  const baseKeys = [
    "site_url",
    "uri_allow_list",
    "password_min_length",
    "mailer_subjects_confirmation",
    "mailer_subjects_recovery",
    "mailer_templates_confirmation_content",
    "mailer_templates_recovery_content",
  ];
  const smtpKeys = ["smtp_admin_email", "smtp_host", "smtp_port", "smtp_user", "smtp_sender_name"];
  const allowedKeys = new Set([...baseKeys, ...smtpKeys, "password_hibp_enabled"]);
  if (document.version !== "backyrd-production-auth-config-v1") throw new Error("unsupported_production_auth_config_version");
  if (document.projectRef !== "hjgcrrzfjchzqoegcywn") throw new Error("production_auth_project_mismatch");
  if (!document.config || Array.isArray(document.config) || typeof document.config !== "object") throw new Error("production_auth_config_object_required");
  for (const key of Object.keys(document.config)) if (!allowedKeys.has(key)) throw new Error(`production_auth_config_key_not_allowed:${key}`);
  if (baseKeys.some((key) => !(key in document.config))) throw new Error("production_auth_config_required_key_missing");
  if (document.config.site_url !== "https://www.backyrd.ch") throw new Error("production_auth_site_url_invalid");
  if (document.config.uri_allow_list !== "https://www.backyrd.ch/auth/callback**,backyrd://auth/**") throw new Error("production_auth_redirect_scope_invalid");
  if (!Number.isInteger(document.config.password_min_length) || document.config.password_min_length < 8 || document.config.password_min_length > 72) throw new Error("production_auth_password_policy_invalid");
  if (smtpKeys.some((key) => key in document.config)) {
    if (document.config.smtp_admin_email !== "hello@backyrd.ch" || document.config.smtp_host !== "smtp.resend.com" || document.config.smtp_port !== "465" || document.config.smtp_user !== "resend" || document.config.smtp_sender_name !== "backyrd") throw new Error("production_auth_smtp_identity_invalid");
  }
  if ("password_hibp_enabled" in document.config && document.config.password_hibp_enabled !== true) throw new Error("production_auth_leaked_password_protection_must_be_enabled");
  for (const key of [...allowedKeys].filter((value) => !["password_min_length", "password_hibp_enabled"].includes(value))) {
    if (key in document.config && (typeof document.config[key] !== "string" || !document.config[key].trim())) throw new Error(`production_auth_config_value_invalid:${key}`);
  }
  return { path, sha256: sha256(tree.read(path)), values: document.config };
};

const productionMigrationRecovery = (tree, baseSha) => {
  const path = "supabase/production/pending-migration-recovery.json";
  if (!tree.files.has(path)) return null;
  const document = JSON.parse(tree.text(path));
  if (document.version !== "backyrd-pending-migration-recovery-v1") throw new Error("unsupported_migration_recovery_version");
  if (document.projectRef !== "hjgcrrzfjchzqoegcywn") throw new Error("migration_recovery_project_mismatch");
  if (document.failedCanonicalMainSha !== baseSha) throw new Error("migration_recovery_base_mismatch");
  if (!Number.isInteger(document.failedDeploymentRunId) || document.failedDeploymentRunId <= 0) throw new Error("migration_recovery_run_invalid");
  if (document.failureStage !== "BEFORE_MIGRATION_APPLY") throw new Error("migration_recovery_stage_invalid");
  if (!Array.isArray(document.migrations) || document.migrations.length === 0) throw new Error("migration_recovery_scope_required");
  const migrations = document.migrations.map((entry) => {
    if (!entry || typeof entry.path !== "string" || !/^supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/.test(entry.path)) throw new Error("migration_recovery_path_invalid");
    if (typeof entry.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(entry.sha256)) throw new Error("migration_recovery_hash_invalid");
    if (!tree.files.has(entry.path) || sha256(tree.read(entry.path)) !== entry.sha256) throw new Error(`migration_recovery_bytes_mismatch:${entry.path}`);
    return { path: entry.path, sha256: entry.sha256 };
  });
  if (new Set(migrations.map((entry) => entry.path)).size !== migrations.length) throw new Error("migration_recovery_duplicate_path");
  return {
    path,
    failedCanonicalMainSha: document.failedCanonicalMainSha,
    failedDeploymentRunId: document.failedDeploymentRunId,
    migrations,
  };
};

const productionPreappliedMigrationImport = (tree, baseSha) => {
  const path = "supabase/production/preapplied-migration-import.json";
  if (!tree.files.has(path)) return null;
  const document = JSON.parse(tree.text(path));
  if (document.version !== "backyrd-preapplied-migration-import-v2") throw new Error("unsupported_preapplied_migration_import_version");
  if (document.projectRef !== "hjgcrrzfjchzqoegcywn") throw new Error("preapplied_migration_project_mismatch");
  if (document.canonicalBaseSha !== baseSha) throw new Error("preapplied_migration_base_mismatch");
  if (document.remoteState !== "REMOTE_UP_TO_DATE") throw new Error("preapplied_migration_remote_state_invalid");
  if (document.authorization !== "Founder-authorized Events V1 evidence re-certification") throw new Error("preapplied_migration_authorization_invalid");
  if (typeof document.verifiedAt !== "string" || !/^2026-09-06T\d{2}:\d{2}:\d{2}Z$/.test(document.verifiedAt)) throw new Error("preapplied_migration_verified_at_invalid");
  const evidence = document.productionEvidence;
  if (!evidence || evidence.migrationLedger !== "STATEMENT_CONTENT_MATCH" || evidence.externalEventSourcesEnabled !== false) throw new Error("preapplied_migration_production_evidence_invalid");
  if (!Number.isInteger(evidence.applicationSchemaEntryCount) || evidence.applicationSchemaEntryCount <= 0) throw new Error("preapplied_migration_schema_count_invalid");
  for (const key of ["applicationSchemaSha256", "publicAclSha256"]) {
    if (typeof evidence[key] !== "string" || !/^[0-9a-f]{64}$/.test(evidence[key])) throw new Error(`preapplied_migration_${key}_invalid`);
  }
  if (tree.text("supabase/canonical/application-schema-events-v1.sha256").trim() !== evidence.applicationSchemaSha256) throw new Error("preapplied_migration_schema_contract_mismatch");
  if (tree.text("supabase/canonical/public-acl-events-v1.sha256").trim() !== evidence.publicAclSha256) throw new Error("preapplied_migration_acl_contract_mismatch");
  if (!Array.isArray(document.migrations) || document.migrations.length === 0) throw new Error("preapplied_migration_scope_required");
  const migrations = document.migrations.map((entry) => {
    if (!entry || typeof entry.path !== "string" || !/^supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/.test(entry.path)) throw new Error("preapplied_migration_path_invalid");
    if (typeof entry.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(entry.sha256)) throw new Error("preapplied_migration_hash_invalid");
    if (!Number.isInteger(entry.productionStatementCount) || entry.productionStatementCount <= 0) throw new Error("preapplied_migration_statement_count_invalid");
    if (typeof entry.productionStatementSha256 !== "string" || !/^[0-9a-f]{64}$/.test(entry.productionStatementSha256)) throw new Error("preapplied_migration_statement_hash_invalid");
    if (!tree.files.has(entry.path) || sha256(tree.read(entry.path)) !== entry.sha256) throw new Error(`preapplied_migration_bytes_mismatch:${entry.path}`);
    return {
      path: entry.path,
      sha256: entry.sha256,
      productionStatementCount: entry.productionStatementCount,
      productionStatementSha256: entry.productionStatementSha256,
    };
  });
  if (new Set(migrations.map((entry) => entry.path)).size !== migrations.length) throw new Error("preapplied_migration_duplicate_path");
  return { path, evidence, migrations };
};

// One-time reconciliation of the 13 Founder-authorized Product migrations
// already recorded in Production. This observes history; it never repairs it.
const productPreappliedMigrationImport = (tree, baseSha) => {
  const path = "supabase/production/preapplied-product-migrations-v1.json";
  const document = JSON.parse(tree.text(path));
  if (document.version !== "backyrd-preapplied-product-migrations-v1"
    || document.projectRef !== "hjgcrrzfjchzqoegcywn"
    || document.canonicalBaseSha !== baseSha
    || document.observation !== "READ_ONLY_PRODUCTION_LEDGER_NOT_APPLY_RECEIPT"
    || document.restoreProbe !== "NOT_PERFORMED_FOUNDER_RISK_ACCEPTED"
    || !/^2026-09-19T\d{2}:\d{2}:\d{2}Z$/.test(document.observedAt ?? "")
    || document.remoteMigrationCount !== 152
    || document.remoteMigrationTip !== "20260919090423"
    || !Number.isSafeInteger(document.backupRunId) || document.backupRunId <= 0) {
    throw new Error("product_preapplied_observation_invalid");
  }
  if (!Array.isArray(document.migrations) || document.migrations.length !== 13) {
    throw new Error("product_preapplied_scope_invalid");
  }
  const migrations = document.migrations.map((entry) => {
    if (!/^supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/.test(entry?.path ?? "")
      || !HASH.test(entry?.sha256) || !Number.isInteger(entry?.productionStatementCount)
      || entry.productionStatementCount < 1 || !HASH.test(entry?.productionStatementSha256)
      || !tree.files.has(entry.path) || sha256(tree.read(entry.path)) !== entry.sha256) {
      throw new Error(`product_preapplied_migration_identity_invalid:${entry?.path ?? "missing"}`);
    }
    return entry;
  });
  if (new Set(migrations.map(({ path: migrationPath }) => migrationPath)).size !== 13) {
    throw new Error("product_preapplied_duplicate_migration");
  }
  return { path, document, migrations };
};

const functionRetirementContract = (tree) => {
  const path = "supabase/production/function-retirements.json";
  if (!tree.files.has(path)) return null;
  const document = JSON.parse(tree.text(path));
  if (!["backyrd-function-retirements-v1", "backyrd-function-retirements-v2"].includes(document.version) || document.projectRef !== "hjgcrrzfjchzqoegcywn") throw new Error("function_retirement_contract_invalid");
  const cutover = document.version === "backyrd-function-retirements-v2";
  const requiredPreconditions = ["EXACT_POST_MERGE_MAIN_AND_ARTIFACT", "CURRENT_REMOTE_FUNCTION_IDENTITY_MATCHES", "PRODUCT_BACKEND_OFF_SMOKE_GREEN", "OLD_CLIENT_INCOMPATIBILITY_FAILS_CLOSED", "EXACT_MOBILE_OTA_AND_IPHONE_SMOKE_GREEN", "EMERGENCY_OFF_READY"];
  if (document.remoteState !== "NOT_QUERIED" || document.productionAction !== (cutover ? "DELETE_AFTER_VERIFIED_SINGLE_ROUTE_CUTOVER" : "NONE_NOT_AUTHORIZED")
    || document.executionAuthorized !== false || (cutover && JSON.stringify(document.requiredPreconditions) !== JSON.stringify(requiredPreconditions))) throw new Error("function_retirement_authority_open");
  if (!Array.isArray(document.retirements) || document.retirements.length === 0) throw new Error("function_retirement_scope_required");
  const retirements = document.retirements.map((entry) => {
    for (const key of ["slugSha256", "previousConfigHash", "previousSourceSetHash"]) if (!HASH.test(entry?.[key])) throw new Error(`function_retirement_hash_invalid:${key}`);
    if (entry.repositoryDisposition !== "DELETE_SOURCE_AND_CONFIG" || entry.reason !== (cutover ? "SINGLE_ROUTE_CUTOVER_WITH_UNPROVEN_HISTORICAL_CLIENT_USAGE" : "NO_ACTIVE_PRODUCT_CONSUMER")) throw new Error("function_retirement_disposition_invalid");
    return entry;
  });
  if (new Set(retirements.map(({ slugSha256 }) => slugSha256)).size !== retirements.length) throw new Error("function_retirement_duplicate_identity");
  return { path, retirements, productionAction: document.productionAction, requiredPreconditions: cutover ? requiredPreconditions : [] };
};

const sourceExtensions = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".wasm"];
const resolveLocalImport = (tree, importer, specifier) => {
  if (specifier.startsWith("/")) throw new Error(`absolute_local_import_forbidden:${importer}:${specifier}`);
  const initial = posix.normalize(posix.join(posix.dirname(importer), specifier));
  if (initial === ".." || initial.startsWith("../")) throw new Error(`dependency_escapes_repository:${importer}:${specifier}`);
  const emittedExtension = initial.match(/\.(?:mjs|cjs|js|jsx)$/)?.[0];
  const sourceStem = emittedExtension ? initial.slice(0, -emittedExtension.length) : initial;
  const emittedSourceCandidates = emittedExtension
    ? [".ts", ".tsx", ".mts", ".cts"].map((extension) => `${sourceStem}${extension}`)
    : [];
  const deploySource = /^packages\/(?:decision-vnext-core|user-intelligence-vnext-core|world-knowledge-core)\/dist\/(.+)\.js$/.exec(initial);
  const generatedSourceCandidate = deploySource ? [initial.replace("/dist/", "/src/").replace(/\.js$/, ".ts")] : [];
  const candidates = [initial, ...generatedSourceCandidate, ...emittedSourceCandidates, ...sourceExtensions.flatMap((extension) => [`${initial}${extension}`, `${initial}/index${extension}`])];
  const matches = [...new Set(candidates)].filter((candidate) => tree.files.has(candidate));
  if (matches.length !== 1) throw new Error(`${matches.length ? "ambiguous" : "unresolved"}_local_dependency:${importer}:${specifier}`);
  return matches[0];
};

const importsFor = (source, path) => {
  const specifiers = [];
  const staticPattern = /\b(?:import|export)\s+(?:type\s+)?(?:[^"'();]*?\s+from\s+)?["']([^"']+)["']/g;
  for (const match of source.matchAll(staticPattern)) specifiers.push(match[1]);
  const dynamicPattern = /\bimport\s*\(([^)]*)\)/g;
  for (const match of source.matchAll(dynamicPattern)) {
    const argument = match[1].trim();
    const literal = argument.match(/^(["'])([^"']+)\1$/);
    if (!literal) throw new Error(`non_literal_dynamic_dependency:${path}:${argument}`);
    specifiers.push(literal[2]);
  }
  const runtimeReadPattern = /\bDeno\.(?:readFile|readTextFile|open)\s*\(/;
  if (runtimeReadPattern.test(source)) throw new Error(`unbound_runtime_file_dependency:${path}`);
  return [...new Set(specifiers)];
};

const expandFunctionSourceSet = (tree, config) => {
  const entrypoint = posix.normalize(posix.join("supabase", config.entrypoint.replace(/^\.\//, "")));
  if (!tree.files.has(entrypoint)) throw new Error(`function_entrypoint_missing:${config.slug}:${entrypoint}`);
  const importMapPath = typeof config.values.import_map === "string"
    ? posix.normalize(posix.join("supabase", config.values.import_map.replace(/^\.\//, "")))
    : null;
  const aliases = new Map();
  const ambient = [];
  if (importMapPath) {
    const importMap = JSON.parse(tree.text(importMapPath));
    ambient.push(importMapPath);
    for (const [key, value] of Object.entries(importMap.imports ?? {})) aliases.set(key, { value, importer: importMapPath });
  }
  for (const candidate of [
    "supabase/functions/.npmrc",
    posix.join(posix.dirname(entrypoint), ".npmrc"),
    posix.join(posix.dirname(entrypoint), "deno.json"),
    posix.join(posix.dirname(entrypoint), "deno.jsonc"),
  ]) if (tree.files.has(candidate)) ambient.push(candidate);
  const denoConfigPath = posix.join(posix.dirname(entrypoint), "deno.json");
  if (tree.files.has(denoConfigPath)) {
    const denoConfig = JSON.parse(tree.text(denoConfigPath));
    for (const [key, value] of Object.entries(denoConfig.imports ?? {})) aliases.set(key, { value, importer: denoConfigPath });
  }
  if (config.values.static_files !== undefined) throw new Error(`static_files_require_explicit_dependency_support:${config.slug}`);

  const visited = new Set(ambient);
  const pending = [entrypoint];
  while (pending.length) {
    const path = pending.pop();
    if (visited.has(path)) continue;
    visited.add(path);
    const source = tree.text(path);
    for (let specifier of importsFor(source, path)) {
      let importer = path;
      if (aliases.has(specifier)) {
        const alias = aliases.get(specifier);
        specifier = alias.value;
        importer = alias.importer;
      }
      if (!specifier.startsWith(".")) continue;
      const dependency = resolveLocalImport(tree, importer, specifier);
      if (!visited.has(dependency)) pending.push(dependency);
    }
  }
  const files = [...visited].sort().map((path) => ({ path, sha256: sha256(tree.read(path)) }));
  return {
    files,
    sourceSetHash: sha256(stable({ configHash: config.configHash, files })),
    entrypoint,
    configHash: config.configHash,
    verifyJwt: config.verifyJwt,
  };
};

/** Read-only exact identity for reviewing a bounded function deployment. */
export function getFunctionSourceIdentity({repo,ref,slug}) {
  const tree=repositoryAt(repo,ref); const config=parseSupabaseFunctionConfig(tree.text("supabase/config.toml")).functions.get(slug);
  if(!config?.enabled)throw new Error(`function_not_enabled:${slug}`);
  return {slug,...expandFunctionSourceSet(tree,config)};
}

const diffEntries = (repo, base, head) => git(repo, ["diff", "--name-status", "--find-renames", base, head])
  .split("\n").filter(Boolean).map((line) => {
    const [status, first, second] = line.split("\t");
    return { status, paths: [first, second].filter(Boolean) };
  });

export const buildProductionPlan = ({ repo, baseSha, headSha }) => {
  const base = repositoryAt(repo, baseSha);
  const head = repositoryAt(repo, headSha);
  const baseConfig = parseSupabaseFunctionConfig(base.text("supabase/config.toml"));
  const headConfig = parseSupabaseFunctionConfig(head.text("supabase/config.toml"));
  const changes = diffEntries(repo, baseSha, headSha);
  const changedPaths = new Set(changes.flatMap((entry) => entry.paths));
  if (baseConfig.globalHash !== headConfig.globalHash) throw new Error("ambiguous_global_supabase_config_change");
  const state = head.files.has("delivery/production-state.json") ? JSON.parse(head.text("delivery/production-state.json")) : null;
  let beforeAuthConfig = productionAuthConfig(base);
  const afterAuthConfig = productionAuthConfig(head);
  // A scoped Auth deployment must not advance the global SQL/Function baseline.
  // Bind its independent receipt to the exact previously deployed source bytes.
  const appliedAuth = state?.supabase?.betaSecurityAuthRelease;
  if (appliedAuth) {
    let historical = null;
    try {
      if (!/^[0-9a-f]{40}$/.test(appliedAuth.sourceSha ?? "")) throw new Error();
      git(repo, ["merge-base", "--is-ancestor", appliedAuth.sourceSha, headSha]);
      historical = productionAuthConfig(repositoryAt(repo, appliedAuth.sourceSha));
    } catch { throw new Error("applied_auth_receipt_invalid"); }
    if (appliedAuth.status !== "APPLIED_AND_VERIFIED"
      || !historical || appliedAuth.path !== historical.path
      || appliedAuth.sha256 !== historical.sha256
      || JSON.stringify(appliedAuth.keys) !== JSON.stringify(["password_hibp_enabled"])
      || historical.values.password_hibp_enabled !== true
      || appliedAuth.verified?.password_hibp_enabled !== true
      || !Number.isSafeInteger(appliedAuth.deploymentRunId) || appliedAuth.deploymentRunId < 1
      || !HASH.test(appliedAuth.manifestHash ?? "")) throw new Error("applied_auth_receipt_invalid");
    beforeAuthConfig = historical;
  }
  const recoveryPath = "supabase/production/pending-migration-recovery.json";
  const preappliedImportPath = "supabase/production/preapplied-migration-import.json";
  const productPreappliedPath = "supabase/production/preapplied-product-migrations-v1.json";
  const retirementPath = "supabase/production/function-retirements.json";
  const recoveryChanged = changedPaths.has(recoveryPath);
  const preappliedImportChanged = changedPaths.has(preappliedImportPath);
  const productPreappliedChanged = changedPaths.has(productPreappliedPath);
  const retirementChanged = changedPaths.has(retirementPath);
  const migrationRecovery = recoveryChanged ? productionMigrationRecovery(head, baseSha) : null;
  const preappliedMigrationImport = preappliedImportChanged ? productionPreappliedMigrationImport(head, baseSha) : null;
  const productPreappliedImport = productPreappliedChanged ? productPreappliedMigrationImport(head, baseSha) : null;
  const retirementContract = retirementChanged ? functionRetirementContract(head) : null;
  if (recoveryChanged && changes.find((entry) => entry.paths.includes(recoveryPath))?.status !== "A") throw new Error("migration_recovery_must_be_additive");
  if (preappliedImportChanged && changes.find((entry) => entry.paths.includes(preappliedImportPath))?.status !== "A") throw new Error("preapplied_migration_import_must_be_additive");
  if (productPreappliedChanged && changes.find((entry) => entry.paths.includes(productPreappliedPath))?.status !== "A") throw new Error("product_preapplied_import_must_be_additive");
  if (retirementChanged && changes.find((entry) => entry.paths.includes(retirementPath))?.status !== "A") throw new Error("function_retirement_contract_must_be_additive");
  if ([migrationRecovery, preappliedMigrationImport, productPreappliedImport].filter(Boolean).length > 1) throw new Error("migration_release_modes_conflict");
  if (beforeAuthConfig && !afterAuthConfig) throw new Error("production_auth_config_removal_forbidden");
  const authConfig = afterAuthConfig
    ? {
        ...afterAuthConfig,
        deploy: !beforeAuthConfig || beforeAuthConfig.sha256 !== afterAuthConfig.sha256,
        previousSha256: beforeAuthConfig?.sha256 ?? null,
        keys: Object.keys(afterAuthConfig.values).filter((key) => !beforeAuthConfig || JSON.stringify(beforeAuthConfig.values[key]) !== JSON.stringify(afterAuthConfig.values[key])),
      }
    : null;

  const slugs = [...new Set([...baseConfig.functions.keys(), ...headConfig.functions.keys()])].sort();
  const functions = [];
  const retiredFunctions = [];
  const claimedRuntimePaths = new Set();
  for (const slug of slugs) {
    const beforeConfig = baseConfig.functions.get(slug);
    const afterConfig = headConfig.functions.get(slug);
    if (!afterConfig?.enabled) {
      if (beforeConfig?.enabled) {
        const before = expandFunctionSourceSet(base, beforeConfig);
        for (const item of before.files) claimedRuntimePaths.add(item.path);
        const slugSha256 = sha256(slug);
        const contract = retirementContract?.retirements.find((entry) => entry.slugSha256 === slugSha256);
        if (!contract || contract.previousConfigHash !== before.configHash || contract.previousSourceSetHash !== before.sourceSetHash) throw new Error(`function_retirement_requires_explicit_contract:${slug}`);
        retiredFunctions.push({ slug, slugSha256, previousConfigHash: before.configHash, previousSourceSetHash: before.sourceSetHash, productionAction: retirementContract.productionAction, requiredPreconditions: retirementContract.requiredPreconditions, executionAuthorized: false });
      }
      continue;
    }
    const after = expandFunctionSourceSet(head, afterConfig);
    const before = beforeConfig?.enabled ? expandFunctionSourceSet(base, beforeConfig) : null;
    for (const item of after.files) claimedRuntimePaths.add(item.path);
    for (const item of before?.files ?? []) claimedRuntimePaths.add(item.path);
    const deploy = !before || before.sourceSetHash !== after.sourceSetHash;
    functions.push({
      slug,
      deploy,
      reason: !before ? "NEW_ENABLED_FUNCTION" : deploy ? "BOUND_SOURCE_OR_CONFIG_CHANGED" : "UNCHANGED",
      ...after,
      previousSourceSetHash: before?.sourceSetHash ?? null,
    });
  }

  for (const path of changedPaths) {
    if (!path?.startsWith("supabase/functions/")) continue;
    if (claimedRuntimePaths.has(path)) continue;
    if (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path)) continue;
    throw new Error(`changed_edge_source_has_no_declared_deployment_scope:${path}`);
  }
  for (const path of changedPaths) {
    if (!path?.startsWith("supabase/production/")) continue;
    if (!["supabase/production/auth-config.json", recoveryPath, preappliedImportPath, productPreappliedPath, retirementPath].includes(path)) throw new Error(`unknown_production_config_scope:${path}`);
  }
  if ((retirementContract?.retirements.length ?? 0) !== retiredFunctions.length) throw new Error("function_retirement_contract_scope_mismatch");

  const migrations = [];
  for (const change of changes) {
    for (const path of change.paths.filter((value) => value?.startsWith("supabase/migrations/"))) {
      if (change.status !== "A") throw new Error(`published_migration_is_not_immutable:${change.status}:${path}`);
      if (!/^supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/.test(path)) throw new Error(`invalid_forward_migration_path:${path}`);
      migrations.push({ path, sha256: sha256(head.read(path)) });
    }
  }
  for (const migration of migrationRecovery?.migrations ?? []) {
    if (!base.files.has(migration.path) || sha256(base.read(migration.path)) !== migration.sha256) throw new Error(`migration_recovery_base_bytes_mismatch:${migration.path}`);
    if (!migrations.some((entry) => entry.path === migration.path)) migrations.push(migration);
  }
  migrations.sort((left, right) => left.path.localeCompare(right.path));
  const preappliedMigrations = preappliedMigrationImport?.migrations ?? productPreappliedImport?.migrations ?? [];
  const observedPriorityReceipt = head.files.has("delivery/product-authority-v1.json")
    ? JSON.parse(head.text("delivery/product-authority-v1.json"))
      .additiveProductMigrationScope?.preappliedPriorityReceipt ?? null
    : null;
  const priorityReceipt = (migrations.some((entry) => entry.path === observedPriorityReceipt?.path)
    || base.files.has(observedPriorityReceipt?.path))
    ? observedPriorityReceipt : null;
  if (priorityReceipt) {
    const priority = migrations.find((entry) => entry.path === priorityReceipt.path)
      ?? (base.files.has(priorityReceipt.path)
        ? { path: priorityReceipt.path, sha256: sha256(base.read(priorityReceipt.path)) } : null);
    if (!isExactPreappliedPriorityReceipt(priorityReceipt)
      || priority?.path !== priorityReceipt.path || priority?.sha256 !== priorityReceipt.sha256
      || preappliedMigrations.length > 0) throw new Error("product_priority_preapplied_receipt_invalid");
  }
  if (preappliedMigrationImport) {
    const planned = migrations.map((entry) => `${entry.path}:${entry.sha256}`).sort();
    const attested = preappliedMigrations.map((entry) => `${entry.path}:${entry.sha256}`).sort();
    if (JSON.stringify(planned) !== JSON.stringify(attested)) throw new Error("preapplied_migration_scope_mismatch");
  }
  if (productPreappliedImport) {
    const expectedPrefix = migrations.slice(0, 13).map(({ path, sha256: digest }) => `${path}:${digest}`);
    const observedPrefix = preappliedMigrations.map(({ path, sha256: digest }) => `${path}:${digest}`);
    if (migrations.length < 14 || JSON.stringify(expectedPrefix) !== JSON.stringify(observedPrefix)
      || migrations[12].path.slice(20, 34) !== productPreappliedImport.document.remoteMigrationTip) {
      throw new Error("product_preapplied_scope_mismatch");
    }
  }
  const preappliedPaths = new Set([...preappliedMigrations.map((entry) => entry.path), ...(priorityReceipt ? [priorityReceipt.path] : [])]);
  function bindPreappliedMigrations(expected, scope) {
    const present = expected.filter(({ path }) => head.files.has(path));
    if (present.length && (present.length !== expected.length
      || present.some(({ path, sha256: digest }) => sha256(head.read(path)) !== digest))) {
      throw new Error(scope + "_preapplied_source_mismatch");
    }
    for (const { path } of present) preappliedPaths.add(path);
    return present;
  }
  const preappliedNov14AdminMigrations = bindPreappliedMigrations(NOV14_ADMIN_MIGRATIONS, "nov14_admin");
  const preappliedNov16EatMigrations = bindPreappliedMigrations(NOV16_EAT_MIGRATIONS, "nov16_eat");
  const appliedResearch = researchAppliedReceipt(state, head.read, source => {
    try { git(repo,["merge-base","--is-ancestor",source,headSha]); return true; } catch { return false; }
  });
  if (appliedResearch) preappliedPaths.add(appliedResearch.migration.path);
  const appliedVolta = voltaAppliedReceipt(state, head.read, source => {
    try { git(repo,["merge-base","--is-ancestor",source,headSha]); return true; } catch { return false; }
  });
  for (const migration of appliedVolta?.migrations ?? []) preappliedPaths.add(migration.path);
  const appliedResearchSafety = researchAppliedReceipt(state, head.read, source => {
    try { git(repo,["merge-base","--is-ancestor",source,headSha]); return true; } catch { return false; }
  }, true);
  if (appliedResearchSafety) preappliedPaths.add(appliedResearchSafety.migration.path);
  const appliedResearchRhassoul = researchRhassoulAppliedReceipt(state, head.read, source => {
    try { git(repo,["merge-base","--is-ancestor",source,headSha]); return true; } catch { return false; }
  });
  if (appliedResearchRhassoul) preappliedPaths.add(appliedResearchRhassoul.migration.path);
  const appliedAdminCategory = adminCategoryAppliedReceipt(state, head.read, source => {
    try { git(repo,["merge-base","--is-ancestor",source,headSha]); return true; } catch { return false; }
  });
  if (appliedAdminCategory) preappliedPaths.add(appliedAdminCategory.migration.path);
  const appliedAreaReservation = areaReservationAppliedReceipt(state, head.read, source => {
    try { git(repo,["merge-base","--is-ancestor",source,headSha]); return true; } catch { return false; }
  });
  if (appliedAreaReservation) preappliedPaths.add(appliedAreaReservation.migration.path);
  const appliedRegionalDecision = regionalDecisionAppliedReceipt(state, head.read, source => {
    try { git(repo,["merge-base","--is-ancestor",source,headSha]); return true; } catch { return false; }
  });
  if (appliedRegionalDecision) preappliedPaths.add(appliedRegionalDecision.migration.path);
  const appliedSeasonalEvent = seasonalEventAppliedReceipt(state, head.read, source => {
    try { git(repo,["merge-base","--is-ancestor",source,headSha]); return true; } catch { return false; }
  });
  if (appliedSeasonalEvent) preappliedPaths.add(appliedSeasonalEvent.migration.path);
  const appliedBetaSecurity = betaSecurityAppliedReceipt(state,head.read,source=>{
    try {git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}
  });
  if(appliedBetaSecurity)preappliedPaths.add(appliedBetaSecurity.migration.path);
  const appliedAnalyticsPrivacy=analyticsPrivacyAppliedReceipt(state,head.read,source=>{
    try {git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}
  });
  if(appliedAnalyticsPrivacy)preappliedPaths.add(appliedAnalyticsPrivacy.migration.path);
  const appliedBetaSocial=betaSocialAppliedReceipt(state,head.read,source=>{
    try {git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}
  });
  if(appliedBetaSocial)preappliedPaths.add(appliedBetaSocial.migration.path);
  const appliedNuknukActivity = nuknukActivityAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedNuknukActivity) preappliedPaths.add(appliedNuknukActivity.migration.path);
  const appliedAnalyticsPageviews = analyticsPageviewsAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedAnalyticsPageviews) preappliedPaths.add(appliedAnalyticsPageviews.migration.path);
  const appliedSpotSearchFreshness = spotSearchFreshnessAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedSpotSearchFreshness) preappliedPaths.add(appliedSpotSearchFreshness.migration.path);
  const appliedBaselPlaceSources = baselPlaceSourcesAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedBaselPlaceSources) preappliedPaths.add(appliedBaselPlaceSources.migration.path);
  const appliedBaselOverture = baselOvertureAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedBaselOverture) preappliedPaths.add(appliedBaselOverture.migration.path);
  const appliedWorldResearchBatches = worldResearchBatchesAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedWorldResearchBatches) preappliedPaths.add(appliedWorldResearchBatches.migration.path);
  const appliedBaselPlaceImportCreate = baselPlaceImportCreateAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedBaselPlaceImportCreate) preappliedPaths.add(appliedBaselPlaceImportCreate.migration.path);
  const appliedSpotCategoryApproval = spotCategoryApprovalAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedSpotCategoryApproval) preappliedPaths.add(appliedSpotCategoryApproval.migration.path);
  const appliedSpotCrawler = spotCrawlerAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedSpotCrawler) preappliedPaths.add(appliedSpotCrawler.migration.path);
  const appliedCrawlerApproval = crawlerApprovalAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedCrawlerApproval) preappliedPaths.add(appliedCrawlerApproval.migration.path);
  const appliedCrawlerBasics = crawlerBasicsAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedCrawlerBasics) preappliedPaths.add(appliedCrawlerBasics.migration.path);
  const appliedCrawlerShortlist = crawlerShortlistAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedCrawlerShortlist) preappliedPaths.add(appliedCrawlerShortlist.migration.path);
  const appliedCrawlerVisit = crawlerVisitAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedCrawlerVisit) preappliedPaths.add(appliedCrawlerVisit.migration.path);
  const appliedDecisionContextTimeout = decisionContextTimeoutAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedDecisionContextTimeout) preappliedPaths.add(appliedDecisionContextTimeout.migration.path);
  const appliedDecisionProductFeedback = decisionProductFeedbackAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedDecisionProductFeedback) preappliedPaths.add(appliedDecisionProductFeedback.migration.path);
  const appliedDecisionFeedbackIdentity = decisionFeedbackIdentityAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedDecisionFeedbackIdentity) preappliedPaths.add(appliedDecisionFeedbackIdentity.migration.path);
  const appliedAdminFeedbackInbox = adminFeedbackInboxAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedAdminFeedbackInbox) preappliedPaths.add(appliedAdminFeedbackInbox.migration.path);
  const appliedSpotKnowledge = spotKnowledgeAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedSpotKnowledge) preappliedPaths.add(appliedSpotKnowledge.migration.path);
  const appliedNuknukFailure = nuknukFailureAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedNuknukFailure) preappliedPaths.add(appliedNuknukFailure.migration.path);
  const appliedMoodLearning = moodLearningAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  if (appliedMoodLearning) preappliedPaths.add(appliedMoodLearning.migration.path);
  const appliedBetaFeedback = betaFeedbackAppliedReceipt(state, head.read, source => {
    try { git(repo, ["merge-base", "--is-ancestor", source, headSha]); return true; } catch { return false; }
  });
  for (const migration of appliedBetaFeedback?.migrations ?? []) preappliedPaths.add(migration.path);
  const appliedAdminProfile=adminProfileAppliedReceipt(state,head.read,source=>{try{git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}});
  for(const migration of appliedAdminProfile?.migrations??[])preappliedPaths.add(migration.path);
  const appliedCommunityContent=communityContentAppliedReceipt(state,head.read,source=>{try{git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}});
  for(const migration of appliedCommunityContent?.migrations??[])preappliedPaths.add(migration.path);
  const appliedModerationChain=moderationChainAppliedReceipt(state,head.read,source=>{
    try{git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}
  });
  if(appliedModerationChain)for(const m of appliedModerationChain.migrations)preappliedPaths.add(m.path);
  const appliedReviewAbuse=reviewAbuseHoldAppliedReceipt(state,head.read,source=>{try{git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}});
  if(appliedReviewAbuse)for(const m of appliedReviewAbuse.migrations)preappliedPaths.add(m.path);
  const appliedMediaSnapshotPreparation=moderationMediaSnapshotPreparationAppliedReceipt(state,head.read,source=>{try{git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}});
  if(appliedMediaSnapshotPreparation)for(const m of appliedMediaSnapshotPreparation.migrations)preappliedPaths.add(m.path);
  const appliedMediaCutover=moderationMediaCutoverAppliedReceipt(state,head.read,source=>{try{git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}});
  if(appliedMediaCutover)for(const m of appliedMediaCutover.migrations)preappliedPaths.add(m.path);
  const appliedModerationMedia=moderationMediaAppliedReceipt(state,head.read,source=>{
    try{git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}
  });
  if(appliedModerationMedia)for(const m of appliedModerationMedia.migrations)preappliedPaths.add(m.path);
  const appliedContextV8Timeout=contextV8TimeoutAppliedReceipt(state,head.read,source=>{try{git(repo,["merge-base","--is-ancestor",source,headSha]);return true;}catch{return false;}});
  for(const migration of appliedContextV8Timeout?.migrations??[])preappliedPaths.add(migration.path);
  const appliedResultRead=decisionResultReadAppliedReceipt(state,head.read,source=>{try{git(repo,['merge-base','--is-ancestor',source,headSha]);return true;}catch{return false;}});
  for(const m of appliedResultRead?.migrations??[])preappliedPaths.add(m.path);
  const appliedInbox=moderationInboxAppliedReceipt(state,head.read,source=>{try{git(repo,['merge-base','--is-ancestor',source,headSha]);return true;}catch{return false;}});
  for(const m of appliedInbox?.migrations??[])preappliedPaths.add(m.path);
  for (const m of boundedSqlApplied(state,head.read,source=>{try{git(repo,['merge-base','--is-ancestor',source,headSha]);return true;}catch{return false;}})) preappliedPaths.add(m.path);
  const allPending = migrations.filter((entry) => !preappliedPaths.has(entry.path));
  const authority = head.files.has("delivery/product-authority-v1.json") ? JSON.parse(head.text("delivery/product-authority-v1.json")) : null;
  const boundedScope=authority?.boundedDeliveryScope??null;
  if(boundedScope&&Object.entries(authority).some(([key,value])=>value&&!key.startsWith("completed")&&key!=="boundedDeliveryScope"&&(/DeliveryScope$/.test(key)||key==='isolatedResearchMigrationScope'||key==='isolatedVoltaMigrationScope')))throw Error('bounded_sql_scope_conflict');
  const codeOnlyScope = authority?.codeOnlyDeliveryScope ?? null;
  if (authority?.spotKnowledgeDeliveryScope && (["nuknukActivityDeliveryScope", "codeOnlyDeliveryScope", "analyticsPageviewsDeliveryScope", "isolatedResearchMigrationScope", "isolatedVoltaMigrationScope", "betaSocialDeliveryScope", "betaSecurityDeliveryScope", "seasonalEventDeliveryScope", "regionalDecisionDeliveryScope", "weatherContextDeliveryScope"].some(key => authority[key]))) throw new Error("spot_knowledge_release_scope_conflict");
  const nuknukActivityScope = authority?.spotKnowledgeDeliveryScope ?? authority?.nuknukActivityDeliveryScope ?? null;
  const analyticsPageviewsScope = authority?.analyticsPageviewsDeliveryScope ?? null;
  const betaFeedbackScope = authority?.adminModerationInboxDeliveryScope ?? authority?.decisionCompletedResultDeliveryScope ?? authority?.reviewAbusePrepublicationDeliveryScope ?? authority?.moderationMediaSnapshotPreparationDeliveryScope ?? authority?.moderationMediaCutoverDeliveryScope ?? authority?.moderationMediaDeliveryScope ?? authority?.moderationChainDeliveryScope ?? authority?.decisionContextV8TimeoutDeliveryScope ?? authority?.adminCommunityContentDeliveryScope ?? authority?.adminProfileDeliveryScope ?? authority?.nuknukBetaFeedbackDeliveryScope ?? null;
  if([authority?.adminModerationInboxDeliveryScope,authority?.decisionCompletedResultDeliveryScope,authority?.reviewAbusePrepublicationDeliveryScope,authority?.moderationMediaSnapshotPreparationDeliveryScope,authority?.moderationMediaCutoverDeliveryScope,authority?.moderationMediaDeliveryScope,authority?.moderationChainDeliveryScope,authority?.decisionContextV8TimeoutDeliveryScope,authority?.adminCommunityContentDeliveryScope,authority?.adminProfileDeliveryScope,authority?.nuknukBetaFeedbackDeliveryScope].filter(Boolean).length>1)throw Error("admin_profile_release_scope_conflict");
  if (betaFeedbackScope && ["spotKnowledgeDeliveryScope", "nuknukActivityDeliveryScope", "codeOnlyDeliveryScope", "analyticsPageviewsDeliveryScope", "isolatedResearchMigrationScope", "isolatedVoltaMigrationScope", "betaSocialDeliveryScope", "betaSecurityDeliveryScope", "seasonalEventDeliveryScope", "regionalDecisionDeliveryScope", "weatherContextDeliveryScope"].some(key => authority[key])) throw new Error("nuknuk_beta_feedback_release_scope_conflict");
  const boundedFunctionScope = boundedScope ?? betaFeedbackScope ?? analyticsPageviewsScope ?? nuknukActivityScope ?? codeOnlyScope;
  const functionReceipts = [...(boundedScope?.preservedFunctionReceipts??[]),boundedFunctionScope?.existingFunctionReceipt, boundedFunctionScope?.researchWorkerReceipt,boundedFunctionScope?.preservedProductFunctionReceipt];
  if (boundedFunctionScope?.decisionFunctionReceipt) functionReceipts.push(boundedFunctionScope.decisionFunctionReceipt);
  const codeOnlyDeferredFunctions = [];
  for (const receipt of functionReceipts.filter(Boolean)) {
    if (!/^[a-f0-9]{40}$/.test(receipt.sourceSha) || !Number.isSafeInteger(receipt.deploymentRunId)
      || receipt.deploymentRunId < 1 || !Array.isArray(receipt.functions)) throw new Error("code_only_existing_function_receipt_invalid");
    git(repo, ["merge-base", "--is-ancestor", receipt.sourceSha, headSha]);
    for (const bound of receipt.functions) {
      const item = functions.find(candidate => candidate.slug === bound.slug);
      const verified = getFunctionSourceIdentity({repo,ref:receipt.sourceSha,slug:bound.slug});
      if (!item?.deploy || boundedFunctionScope.functions?.includes(bound.slug) || !HASH.test(bound.bundleHash)
        || !Number.isSafeInteger(bound.version) || bound.version < 1
        || verified.verifyJwt !== item.verifyJwt || verified.sourceSetHash !== bound.sourceSetHash) {
        throw new Error("code_only_existing_function_binding_invalid:" + bound.slug);
      }
      if (item.sourceSetHash !== bound.sourceSetHash) {
        const preservedCore = hasPreservedModerationCandidateProof(betaFeedbackScope,receipt,bound,item,appliedModerationChain);
        if (item.previousSourceSetHash !== bound.sourceSetHash && !preservedCore) throw new Error("code_only_deferred_source_invalid:" + bound.slug);
        codeOnlyDeferredFunctions.push({slug:item.slug,previousSourceSetHash:bound.sourceSetHash,sourceSetHash:item.sourceSetHash});
      }
      item.deploy = false;
      item.reason = "EXACT_EXISTING_LIVE_BUNDLE_BOUND_BY_CODE_ONLY_SCOPE";
    }
  }
  validateModerationFunctionBinding(betaFeedbackScope,functions);
  const functionChanges = functions.filter(item=>item.deploy).map(({slug,previousSourceSetHash,sourceSetHash})=>({slug,previousSourceSetHash,sourceSetHash}));
  // Code delivery is independent from historical, already applied SQL releases.
  // Keep their receipts, but do not reuse their old Function hashes as a freeze.
  const socialScope = authority?.betaSocialDeliveryScope ?? null;
  const weatherScope = authority?.weatherContextDeliveryScope ?? null;
  const weatherSlug=validateWeatherContextDeliveryScope({scope:weatherScope,appliedSocial:appliedBetaSocial,functions,authDeploy:authConfig?.deploy===true,retiredFunctions});
  if(weatherScope && !socialScope)throw new Error("weather_context_requires_applied_social_scope");
  const securityScope = authority?.betaSecurityDeliveryScope ?? null;
  const seasonalScope = authority?.seasonalEventDeliveryScope ?? null;
  const regionalScope = authority?.regionalDecisionDeliveryScope ?? null;
  if(socialScope) {
    if(securityScope || seasonalScope || regionalScope || codeOnlyScope || authority?.isolatedResearchMigrationScope || authority?.isolatedVoltaMigrationScope
      || authConfig?.deploy===true || retiredFunctions.length || migrationRecovery || preappliedMigrationImport || productPreappliedImport)
      throw new Error("beta_social_release_scope_conflict");
    const deferred=functions.filter(item=>item.deploy && !BETA_SOCIAL_FUNCTIONS.includes(item.slug) && item.slug!==weatherSlug);
    const changes=deferred.map(({slug,previousSourceSetHash,sourceSetHash})=>({slug,previousSourceSetHash,sourceSetHash}));
    if(JSON.stringify(changes)!==JSON.stringify(socialScope.deferredFunctionChanges)
      || deferred.some(item=>!["decision-v13","decision-admin-diagnostic"].includes(item.slug)))throw new Error("beta_social_deferred_function_binding_invalid");
    git(repo,["merge-base","--is-ancestor",socialScope.unchangedRuntimeSourceSha,headSha]);
    for(const item of deferred) {
      const verified=getFunctionSourceIdentity({repo,ref:socialScope.unchangedRuntimeSourceSha,slug:item.slug});
      if(verified.sourceSetHash!==item.sourceSetHash)throw new Error("beta_social_deferred_runtime_changed");
      item.deploy=false;item.reason="EXACT_EXISTING_RUNTIME_SOURCE_PRESERVED_BY_SOCIAL_SCOPE";
    }
    if(appliedBetaSocial) {
      for(const item of functions.filter(item=>BETA_SOCIAL_FUNCTIONS.includes(item.slug))) {
        const released=getFunctionSourceIdentity({repo,ref:appliedBetaSocial.sourceSha,slug:item.slug});
        if(released.sourceSetHash!==item.sourceSetHash
          || !socialScope.functions.some(bound=>bound.slug===item.slug && bound.sourceSetHash===item.sourceSetHash))
          throw new Error("beta_social_applied_function_source_changed");
        item.deploy=false;item.reason="EXACT_APPLIED_SOCIAL_SOURCE_PRESERVED_BY_RECEIPT";
      }
    }
    const selected=functions.filter(item=>item.deploy && item.slug!==weatherSlug);
    if(JSON.stringify(selected.map(({slug,sourceSetHash})=>({slug,sourceSetHash})))!==JSON.stringify(appliedBetaSocial ? [] : socialScope.functions)
      || selected.some(item=>!item.verifyJwt))throw new Error("beta_social_function_source_binding_invalid");
  }
  if(securityScope) {
    if(seasonalScope || regionalScope || codeOnlyScope || authority?.isolatedResearchMigrationScope || authority?.isolatedVoltaMigrationScope
      || retiredFunctions.length || migrationRecovery || preappliedMigrationImport || productPreappliedImport
      || JSON.stringify(functionChanges)!==JSON.stringify(securityScope.deferredFunctionChanges))throw new Error("beta_security_release_scope_conflict");
    const receiptBytes=head.read(securityScope.restoreDrill?.path??"");
    const receipt=JSON.parse(receiptBytes.toString());
    const cleanSource=receipt.status==="PASS" && receipt.foreignKeysValidated===true && !receipt.proposedIntegrityRepair;
    const rehearsed=receipt.status==="PASS_WITH_REHEARSED_INTEGRITY_REPAIR" && receipt.foreignKeysValidated===false
      && receipt.foreignKeysAfterRehearsedRepairValidated===true
      && JSON.stringify(receipt.proposedIntegrityRepair?.migration)===JSON.stringify(ANALYTICS_PRIVACY_REPAIR_MIGRATION)
      && receipt.proposedIntegrityRepair.removedDeadReferences===37
      && receipt.proposedIntegrityRepair.sourceConstraint==="public.analytics_events.analytics_events_user_id_fkey";
    if(sha256(receiptBytes)!==securityScope.restoreDrill.sha256 || !(cleanSource||rehearsed)
      || receipt.version!=="backyrd-backup-restore-drill-v1"
      || receipt.sourceType!=="VERIFIED_AWS_ARCHIVE" || !/^[a-f0-9]{64}$/.test(receipt.sourceArchiveSha256??"")
      || !Number.isFinite(Date.parse(receipt.sourceCreatedAt)) || !/^[a-f0-9]{40}$/.test(receipt.sourceMainSha??"")
      || receipt.productionWrites!==0 || receipt.productionCutoverTested!==false
      || ["schemaAndAclMatch","allCopiedRowsMatch","databaseServicesStopped","sourceSchemaAndRowsComparedBeforeAnyRepair","sequencesMatch","allMediaBytesMatch","bucketControlsRestored","outboundNetworkDisabled","independentDatabaseAndMediaTargets","disposableTargetsRemoved"].some(key=>receipt[key]!==true))
      throw new Error("beta_security_restore_evidence_invalid");
    for(const item of functions.filter(item=>item.deploy)){item.deploy=false;item.reason="EXACT_SHIPPED_RUNTIME_DEFERRED_BY_SECURITY_SCOPE";}
  }
  if (seasonalScope && (regionalScope || codeOnlyScope || authority?.isolatedResearchMigrationScope || authority?.isolatedVoltaMigrationScope
    || authConfig?.deploy === true || retiredFunctions.length || migrationRecovery || preappliedMigrationImport || productPreappliedImport
    || functions.some(item=>item.deploy && item.verifyJwt !== true))) throw new Error("seasonal_event_release_scope_conflict");
  if (regionalScope && (codeOnlyScope || authority?.isolatedResearchMigrationScope || authority?.isolatedVoltaMigrationScope
    || authConfig?.deploy === true || retiredFunctions.length || migrationRecovery || preappliedMigrationImport || productPreappliedImport
    || functions.some(item=>item.deploy && item.verifyJwt !== true))) throw new Error("regional_decision_release_scope_conflict");
  if (codeOnlyScope) {
    const canonical = rows => rows.map(({path,sha256})=>({path,sha256})).sort((a,b)=>a.path.localeCompare(b.path));
    const workerChange = functionChanges.find(change=>change.slug === "decision-engine-worker");
    const workerOnly = codeOnlyScope.functions?.length === 1 && codeOnlyScope.functions[0] === "decision-engine-worker";
    const ownerAccessOnly = codeOnlyScope.functions?.length === 1 && codeOnlyScope.functions[0] === "send-spot-claim-approved-email";
    const ownerAccessChange = functionChanges.find(change=>change.slug === "send-spot-claim-approved-email");
    if (codeOnlyScope.contractVersion !== "backyrd.code-only-delivery-scope@1.0"
      || !Array.isArray(codeOnlyScope.functions) || !codeOnlyScope.functions.length
      || new Set(codeOnlyScope.functions).size !== codeOnlyScope.functions.length
      || (workerOnly
        ? !workerChange || workerChange.sourceSetHash !== codeOnlyScope.workerSourceSetHash
        : ownerAccessOnly
          ? !ownerAccessChange || ownerAccessChange.sourceSetHash !== codeOnlyScope.ownerAccessSourceSetHash
          : codeOnlyScope.functions.some(slug=>!["decision-v13","decision-admin-diagnostic"].includes(slug)))
      || functionChanges.some(change=>!codeOnlyScope.functions.includes(change.slug))
      || functions.some(item=>item.deploy && item.verifyJwt !== true)
      || !Array.isArray(codeOnlyScope.deferredMigrations)
      || JSON.stringify(canonical(allPending)) !== JSON.stringify(canonical(codeOnlyScope.deferredMigrations))
      || authConfig?.deploy === true || retiredFunctions.length || migrationRecovery
      || preappliedMigrationImport || productPreappliedImport)
      throw new Error("code_only_delivery_scope_invalid");
    // The source plan still binds exact bytes for all deferred migrations.
    // A new/changed migration is a data release, never silently included here.
  }
  const deferredFunctionChanges = securityScope ? securityScope.deferredFunctionChanges : boundedFunctionScope ? codeOnlyDeferredFunctions : authority?.isolatedResearchMigrationScope?.deferredFunctionChanges ?? [];
  if (deferredFunctionChanges.length && !securityScope && !boundedFunctionScope) {
    if (![RESEARCH_SAFETY_MIGRATION,RESEARCH_RHASSOUL_MIGRATION,ADMIN_CATEGORY_MIGRATION,AREA_RESERVATION_MIGRATION].some(target => JSON.stringify(authority.isolatedResearchMigrationScope.migrations) === JSON.stringify([target]))
      || JSON.stringify(deferredFunctionChanges) !== JSON.stringify(RESEARCH_SAFETY_DEFERRED_FUNCTION_CHANGES)
      || JSON.stringify(functionChanges) !== JSON.stringify(deferredFunctionChanges)) throw new Error("isolated_research_deferred_function_binding_changed");
    for (const item of functions.filter(item=>item.deploy)) {
      item.deploy=false; item.reason="EXACT_SOURCE_CHANGE_DEFERRED_BY_ISOLATED_SQL_SCOPE";
    }
  } else if (!codeOnlyScope && authority?.isolatedResearchMigrationScope && functionChanges.length) {
    throw new Error(`isolated_research_unbound_function_changes:${JSON.stringify(functionChanges)}`);
  }
  const deployFunctions = functions.filter((item) => item.deploy).map((item) => item.slug);
  if (authority?.isolatedResearchMigrationScope && authority?.isolatedVoltaMigrationScope) throw new Error("isolated_migration_scopes_conflict");
  const scoped = boundedScope
    ? scopeBoundedSql({pending:allPending,scope:boundedScope,baseSha,deployFunctions,authDeploy:authConfig?.deploy===true,retiredFunctions,expectedDeferred:BOUNDED_DEFERRED,knownRestore:boundedRestoreVerified(boundedScope.restoreDrill),read:head.read,functions})
    : betaFeedbackScope
    ? scopeBetaFeedbackMigrations({pending:allPending,scope:betaFeedbackScope,baseSha,deployFunctions,authDeploy:authConfig?.deploy===true,retiredFunctions})
    : analyticsPageviewsScope
    ? scopeAnalyticsPageviewsMigrations({ pending: allPending, scope: analyticsPageviewsScope, baseSha, deployFunctions,
      authDeploy: authConfig?.deploy === true, retiredFunctions, appliedAnalyticsPageviews, appliedSpotSearchFreshness, appliedBaselPlaceSources, appliedBaselOverture, appliedWorldResearchBatches, appliedBaselPlaceImportCreate, appliedSpotCategoryApproval, appliedSpotCrawler, appliedCrawlerApproval, appliedCrawlerBasics, appliedCrawlerShortlist, appliedCrawlerVisit, appliedDecisionContextTimeout, appliedDecisionProductFeedback, appliedDecisionFeedbackIdentity, appliedAdminFeedbackInbox })
    : nuknukActivityScope
    ? scopeNuknukActivityMigrations({ pending: allPending, scope: nuknukActivityScope, baseSha, deployFunctions,
      authDeploy: authConfig?.deploy === true, retiredFunctions, appliedNuknukActivity, appliedSpotKnowledge, appliedAdminFeedbackInbox, appliedNuknukFailure, appliedMoodLearning })
    : socialScope
    ? scopeBetaSocialMigrations({pending:allPending,scope:socialScope,baseSha,deployFunctions:deployFunctions.filter(slug=>slug!==weatherSlug),authDeploy:authConfig?.deploy===true,appliedBetaSocial})
    : securityScope
    ? scopeBetaSecurityMigrations({pending:allPending,scope:securityScope,baseSha,deployFunctions,authConfig,appliedBetaSecurity,appliedAnalyticsPrivacy})
    : seasonalScope
    ? scopeSeasonalEventMigrations({pending:allPending,scope:seasonalScope,baseSha,deployFunctions,authDeploy:authConfig?.deploy===true,appliedSeasonalEvent})
    : regionalScope
    ? scopeRegionalDecisionMigrations({pending:allPending,scope:regionalScope,baseSha,deployFunctions,authDeploy:authConfig?.deploy===true,appliedRegionalDecision})
    : codeOnlyScope
    ? {pendingMigrations:[],deferredMigrations:allPending,isolatedResearchScope:null,isolatedVoltaScope:null}
    : authority?.isolatedVoltaMigrationScope
    ? scopeVoltaMigrations({pending:allPending,scope:authority.isolatedVoltaMigrationScope,baseSha,deployFunctions,authDeploy:authConfig?.deploy===true,appliedResearch,appliedVolta})
    : scopeResearchMigrations({pending:allPending,scope:authority?.isolatedResearchMigrationScope,baseSha,deployFunctions,authDeploy:authConfig?.deploy===true,applied:appliedResearch,appliedSafety:appliedResearchSafety,appliedRhassoul:appliedResearchRhassoul,appliedAdminCategory,appliedAreaReservation});
  const {pendingMigrations,deferredMigrations,isolatedResearchScope,isolatedVoltaScope} = scoped;
  const plan = {
    version: "backyrd-supabase-production-deployment-plan-v1",
    projectRef: "hjgcrrzfjchzqoegcywn",
    baseSha,
    canonicalMainSha: headSha,
    supabaseCliVersion: "2.98.2",
    functions,
    retiredFunctions,
    deployFunctions,
    deferredFunctionChanges,
    codeOnlyDeliveryScope: codeOnlyScope,
    weatherContextDeliveryScope: weatherScope,
    migrations,
    preappliedNov14AdminMigrations,
    preappliedNov16EatMigrations,
    pendingMigrations,
    // This approved migration predates the remote tip. Only the exact isolated
    // scope may insert it; the CLI dry-run must still match the single SQL file.
    migrationPushFlags: isolatedResearchScope
      && ([AREA_RESERVATION_MIGRATION, ANALYTICS_PAGEVIEWS_MIGRATION]
        .some(migration => JSON.stringify(pendingMigrations) === JSON.stringify([migration]))
        || mediaCutoverNeedsOlderMigrationInsert(isolatedResearchScope,pendingMigrations,appliedMediaSnapshotPreparation))
      ? ["--include-all"] : [],
    deferredMigrations,
    appliedBetaSecurity,
    appliedAnalyticsPrivacy,
    appliedRegionalDecision,
    appliedNuknukActivity,
    appliedAnalyticsPageviews,
    appliedSpotSearchFreshness,
    appliedBaselPlaceSources,
    appliedBaselOverture,
    appliedWorldResearchBatches,
    appliedBaselPlaceImportCreate,
    appliedSpotCategoryApproval,
    appliedSpotCrawler,
    appliedCrawlerApproval,
    appliedCrawlerBasics,
    appliedCrawlerShortlist,
    appliedCrawlerVisit, appliedDecisionContextTimeout, appliedDecisionProductFeedback, appliedDecisionFeedbackIdentity, appliedAdminFeedbackInbox, appliedSpotKnowledge, appliedBetaFeedback, appliedNuknukFailure, appliedMoodLearning, appliedContextV8Timeout, appliedModerationChain, appliedModerationMedia, appliedMediaSnapshotPreparation, appliedReviewAbuse,
    appliedSeasonalEvent,
    appliedAreaReservation,
    isolatedResearchScope: isolatedResearchScope ?? null,
    isolatedVoltaScope: isolatedVoltaScope ?? null,
    appliedResearch,
    appliedResearchSafety,
    appliedResearchRhassoul,
    appliedAdminCategory,
    appliedVolta,
    additivePreappliedPriority: priorityReceipt,
    preappliedMigrationImport: preappliedMigrationImport ? {
      path: preappliedMigrationImport.path,
      canonicalBaseSha: baseSha,
      productionEvidence: preappliedMigrationImport.evidence,
      migrations: preappliedMigrations,
    } : null,
    productPreappliedImport: productPreappliedImport ? {
      path: productPreappliedImport.path,
      observedAt: productPreappliedImport.document.observedAt,
      remoteMigrationCount: productPreappliedImport.document.remoteMigrationCount,
      remoteMigrationTip: productPreappliedImport.document.remoteMigrationTip,
      backupRunId: productPreappliedImport.document.backupRunId,
      restoreProbe: productPreappliedImport.document.restoreProbe,
      migrations: preappliedMigrations,
    } : null,
    migrationRecovery: migrationRecovery ? {
      failedCanonicalMainSha: migrationRecovery.failedCanonicalMainSha,
      failedDeploymentRunId: migrationRecovery.failedDeploymentRunId,
    } : null,
    authConfig,
    runtimeDeploymentRequired: deployFunctions.length > 0 || pendingMigrations.length > 0 || authConfig?.deploy === true,
  };
  return { ...plan, planHash: sha256(stable(plan)) };
};

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const args = parseArgs(process.argv.slice(2));
    const repo = resolve(args.repo ?? resolve(dirname(fileURLToPath(import.meta.url)), "../.."));
    const baseSha = String(args["base-sha"] ?? "");
    const headSha = String(args["head-sha"] ?? "HEAD");
    if (!/^[0-9a-f]{40}$/.test(baseSha)) throw new Error("valid_base_sha_required");
    const resolvedHead = git(repo, ["rev-parse", headSha]);
    if (!/^[0-9a-f]{40}$/.test(resolvedHead)) throw new Error("valid_head_sha_required");
    if (args["assert-canonical-main"] && process.env.GITHUB_REF !== "refs/heads/main") throw new Error("production_deployment_requires_canonical_main_ref");
    const releaseSha = process.env.BACKYRD_CANONICAL_MAIN_SHA ?? process.env.GITHUB_SHA;
    if (args["assert-canonical-main"] && releaseSha !== resolvedHead) throw new Error("production_deployment_sha_mismatch");
    const plan = buildProductionPlan({ repo, baseSha, headSha: resolvedHead });
    const serialized = `${JSON.stringify(plan, null, 2)}\n`;
    if (args.output) writeFileSync(resolve(args.output), serialized, { encoding: "utf8", flag: "wx" });
    else process.stdout.write(serialized);
  } catch (error) {
    process.stderr.write(`supabase_production_plan_blocked:${error.message}\n`);
    process.exitCode = 1;
  }
}
