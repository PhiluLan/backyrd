import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildProductionPlan, getFunctionSourceIdentity } from "./supabase-production-plan.mjs";

const git = (repo, args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8" }).trim();
const write = (repo, path, contents) => { mkdirSync(join(repo, path, ".."), { recursive: true }); writeFileSync(join(repo, path), contents); };
const fixture = () => {
  const repo = mkdtempSync(join(tmpdir(), "backyrd-deploy-plan-"));
  git(repo, ["init", "-q"]); git(repo, ["config", "user.email", "ci@backyrd.invalid"]); git(repo, ["config", "user.name", "Backyrd CI"]);
  write(repo, "supabase/config.toml", `[functions.decision-v13]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/decision-v13/index.ts"\n\n[functions.other]\nenabled = true\nverify_jwt = false\nentrypoint = "./functions/other/index.ts"\n`);
  write(repo, "supabase/functions/decision-v13/index.ts", `import { value } from "../../../packages/shared/runtime.mjs";\nconsole.log(value);\n`);
  write(repo, "supabase/functions/other/index.ts", `console.log("other");\n`);
  write(repo, "packages/shared/runtime.mjs", `export const value = 1;\n`);
  write(repo, "docs/identity.json", `{"version":1}\n`);
  git(repo, ["add", "."]); git(repo, ["commit", "-qm", "base"]);
  return { repo, base: git(repo, ["rev-parse", "HEAD"]) };
};
const commit = (repo, message = "change") => { git(repo, ["add", "."]); git(repo, ["commit", "-qm", message]); return git(repo, ["rev-parse", "HEAD"]); };
const plan = ({ repo, base }, head) => buildProductionPlan({ repo, baseSha: base, headSha: head });
const authConfig = (password_min_length = 8) => `${JSON.stringify({
  version: "backyrd-production-auth-config-v1",
  projectRef: "hjgcrrzfjchzqoegcywn",
  config: {
    site_url: "https://www.backyrd.ch",
    uri_allow_list: "https://www.backyrd.ch/auth/callback**,backyrd://auth/**",
    password_min_length,
    smtp_admin_email: "hello@backyrd.ch",
    smtp_host: "smtp.resend.com",
    smtp_port: "465",
    smtp_user: "resend",
    smtp_sender_name: "backyrd",
    mailer_subjects_confirmation: "Confirm",
    mailer_subjects_recovery: "Recover",
    mailer_templates_confirmation_content: "Confirmation template",
    mailer_templates_recovery_content: "Recovery template",
  },
}, null, 2)}\n`;

test("manual release binds the requested Main ancestor, not the newer dispatch event SHA", () => {
  const f = fixture();
  const args = [new URL("./supabase-production-plan.mjs", import.meta.url).pathname,
    "--repo", f.repo, "--base-sha", f.base, "--head-sha", f.base, "--assert-canonical-main"];
  const env = { ...process.env, GITHUB_REF: "refs/heads/main", GITHUB_SHA: "f".repeat(40),
    BACKYRD_CANONICAL_MAIN_SHA: f.base };
  const accepted = spawnSync(process.execPath, args, { encoding: "utf8", env });
  assert.equal(accepted.status, 0, accepted.stderr);
  assert.equal(JSON.parse(accepted.stdout).canonicalMainSha, f.base);
  const denied = spawnSync(process.execPath, args, { encoding: "utf8",
    env: { ...env, BACKYRD_CANONICAL_MAIN_SHA: "e".repeat(40) } });
  assert.notEqual(denied.status, 0);
  assert.match(denied.stderr, /production_deployment_sha_mismatch/);
});

test("Decision source changed -> deploy", () => { const f=fixture(); write(f.repo,"supabase/functions/decision-v13/index.ts",`import { value } from "../../../packages/shared/runtime.mjs";\nconsole.log(value + 1);\n`); assert.deepEqual(plan(f,commit(f.repo)).deployFunctions,["decision-v13"]); });

const codeOnlyFixture=()=>{
 const f=fixture(),path='supabase/migrations/20261001000000_deferred.sql',bytes='select 1;\n';
 write(f.repo,path,bytes);
 const deferredMigrations=[{path,sha256:createHash('sha256').update(bytes).digest('hex')}];
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({
  isolatedResearchMigrationScope:{deferredFunctionChanges:[{slug:'decision-v13',previousSourceSetHash:'old',sourceSetHash:'obsolete'}]},
  codeOnlyDeliveryScope:{contractVersion:'backyrd.code-only-delivery-scope@1.0',functions:['decision-v13'],deferredMigrations},
 }));
 write(f.repo,'packages/shared/runtime.mjs','export const value = 2;\n');
 return f;
};
test('code-only delivery removes obsolete SQL Function freeze without applying pending SQL or requiring a backup',()=>{
 const f=codeOnlyFixture(),p=plan(f,commit(f.repo));
 assert.deepEqual(p.deployFunctions,['decision-v13']);assert.deepEqual(p.pendingMigrations,[]);
 assert.equal(p.deferredMigrations.length,1);assert.equal(p.isolatedResearchScope,null);
 assert.deepEqual(p.deferredFunctionChanges,[]);assert.equal(p.codeOnlyDeliveryScope.backupRunId,undefined);
 assert.ok(p.runtimeDeploymentRequired);
});
test('code-only delivery cannot include new SQL, unrelated functions or weaker JWT verification',()=>{
 for(const edit of [
  f=>write(f.repo,'supabase/migrations/20261002000000_new.sql','select 2;\n'),
  f=>write(f.repo,'supabase/functions/other/index.ts','console.log("changed");\n'),
  f=>write(f.repo,'supabase/config.toml',readFileSync(join(f.repo,'supabase/config.toml'),'utf8').replace('verify_jwt = true','verify_jwt = false')),
 ]){const f=codeOnlyFixture();edit(f);assert.throws(()=>plan(f,commit(f.repo)),/code_only_delivery_scope_invalid/);}
});
test('code-only delivery cannot include Auth configuration changes',()=>{
 const f=fixture();write(f.repo,'supabase/production/auth-config.json',authConfig(8));f.base=commit(f.repo,'auth baseline');
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({codeOnlyDeliveryScope:{contractVersion:'backyrd.code-only-delivery-scope@1.0',functions:['decision-v13'],deferredMigrations:[]}}));
 write(f.repo,'supabase/production/auth-config.json',authConfig(12));
 assert.throws(()=>plan(f,commit(f.repo)),/code_only_delivery_scope_invalid/);
});
test("Decision transitive source changed -> deploy", () => { const f=fixture(); write(f.repo,"packages/shared/runtime.mjs",`export const value = 2;\n`); assert.deepEqual(plan(f,commit(f.repo)).deployFunctions,["decision-v13"]); });
test("TypeScript source imports with emitted .js extensions resolve to tracked .ts files", () => { const f=fixture(); write(f.repo,"supabase/functions/decision-v13/index.ts",`import { value } from "../../../packages/shared/runtime.js";\nconsole.log(value);\n`); write(f.repo,"packages/shared/runtime.ts",`export const value = 2;\n`); const head=commit(f.repo); assert.deepEqual(plan(f,head).deployFunctions,["decision-v13"]); });
test("deploy-only dist imports and function-scoped Deno aliases bind tracked TypeScript sources", () => {
  const f=fixture();
  write(f.repo,"supabase/functions/decision-v13/index.ts",`import "../../../packages/decision-vnext-core/dist/product-decision.js";\n`);
  write(f.repo,"supabase/functions/decision-v13/deno.json",JSON.stringify({imports:{"@backyrd/user-intelligence-vnext-core":"../../../packages/user-intelligence-vnext-core/dist/index.js"}}));
  write(f.repo,"packages/decision-vnext-core/src/product-decision.ts",`import "@backyrd/user-intelligence-vnext-core";\n`);
  write(f.repo,"packages/user-intelligence-vnext-core/src/index.ts",`export const user = true;\n`);
  const result=plan(f,commit(f.repo));
  const files=result.functions.find((item)=>item.slug==="decision-v13").files.map((item)=>item.path);
  assert.ok(files.includes("supabase/functions/decision-v13/deno.json"));
  assert.ok(files.includes("packages/decision-vnext-core/src/product-decision.ts"));
  assert.ok(files.includes("packages/user-intelligence-vnext-core/src/index.ts"));
  assert.deepEqual(result.deployFunctions,["decision-v13"]);
});
test("Decision verify_jwt changed -> deploy", () => { const f=fixture(); const path=join(f.repo,"supabase/config.toml"); const source=execFileSync("sed",["-n","1,99p",path],{encoding:"utf8"}).replace("verify_jwt = true","verify_jwt = false"); writeFileSync(path,source); assert.deepEqual(plan(f,commit(f.repo)).deployFunctions,["decision-v13"]); });
test("Unrelated declared Edge Function changed -> only affected scope", () => { const f=fixture(); write(f.repo,"supabase/functions/other/index.ts",`console.log("other-v2");\n`); assert.deepEqual(plan(f,commit(f.repo)).deployFunctions,["other"]); });
test("New Forward Migration -> apply", () => { const f=fixture(); write(f.repo,"supabase/migrations/20260902000000_forward.sql","select 1;\n"); const result=plan(f,commit(f.repo)); assert.equal(result.migrations.length,1); assert.deepEqual(result.deployFunctions,[]); });
test("Identity-only -> no Decision deploy", () => { const f=fixture(); write(f.repo,"docs/identity.json",`{"version":2}\n`); const result=plan(f,commit(f.repo)); assert.equal(result.runtimeDeploymentRequired,false); });
test("Evidence/docs-only -> no runtime deploy", () => { const f=fixture(); write(f.repo,"docs/evidence.md","evidence\n"); const result=plan(f,commit(f.repo)); assert.equal(result.runtimeDeploymentRequired,false); });
test("all migrations since the shipped baseline remain pending across later evidence commits", () => {
  const f = fixture();
  const first = "supabase/migrations/20260908045502_first.sql";
  const second = "supabase/migrations/20260908050000_second.sql";
  write(f.repo, first, "select 1;\n"); commit(f.repo, "first Product merge");
  write(f.repo, "docs/evidence.md", "later evidence\n"); commit(f.repo, "later evidence");
  write(f.repo, second, "select 2;\n"); const head = commit(f.repo, "second Product merge");
  const result = buildProductionPlan({ repo: f.repo, baseSha: f.base, headSha: head });
  assert.equal(result.runtimeDeploymentRequired, true);
  assert.deepEqual(result.pendingMigrations.map(({ path }) => path), [first, second]);
});
test("exact observed priority migration is excluded from apply, while bridge remains pending", () => {
  const f = fixture();
  const priority = "supabase/migrations/20260919205256_decision_vnext_verified_world_catalog_priority.sql";
  const bridge = "supabase/migrations/20260920190048_bridge_product_world_knowledge_v1.sql";
  const priorityBytes = "priority fixture\n";
  const prioritySha = createHash("sha256").update(priorityBytes).digest("hex");
  // The production receipt cannot be repurposed for fixture bytes.
  write(f.repo, priority, priorityBytes);
  write(f.repo, bridge, "bridge fixture\n");
  write(f.repo, "delivery/product-authority-v1.json", JSON.stringify({ additiveProductMigrationScope: {
    preappliedPriorityReceipt: {
      status: "READ_ONLY_PRODUCTION_STATEMENTS_MATCH", projectRef: "hjgcrrzfjchzqoegcywn",
      path: priority, sha256: prioritySha, executionAuthorized: false,
      statementSha256: ["c101dba45cc83819760539e7c468d6cb8d81729b3bc24c707b07e797396807ff",
        "c5a281ef9ad82e44ed873994a03ec3c607342b6cc87c75a41f239c2ad38d34cf",
        "e844c3da0705dd991bd221412e5bc828e4a9c60761c28cc236910cee9202083d"],
    },
  } }));
  assert.throws(() => plan(f, commit(f.repo)), /product_priority_preapplied_receipt_invalid/);
});
test("Production Auth config -> bounded config deploy only", () => { const f=fixture(); write(f.repo,"supabase/production/auth-config.json",authConfig()); const result=plan(f,commit(f.repo)); assert.equal(result.authConfig.deploy,true); assert.equal(result.runtimeDeploymentRequired,true); assert.deepEqual(result.deployFunctions,[]); });
test("Unchanged Production Auth config -> no runtime deploy", () => { const f=fixture(); write(f.repo,"supabase/production/auth-config.json",authConfig()); const configured=commit(f.repo); write(f.repo,"docs/evidence.md","evidence\n"); const head=commit(f.repo); const result=buildProductionPlan({repo:f.repo,baseSha:configured,headSha:head}); assert.equal(result.authConfig.deploy,false); assert.equal(result.runtimeDeploymentRequired,false); });
test("Weak Production password policy -> fail closed", () => { const f=fixture(); write(f.repo,"supabase/production/auth-config.json",authConfig(6)); const head=commit(f.repo); assert.throws(()=>plan(f,head),/password_policy_invalid/); });
test("Production Auth SMTP secret cannot be committed", () => { const f=fixture(); const document=JSON.parse(authConfig()); document.config.smtp_pass="secret"; write(f.repo,"supabase/production/auth-config.json",JSON.stringify(document)); const head=commit(f.repo); assert.throws(()=>plan(f,head),/production_auth_config_key_not_allowed:smtp_pass/); });
test("Production Auth SMTP identity is bound to Backyrd", () => { const f=fixture(); const document=JSON.parse(authConfig()); document.config.smtp_admin_email="other@example.com"; write(f.repo,"supabase/production/auth-config.json",JSON.stringify(document)); const head=commit(f.repo); assert.throws(()=>plan(f,head),/production_auth_smtp_identity_invalid/); });
test("Legacy Auth config remains a valid release base", () => { const f=fixture(); const document=JSON.parse(authConfig()); for (const key of ["smtp_admin_email","smtp_host","smtp_port","smtp_user","smtp_sender_name"]) delete document.config[key]; write(f.repo,"supabase/production/auth-config.json",JSON.stringify(document)); const legacy=commit(f.repo); write(f.repo,"supabase/production/auth-config.json",authConfig()); const head=commit(f.repo); const result=buildProductionPlan({repo:f.repo,baseSha:legacy,headSha:head}); assert.equal(result.authConfig.deploy,true); });
test("Partial SMTP config fails closed", () => { const f=fixture(); const document=JSON.parse(authConfig()); delete document.config.smtp_user; write(f.repo,"supabase/production/auth-config.json",JSON.stringify(document)); const head=commit(f.repo); assert.throws(()=>plan(f,head),/production_auth_smtp_identity_invalid/); });
test("Unknown Production config scope -> fail closed", () => { const f=fixture(); write(f.repo,"supabase/production/unknown.json","{}\n"); const head=commit(f.repo); assert.throws(()=>plan(f,head),/unknown_production_config_scope/); });
test("Unknown dependency state -> fail closed", () => { const f=fixture(); write(f.repo,"supabase/functions/decision-v13/index.ts",`const target = "./unknown.ts";\nawait import(target);\n`); const head=commit(f.repo); assert.throws(()=>plan(f,head),/non_literal_dynamic_dependency/); });
test("Changed undeclared Edge source -> fail closed", () => { const f=fixture(); write(f.repo,"supabase/functions/undeclared/index.ts",`console.log("unsafe");\n`); const head=commit(f.repo); assert.throws(()=>plan(f,head),/no_declared_deployment_scope/); });
test("Function source retirement requires an additive, hash-bound, non-executing contract", () => {
  const f=fixture();
  const before=buildProductionPlan({repo:f.repo,baseSha:f.base,headSha:f.base}).functions.find(({slug})=>slug==="other");
  write(f.repo,"supabase/config.toml",`[functions.decision-v13]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/decision-v13/index.ts"\n`);
  execFileSync("git",["rm","supabase/functions/other/index.ts"],{cwd:f.repo});
  assert.throws(()=>plan(f,commit(f.repo,"uncontracted retirement")),/function_retirement_requires_explicit_contract/);
  const uncontracted=git(f.repo,["rev-parse","HEAD"]);
  write(f.repo,"supabase/production/function-retirements.json",`${JSON.stringify({version:"backyrd-function-retirements-v1",projectRef:"hjgcrrzfjchzqoegcywn",remoteState:"NOT_QUERIED",productionAction:"NONE_NOT_AUTHORIZED",executionAuthorized:false,retirements:[{slugSha256:createHash("sha256").update("other").digest("hex"),previousConfigHash:before.configHash,previousSourceSetHash:before.sourceSetHash,repositoryDisposition:"DELETE_SOURCE_AND_CONFIG",reason:"NO_ACTIVE_PRODUCT_CONSUMER"}]},null,2)}\n`);
  const head=commit(f.repo,"contract retirement");
  const result=buildProductionPlan({repo:f.repo,baseSha:f.base,headSha:head});
  assert.deepEqual(result.retiredFunctions.map(({slug,productionAction,executionAuthorized})=>({slug,productionAction,executionAuthorized})),[{slug:"other",productionAction:"NONE_NOT_AUTHORIZED",executionAuthorized:false}]);
  assert.equal(result.runtimeDeploymentRequired,false);
  assert.notEqual(uncontracted,head);
});
test("versioned single-route retirement is conditional and refuses missing cutover evidence", () => {
  const f=fixture();
  const before=buildProductionPlan({repo:f.repo,baseSha:f.base,headSha:f.base}).functions.find(({slug})=>slug==="other");
  write(f.repo,"supabase/config.toml",`[functions.decision-v13]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/decision-v13/index.ts"\n`);
  execFileSync("git",["rm","supabase/functions/other/index.ts"],{cwd:f.repo});
  const contract={version:"backyrd-function-retirements-v2",projectRef:"hjgcrrzfjchzqoegcywn",remoteState:"NOT_QUERIED",productionAction:"DELETE_AFTER_VERIFIED_SINGLE_ROUTE_CUTOVER",executionAuthorized:false,
    requiredPreconditions:["EXACT_POST_MERGE_MAIN_AND_ARTIFACT","CURRENT_REMOTE_FUNCTION_IDENTITY_MATCHES","PRODUCT_BACKEND_OFF_SMOKE_GREEN","OLD_CLIENT_INCOMPATIBILITY_FAILS_CLOSED","EXACT_MOBILE_OTA_AND_IPHONE_SMOKE_GREEN","EMERGENCY_OFF_READY"],
    retirements:[{slugSha256:createHash("sha256").update("other").digest("hex"),previousConfigHash:before.configHash,previousSourceSetHash:before.sourceSetHash,repositoryDisposition:"DELETE_SOURCE_AND_CONFIG",reason:"SINGLE_ROUTE_CUTOVER_WITH_UNPROVEN_HISTORICAL_CLIENT_USAGE"}]};
  write(f.repo,"supabase/production/function-retirements.json",`${JSON.stringify(contract,null,2)}\n`);
  const head=commit(f.repo,"conditional retirement");
  const result=buildProductionPlan({repo:f.repo,baseSha:f.base,headSha:head});
  assert.deepEqual(result.retiredFunctions.map(({productionAction,executionAuthorized})=>({productionAction,executionAuthorized})),[{productionAction:"DELETE_AFTER_VERIFIED_SINGLE_ROUTE_CUTOVER",executionAuthorized:false}]);
  contract.requiredPreconditions.pop();
  write(f.repo,"supabase/production/function-retirements.json",`${JSON.stringify(contract,null,2)}\n`);
  assert.throws(()=>plan(f,commit(f.repo,"remove cutover precondition")),/function_retirement_authority_open/);
});
test("Published migration mutation -> fail closed", () => { const f=fixture(); write(f.repo,"supabase/migrations/20260901000000_existing.sql","select 1;\n"); const withMigration=commit(f.repo,"migration"); write(f.repo,"supabase/migrations/20260901000000_existing.sql","select 2;\n"); const head=commit(f.repo,"mutate"); assert.throws(()=>buildProductionPlan({repo:f.repo,baseSha:withMigration,headSha:head}),/published_migration_is_not_immutable/); });
test("Audited failed canonical migration -> recover exact unchanged scope once", () => { const f=fixture(); const migration="supabase/migrations/20260901191833_gate5_forward.sql"; const source="select 1;\n"; write(f.repo,migration,source); const failedMain=commit(f.repo,"failed canonical main"); const digest=execFileSync("sha256sum",[join(f.repo,migration)],{encoding:"utf8"}).split(/\s+/)[0]; write(f.repo,"supabase/production/pending-migration-recovery.json",`${JSON.stringify({version:"backyrd-pending-migration-recovery-v1",projectRef:"hjgcrrzfjchzqoegcywn",failedCanonicalMainSha:failedMain,failedDeploymentRunId:33552000155,failureStage:"BEFORE_MIGRATION_APPLY",migrations:[{path:migration,sha256:digest}]},null,2)}\n`); const head=commit(f.repo,"recovery"); const result=buildProductionPlan({repo:f.repo,baseSha:failedMain,headSha:head}); assert.deepEqual(result.migrations,[{path:migration,sha256:digest}]); assert.equal(result.migrationRecovery.failedCanonicalMainSha,failedMain); assert.equal(result.runtimeDeploymentRequired,true); });
test("Migration recovery with a different base or bytes fails closed", () => { const f=fixture(); const migration="supabase/migrations/20260901191833_gate5_forward.sql"; write(f.repo,migration,"select 1;\n"); const failedMain=commit(f.repo,"failed canonical main"); const document={version:"backyrd-pending-migration-recovery-v1",projectRef:"hjgcrrzfjchzqoegcywn",failedCanonicalMainSha:"0".repeat(40),failedDeploymentRunId:33552000155,failureStage:"BEFORE_MIGRATION_APPLY",migrations:[{path:migration,sha256:"0".repeat(64)}]}; write(f.repo,"supabase/production/pending-migration-recovery.json",`${JSON.stringify(document,null,2)}\n`); const head=commit(f.repo,"invalid recovery"); assert.throws(()=>buildProductionPlan({repo:f.repo,baseSha:failedMain,headSha:head}),/migration_recovery_base_mismatch/); });

const preappliedDocument = (base, migration, digest) => ({
  version: "backyrd-preapplied-migration-import-v2",
  projectRef: "hjgcrrzfjchzqoegcywn",
  canonicalBaseSha: base,
  remoteState: "REMOTE_UP_TO_DATE",
  verifiedAt: "2026-09-06T08:09:34Z",
  authorization: "Founder-authorized Events V1 evidence re-certification",
  productionEvidence: {
    migrationLedger: "STATEMENT_CONTENT_MATCH",
    applicationSchemaEntryCount: 1,
    applicationSchemaSha256: "1".repeat(64),
    publicAclSha256: "2".repeat(64),
    externalEventSourcesEnabled: false,
  },
  migrations: [{
    path: migration,
    sha256: digest,
    productionStatementCount: 1,
    productionStatementSha256: "3".repeat(64),
  }],
});

test("Founder-authorized pre-applied migrations require exact bytes and Production evidence", () => {
  const f=fixture();
  const migration="supabase/migrations/20260905193445_events_v1.sql";
  write(f.repo,migration,"select 1;\n");
  const digest=execFileSync("sha256sum",[join(f.repo,migration)],{encoding:"utf8"}).split(/\s+/)[0];
  write(f.repo,"supabase/canonical/application-schema-events-v1.sha256",`${"1".repeat(64)}\n`);
  write(f.repo,"supabase/canonical/public-acl-events-v1.sha256",`${"2".repeat(64)}\n`);
  write(f.repo,"supabase/production/preapplied-migration-import.json",`${JSON.stringify(preappliedDocument(f.base,migration,digest),null,2)}\n`);
  const result=plan(f,commit(f.repo,"pre-applied import"));
  assert.equal(result.migrations.length,1);
  assert.deepEqual(result.pendingMigrations,[]);
  assert.equal(result.preappliedMigrationImport.migrations[0].productionStatementSha256,"3".repeat(64));
  assert.equal(result.runtimeDeploymentRequired,false);
});

test("Pre-applied migration import fails closed on base, bytes, schema, ACL or evidence mismatch", () => {
  for (const mutation of [
    (document) => { document.canonicalBaseSha="0".repeat(40); },
    (document) => { document.migrations[0].sha256="0".repeat(64); },
    (document) => { document.productionEvidence.applicationSchemaSha256="0".repeat(64); },
    (document) => { document.productionEvidence.publicAclSha256="0".repeat(64); },
    (document) => { document.productionEvidence.externalEventSourcesEnabled=true; },
  ]) {
    const f=fixture();
    const migration="supabase/migrations/20260905193445_events_v1.sql";
    write(f.repo,migration,"select 1;\n");
    const digest=execFileSync("sha256sum",[join(f.repo,migration)],{encoding:"utf8"}).split(/\s+/)[0];
    write(f.repo,"supabase/canonical/application-schema-events-v1.sha256",`${"1".repeat(64)}\n`);
    write(f.repo,"supabase/canonical/public-acl-events-v1.sha256",`${"2".repeat(64)}\n`);
    const document=preappliedDocument(f.base,migration,digest);
    mutation(document);
    write(f.repo,"supabase/production/preapplied-migration-import.json",`${JSON.stringify(document,null,2)}\n`);
    assert.throws(()=>plan(f,commit(f.repo,"invalid pre-applied import")),/preapplied_migration_/);
  }
});

test("observed Product ledger subtracts only the exact 13-migration prefix", () => {
  const f=fixture();
  const migrations=[];
  for (let n=11;n<=23;n++) {
    const path=`supabase/migrations/202609190904${n}_prior_${n}.sql`;
    write(f.repo,path,`select ${n};\n`);
    migrations.push({path,sha256:createHash("sha256").update(`select ${n};\n`).digest("hex"),productionStatementCount:1,productionStatementSha256:"a".repeat(64)});
  }
  const pending="supabase/migrations/20260919120432_pending.sql";
  write(f.repo,pending,"select 99;\n");
  const document={version:"backyrd-preapplied-product-migrations-v1",projectRef:"hjgcrrzfjchzqoegcywn",canonicalBaseSha:f.base,
    observation:"READ_ONLY_PRODUCTION_LEDGER_NOT_APPLY_RECEIPT",observedAt:"2026-09-19T12:51:40Z",
    remoteMigrationCount:152,remoteMigrationTip:"20260919090423",backupRunId:35443861446,
    restoreProbe:"NOT_PERFORMED_FOUNDER_RISK_ACCEPTED",migrations};
  write(f.repo,"supabase/production/preapplied-product-migrations-v1.json",`${JSON.stringify(document)}\n`);
  const result=plan(f,commit(f.repo,"observed prior apply"));
  assert.deepEqual(result.pendingMigrations.map(({path})=>path),[pending]);
  assert.equal(result.productPreappliedImport.migrations.length,13);
  document.migrations[0].sha256="0".repeat(64);
  write(f.repo,"supabase/production/preapplied-product-migrations-v1.json",`${JSON.stringify(document)}\n`);
  assert.throws(()=>plan(f,commit(f.repo,"tampered evidence")),/product_preapplied_migration_identity_invalid/);
});

test("Product pre-applied observation cannot skip a middle migration", () => {
  const f=fixture();
  const migrations=[];
  for (let n=11;n<=24;n++) {
    const path=`supabase/migrations/202609190904${n}_prior_${n}.sql`;
    write(f.repo,path,`select ${n};\n`);
    if (n!==12) migrations.push({path,sha256:createHash("sha256").update(`select ${n};\n`).digest("hex"),productionStatementCount:1,productionStatementSha256:"a".repeat(64)});
  }
  write(f.repo,"supabase/production/preapplied-product-migrations-v1.json",`${JSON.stringify({version:"backyrd-preapplied-product-migrations-v1",projectRef:"hjgcrrzfjchzqoegcywn",canonicalBaseSha:f.base,observation:"READ_ONLY_PRODUCTION_LEDGER_NOT_APPLY_RECEIPT",observedAt:"2026-09-19T12:51:40Z",remoteMigrationCount:152,remoteMigrationTip:"20260919090423",backupRunId:35443861446,restoreProbe:"NOT_PERFORMED_FOUNDER_RISK_ACCEPTED",migrations})}\n`);
  assert.throws(()=>plan(f,commit(f.repo,"gap")),/product_preapplied_scope_mismatch/);
});

test('isolated safety release preserves earlier research and Volta receipts and never deploys Booking', async()=>{
 const {RESEARCH_MIGRATION:research,RESEARCH_SAFETY_MIGRATION:safety,VOLTA_MIGRATIONS:volta,SAFETY_DEFERRED_MIGRATIONS:deferred}=await import('./isolated-research-migration.mjs');
 const f=fixture();
 for(const item of [...deferred,research,...volta,safety])write(f.repo,item.path,readFileSync(new URL('../../'+item.path,import.meta.url)));
 const prior=commit(f.repo,'existing canonical migrations');
 const receipt={status:'APPLIED_AND_VERIFIED',sourceSha:prior,deploymentRunId:1,manifestHash:'a'.repeat(64)};
 const state={supabase:{isolatedResearchRelease:{...receipt,migration:research},isolatedVoltaRelease:{...receipt,migrations:volta}}};
 write(f.repo,'delivery/production-state.json',JSON.stringify(state));
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({isolatedResearchMigrationScope:{contractVersion:'backyrd.isolated-research-migration-scope@1.0',baseSha:f.base,migrations:[safety],deferredMigrations:deferred,backupRunId:1,executionAuthorized:false}}));
 const candidate=commit(f.repo,'approved isolated safety scope');
 const selected=plan(f,candidate);
 assert.deepEqual(selected.pendingMigrations,[safety]);assert.deepEqual(selected.deferredMigrations,deferred);assert.deepEqual(selected.deployFunctions,[]);
 state.supabase.isolatedResearchSafetyRelease={...receipt,sourceSha:candidate,migration:safety};
 write(f.repo,'delivery/production-state.json',JSON.stringify(state));
 const after=plan(f,commit(f.repo,'verified isolated safety receipt'));
 assert.deepEqual(after.pendingMigrations,[]);assert.deepEqual(after.deferredMigrations,deferred);
 assert.equal(after.appliedResearch.migration.path,research.path);assert.deepEqual(after.appliedVolta.migrations,volta);
});

test('isolated research deployment and its verified receipt never mark deferred Booking as shipped', async()=>{
 const {RESEARCH_MIGRATION:target,DEFERRED_BOOKING_MIGRATIONS:deferred}=await import('./isolated-research-migration.mjs');
 const f=fixture();
 for(const item of [...deferred,target])write(f.repo,item.path,readFileSync(new URL('../../'+item.path,import.meta.url)));
 const scope={contractVersion:'backyrd.isolated-research-migration-scope@1.0',baseSha:f.base,migrations:[target],deferredMigrations:deferred,backupRunId:1,executionAuthorized:false};
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({isolatedResearchMigrationScope:scope}));
 const selectedHead=commit(f.repo,'isolated research candidate');
 const selected=plan(f,selectedHead);assert.deepEqual(selected.pendingMigrations,[target]);assert.deepEqual(selected.deferredMigrations,deferred);
 assert.equal(selected.migrations.length,5);assert.equal(selected.deployFunctions.length,0);
 write(f.repo,'delivery/production-state.json',JSON.stringify({supabase:{isolatedResearchRelease:{status:'APPLIED_AND_VERIFIED',migration:target,sourceSha:selectedHead,deploymentRunId:1,manifestHash:'a'.repeat(64)}}}));
 const observed=plan(f,commit(f.repo,'verified isolated receipt'));assert.deepEqual(observed.pendingMigrations,[]);assert.deepEqual(observed.deferredMigrations,deferred);
 write(f.repo,'delivery/product-authority-v1.json','{}');
 assert.deepEqual(plan(f,commit(f.repo,'later Booking release still needs approval')).pendingMigrations,deferred);
});

test('Rhassoul isolated plan preserves every historical applied receipt and all five exclusions',async()=>{
 const {RESEARCH_MIGRATION:research,RESEARCH_SAFETY_MIGRATION:safety,RESEARCH_RHASSOUL_MIGRATION:rhassoul,VOLTA_MIGRATIONS:volta,SAFETY_DEFERRED_MIGRATIONS:deferred}=await import('./isolated-research-migration.mjs');
 const f=fixture();
 for(const item of [...deferred,research,...volta,safety,rhassoul])write(f.repo,item.path,readFileSync(new URL('../../'+item.path,import.meta.url)));
 const prior=commit(f.repo,'canonical migration history');
 const receipt={status:'APPLIED_AND_VERIFIED',sourceSha:prior,deploymentRunId:1,manifestHash:'a'.repeat(64)};
 const state={supabase:{isolatedResearchRelease:{...receipt,migration:research},isolatedVoltaRelease:{...receipt,migrations:volta},isolatedResearchSafetyRelease:{...receipt,migration:safety}}};
 write(f.repo,'delivery/production-state.json',JSON.stringify(state));
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({isolatedResearchMigrationScope:{contractVersion:'backyrd.isolated-research-migration-scope@1.0',baseSha:f.base,migrations:[rhassoul],deferredMigrations:deferred,backupRunId:1,executionAuthorized:false}}));
 const candidate=commit(f.repo,'bounded Rhassoul authority');const selected=plan(f,candidate);
 assert.deepEqual(selected.pendingMigrations,[rhassoul]);assert.deepEqual(selected.deferredMigrations,deferred);assert.deepEqual(selected.deployFunctions,[]);
 state.supabase.isolatedResearchRhassoulRelease={...receipt,sourceSha:candidate,migration:rhassoul};write(f.repo,'delivery/production-state.json',JSON.stringify(state));
 const after=plan(f,commit(f.repo,'verified Rhassoul receipt'));
 assert.deepEqual(after.pendingMigrations,[]);assert.deepEqual(after.deferredMigrations,deferred);
 assert.equal(after.appliedResearch.migration.path,research.path);assert.equal(after.appliedResearchSafety.migration.path,safety.path);assert.equal(after.appliedResearchRhassoul.migration.path,rhassoul.path);assert.deepEqual(after.appliedVolta.migrations,volta);
});

test('Admin category isolated plan preserves historical receipts and all five exclusions',async()=>{
 const {ADMIN_CATEGORY_MIGRATION:category,RESEARCH_MIGRATION:research,RESEARCH_SAFETY_MIGRATION:safety,RESEARCH_RHASSOUL_MIGRATION:rhassoul,VOLTA_MIGRATIONS:volta,SAFETY_DEFERRED_MIGRATIONS:deferred}=await import('./isolated-research-migration.mjs');
 const f=fixture();
 for(const item of [...deferred,research,...volta,safety,rhassoul,category])write(f.repo,item.path,readFileSync(new URL('../../'+item.path,import.meta.url)));
 const prior=commit(f.repo,'canonical migration history');
 const receipt={status:'APPLIED_AND_VERIFIED',sourceSha:prior,deploymentRunId:1,manifestHash:'a'.repeat(64)};
 const state={supabase:{isolatedResearchRelease:{...receipt,migration:research},isolatedVoltaRelease:{...receipt,migrations:volta},isolatedResearchSafetyRelease:{...receipt,migration:safety}}};
 write(f.repo,'delivery/production-state.json',JSON.stringify(state));
 state.supabase.isolatedResearchRhassoulRelease={...receipt,migration:rhassoul};write(f.repo,'delivery/production-state.json',JSON.stringify(state));
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({isolatedResearchMigrationScope:{contractVersion:'backyrd.isolated-research-migration-scope@1.0',baseSha:f.base,migrations:[category],deferredMigrations:deferred,backupRunId:1,executionAuthorized:false}}));
 const candidate=commit(f.repo,'bounded category authority');const selected=plan(f,candidate);
 assert.deepEqual(selected.migrationPushFlags,[]);assert.deepEqual(selected.pendingMigrations,[category]);assert.deepEqual(selected.deferredMigrations,deferred);assert.deepEqual(selected.deployFunctions,[]);
 state.supabase.isolatedAdminCategoryRelease={...receipt,sourceSha:candidate,migration:category};write(f.repo,'delivery/production-state.json',JSON.stringify(state));
 const after=plan(f,commit(f.repo,'verified category receipt'));
 assert.deepEqual(after.pendingMigrations,[]);assert.deepEqual(after.deferredMigrations,deferred);
 assert.equal(after.appliedResearch.migration.path,research.path);assert.equal(after.appliedResearchSafety.migration.path,safety.path);assert.equal(after.appliedResearchRhassoul.migration.path,rhassoul.path);assert.deepEqual(after.appliedVolta.migrations,volta);assert.equal(after.appliedAdminCategory.migration.path,category.path);
});

test('area reservation save repair has a complete isolated plan and independently verified receipt',async()=>{
 const {AREA_RESERVATION_MIGRATION:area,ADMIN_CATEGORY_MIGRATION:category,RESEARCH_MIGRATION:research,RESEARCH_SAFETY_MIGRATION:safety,RESEARCH_RHASSOUL_MIGRATION:rhassoul,VOLTA_MIGRATIONS:volta,DEFERRED_BOOKING_MIGRATIONS:deferred}=await import('./isolated-research-migration.mjs');
 const f=fixture();for(const item of [...deferred,research,...volta,safety,rhassoul,category,area])write(f.repo,item.path,readFileSync(new URL('../../'+item.path,import.meta.url)));
 const prior=commit(f.repo,'canonical migration history');const receipt={status:'APPLIED_AND_VERIFIED',sourceSha:prior,deploymentRunId:1,manifestHash:'a'.repeat(64)};
 const state={supabase:{isolatedResearchRelease:{...receipt,migration:research},isolatedVoltaRelease:{...receipt,migrations:volta},isolatedResearchSafetyRelease:{...receipt,migration:safety},isolatedResearchRhassoulRelease:{...receipt,migration:rhassoul},isolatedAdminCategoryRelease:{...receipt,migration:category}}};
 write(f.repo,'delivery/production-state.json',JSON.stringify(state));write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({isolatedResearchMigrationScope:{contractVersion:'backyrd.isolated-research-migration-scope@1.0',baseSha:f.base,migrations:[area],deferredMigrations:deferred,backupRunId:1,executionAuthorized:false}}));
 const candidate=commit(f.repo,'bounded area reservation authority');const selected=plan(f,candidate);assert.deepEqual(selected.migrationPushFlags,["--include-all"]);assert.deepEqual(selected.pendingMigrations,[area]);assert.deepEqual(selected.deferredMigrations,deferred);assert.deepEqual(selected.deployFunctions,[]);
 state.supabase.isolatedAreaReservationRelease={...receipt,sourceSha:candidate,migration:area};write(f.repo,'delivery/production-state.json',JSON.stringify(state));const after=plan(f,commit(f.repo,'verified area reservation receipt'));
 assert.deepEqual(after.migrationPushFlags,[]);assert.deepEqual(after.pendingMigrations,[]);assert.deepEqual(after.deferredMigrations,deferred);assert.equal(after.appliedAreaReservation.migration.path,area.path);assert.equal(after.appliedAdminCategory.migration.path,category.path);assert.equal(after.appliedResearchRhassoul.migration.path,rhassoul.path);assert.deepEqual(after.appliedVolta.migrations,volta);
});

test('regional Decision plan includes exact SQL plus runtime changes and verified receipt enables subsequent code-only delivery',async()=>{
 const {REGIONAL_DECISION_MIGRATION:regional,DEFERRED_BOOKING_MIGRATIONS:deferred}=await import('./isolated-research-migration.mjs');
 const f=fixture();
 for(const item of [...deferred,regional])write(f.repo,item.path,readFileSync(new URL('../../'+item.path,import.meta.url)));
 write(f.repo,'packages/shared/runtime.mjs','export const revision = 2;\n');
 const scope={contractVersion:'backyrd.regional-decision-delivery-scope@1.0',baseSha:f.base,migrations:[regional],deferredMigrations:deferred,
   functions:['decision-v13','decision-admin-diagnostic'],backupRunId:1,executionAuthorized:false};
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({regionalDecisionDeliveryScope:scope}));
 const candidate=commit(f.repo,'regional Decision release fixture');const selected=plan(f,candidate);
 assert.deepEqual(selected.pendingMigrations,[regional]);assert.deepEqual(selected.deferredMigrations,deferred);
 assert.deepEqual(selected.deployFunctions,['decision-v13']);assert.deepEqual(selected.migrationPushFlags,[]);
 assert.deepEqual(selected.isolatedResearchScope,scope);
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({regionalDecisionDeliveryScope:scope,codeOnlyDeliveryScope:{}}));
 assert.throws(()=>plan(f,commit(f.repo,'conflicting scope fixture')),/release_scope_conflict/);
 write(f.repo,'delivery/production-state.json',JSON.stringify({supabase:{regionalDecisionRelease:{status:'APPLIED_AND_VERIFIED',migration:regional,sourceSha:candidate,deploymentRunId:1,manifestHash:'a'.repeat(64)}}}));
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({codeOnlyDeliveryScope:{contractVersion:'backyrd.code-only-delivery-scope@1.0',functions:scope.functions,deferredMigrations:deferred}}));
 const after=plan(f,commit(f.repo,'verified regional receipt fixture'));
 assert.deepEqual(after.pendingMigrations,[]);assert.deepEqual(after.deferredMigrations,deferred);assert.equal(after.appliedRegionalDecision.migration.path,regional.path);
});

test('Beta security release binds exact SQL pair, one password flag and verified restore bytes',async()=>{
 const {BETA_SECURITY_MIGRATION:target,ANALYTICS_PRIVACY_REPAIR_MIGRATION:repair,DEFERRED_BOOKING_MIGRATIONS:deferred}=await import('./isolated-research-migration.mjs');
 const targets=[target,repair];
 const f=fixture();write(f.repo,'supabase/production/auth-config.json',authConfig());f.base=commit(f.repo,'existing auth baseline');
 for(const item of [...deferred,...targets])write(f.repo,item.path,readFileSync(new URL('../../'+item.path,import.meta.url)));
 const document=JSON.parse(authConfig());document.config.password_hibp_enabled=true;
 const bytes=JSON.stringify(document);write(f.repo,'supabase/production/auth-config.json',bytes);
 const receipt={version:'backyrd-backup-restore-drill-v1',status:'PASS',foreignKeysValidated:true,sourceType:'VERIFIED_AWS_ARCHIVE',sourceArchiveSha256:'a'.repeat(64),sourceMainSha:f.base,sourceCreatedAt:'2026-11-01T18:26:00Z',productionWrites:0,productionCutoverTested:false};
 for(const key of ['schemaAndAclMatch','allCopiedRowsMatch','databaseServicesStopped','sourceSchemaAndRowsComparedBeforeAnyRepair','sequencesMatch','allMediaBytesMatch','bucketControlsRestored','outboundNetworkDisabled','independentDatabaseAndMediaTargets','disposableTargetsRemoved'])receipt[key]=true;
 const path='delivery/recovery/beta-security-rehearsal-v1.json';let restoreBytes=JSON.stringify(receipt);write(f.repo,path,restoreBytes);
 const scope={contractVersion:'backyrd.beta-security-delivery-scope@1.0',executionAuthorized:false,baseSha:f.base,migrations:targets,deferredMigrations:deferred,backupRunId:1,restoreDrill:{path,sha256:createHash('sha256').update(restoreBytes).digest('hex'),runId:2},authConfig:{path:'supabase/production/auth-config.json',sha256:createHash('sha256').update(bytes).digest('hex'),keys:['password_hibp_enabled']},deferredFunctionChanges:[]};
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({betaSecurityDeliveryScope:scope}));
 const accepted=plan(f,commit(f.repo,'bounded security release'));
 assert.deepEqual(accepted.pendingMigrations,targets);assert.deepEqual(accepted.deferredMigrations,deferred);assert.deepEqual(accepted.deployFunctions,[]);assert.deepEqual(accepted.authConfig.keys,['password_hibp_enabled']);
 const {prepareResearchMigrationWorkspace}=await import('./isolated-research-migration.mjs');
 const output=mkdtempSync(join(tmpdir(),'backyrd-security-workspace-'));
 prepareResearchMigrationWorkspace(accepted,f.repo,output);
 assert.equal(readFileSync(join(output,target.path),'utf8'),readFileSync(new URL('../../'+target.path,import.meta.url),'utf8'));
 const {existsSync}=await import('node:fs');for(const item of deferred)assert.equal(existsSync(join(output,item.path)),false);
 Object.assign(receipt,{status:'PASS_WITH_REHEARSED_INTEGRITY_REPAIR',foreignKeysValidated:false,foreignKeysAfterRehearsedRepairValidated:true,proposedIntegrityRepair:{migration:repair,removedDeadReferences:37,sourceConstraint:'public.analytics_events.analytics_events_user_id_fkey'}});
 restoreBytes=JSON.stringify(receipt);scope.restoreDrill.sha256=createHash('sha256').update(restoreBytes).digest('hex');
 write(f.repo,path,restoreBytes);write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({betaSecurityDeliveryScope:scope}));
 assert.deepEqual(plan(f,commit(f.repo,'honest exact-repair rehearsal')).pendingMigrations,targets);
 const forged=JSON.stringify({...receipt,status:'PASS'});scope.restoreDrill.sha256=createHash('sha256').update(forged).digest('hex');
 write(f.repo,path,forged);write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({betaSecurityDeliveryScope:scope}));
 assert.throws(()=>plan(f,commit(f.repo,'false original-source integrity claim')),/restore_evidence_invalid/);
 scope.restoreDrill.sha256=createHash('sha256').update(restoreBytes).digest('hex');write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({betaSecurityDeliveryScope:scope}));

 write(f.repo,path,JSON.stringify({...receipt,allMediaBytesMatch:false}));assert.throws(()=>plan(f,commit(f.repo,'tampered restore')),/restore_evidence_invalid/);
 write(f.repo,path,restoreBytes);document.config.mailer_subjects_recovery='Unapproved changed subject';write(f.repo,'supabase/production/auth-config.json',JSON.stringify(document));assert.throws(()=>plan(f,commit(f.repo,'unbound auth change')),/beta_security_scope_invalid/);
 write(f.repo,'supabase/production/auth-config.json',bytes);write(f.repo,'packages/shared/runtime.mjs','export const value = 999;\n');assert.throws(()=>plan(f,commit(f.repo,'unbound runtime change')),/release_scope_conflict/);
});

const appliedAuthFixture = () => {
 const f=fixture(), path='supabase/production/auth-config.json';
 const document=JSON.parse(authConfig());document.config.password_hibp_enabled=true;
 const bytes=JSON.stringify(document,null,2)+'\n';write(f.repo,path,bytes);
 const sourceSha=commit(f.repo,'deployed password protection');
 const receipt={status:'APPLIED_AND_VERIFIED',path,sha256:createHash('sha256').update(bytes).digest('hex'),keys:['password_hibp_enabled'],sourceSha,deploymentRunId:123,manifestHash:'a'.repeat(64),verified:{password_hibp_enabled:true}};
 const save=()=>write(f.repo,'delivery/production-state.json',JSON.stringify({supabase:{betaSecurityAuthRelease:receipt}}));
 return {f,document,receipt,save};
};
test('verified scoped Auth receipt prevents reapplying Auth without advancing global baseline',()=>{
 const {f,save}=appliedAuthFixture();save();const result=plan(f,commit(f.repo,'record live Auth receipt'));
 assert.equal(result.authConfig.deploy,false);assert.deepEqual(result.authConfig.keys,[]);assert.equal(result.runtimeDeploymentRequired,false);assert.equal(result.baseSha,f.base);
});
test('later Auth change is compared with the independently verified deployment',()=>{
 const {f,save,document}=appliedAuthFixture();save();commit(f.repo,'record live Auth receipt');
 document.config.mailer_subjects_confirmation='Updated confirmation';write(f.repo,'supabase/production/auth-config.json',JSON.stringify(document));
 const result=plan(f,commit(f.repo,'new mail subject'));assert.equal(result.authConfig.deploy,true);assert.deepEqual(result.authConfig.keys,['mailer_subjects_confirmation']);
});
test('scoped Auth receipt cannot hide tampered source bytes',()=>{
 const {f,save,receipt}=appliedAuthFixture();receipt.sha256='b'.repeat(64);save();assert.throws(()=>plan(f,commit(f.repo)),/applied_auth_receipt_invalid/);
});
test('scoped Auth receipt rejects unverified flags and non-ancestor sources',()=>{
 for (const mutate of [r=>{r.verified.password_hibp_enabled=false;},r=>{r.sourceSha='f'.repeat(40);},r=>{r.keys.push('smtp_host');}]) {
  const {f,save,receipt}=appliedAuthFixture();mutate(receipt);save();assert.throws(()=>plan(f,commit(f.repo)),/applied_auth_receipt_invalid/);
 }
});
test("WeatherKit delivery is bound to one exact authenticated function after verified Social release",async()=>{
 const {validateWeatherContextDeliveryScope:check}=await import('./supabase-production-plan.mjs');
 const sourceSha='a'.repeat(40),hash='b'.repeat(64);
 const input={scope:{contractVersion:'backyrd.weather-context-delivery-scope@1.0',executionAuthorized:false,appliedSocialSourceSha:sourceSha,function:{slug:'weather-context',sourceSetHash:hash}},appliedSocial:{sourceSha},functions:[{slug:'weather-context',deploy:true,verifyJwt:true,sourceSetHash:hash}],authDeploy:false,retiredFunctions:[]};
 assert.equal(check(input),'weather-context');
 for(const patch of [{appliedSocial:null},{authDeploy:true},{retiredFunctions:[{slug:'other'}]},{functions:[{...input.functions[0],verifyJwt:false}]},{functions:[{...input.functions[0],sourceSetHash:'c'.repeat(64)}]},{scope:{...input.scope,executionAuthorized:true}},{scope:{...input.scope,function:{slug:'other',sourceSetHash:hash}}}])assert.throws(()=>check({...input,...patch}),/weather_context_delivery_scope_invalid/);
});

test("the imported November 14 ledger requires all four exact remote statement hashes", async () => {
  const { NOV14_ADMIN_MIGRATIONS, verifyNov14AdminLedger } = await import("./preapplied-admin-ledger.mjs");
  const rows = NOV14_ADMIN_MIGRATIONS.map(({ path, sha256 }) => {
    const [, version, name] = /\/(\d{14})_([a-z_]+)\.sql$/.exec(path);
    return { version, name, statement_count: 1, statement_sha256: sha256 };
  });
  assert.doesNotThrow(() => verifyNov14AdminLedger(rows));
  assert.throws(() => verifyNov14AdminLedger(rows.slice(1)), /remote_ledger_scope_mismatch/);
  const changed = [...rows];
  changed[0] = { ...changed[0], statement_sha256: "0".repeat(64) };
  assert.throws(() => verifyNov14AdminLedger(changed), /remote_ledger_identity_mismatch/);
});


const ownerAccessFixture=()=>{
 const f=fixture();
 const config=readFileSync(join(f.repo,'supabase/config.toml'),'utf8')+'\n[functions.send-spot-claim-approved-email]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/send-spot-claim-approved-email/index.ts"\n';
 write(f.repo,'supabase/config.toml',config);
 write(f.repo,'supabase/functions/send-spot-claim-approved-email/index.ts','export const email = "old";\n');
 f.base=commit(f.repo,'existing Owner function');
 write(f.repo,'supabase/functions/send-spot-claim-approved-email/index.ts','export const email = "safe direct Owner link";\n');
 const candidate=commit(f.repo,'Owner template candidate');
 const identity=getFunctionSourceIdentity({repo:f.repo,ref:candidate,slug:'send-spot-claim-approved-email'});
 const scope={contractVersion:'backyrd.code-only-delivery-scope@1.0',functions:['send-spot-claim-approved-email'],ownerAccessSourceSetHash:identity.sourceSetHash,deferredMigrations:[]};
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({codeOnlyDeliveryScope:scope}));
 return {...f,scope};
};
test('Owner access release binds one exact authenticated email Function without SQL, Auth or Decision deployment',()=>{
 const f=ownerAccessFixture(),p=plan(f,commit(f.repo));
 assert.deepEqual(p.deployFunctions,['send-spot-claim-approved-email']);assert.deepEqual(p.pendingMigrations,[]);assert.equal(p.authConfig,null);
});
test('Owner access scope rejects missing/hash-drifted authority, altered source, extra functions, JWT relaxation and new SQL',()=>{
 for(const edit of [
  f=>{delete f.scope.ownerAccessSourceSetHash;write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({codeOnlyDeliveryScope:f.scope}));},
  f=>{f.scope.ownerAccessSourceSetHash='f'.repeat(64);write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({codeOnlyDeliveryScope:f.scope}));},
  f=>write(f.repo,'supabase/functions/send-spot-claim-approved-email/index.ts','export const email = "unreviewed";\n'),
  f=>write(f.repo,'packages/shared/runtime.mjs','export const value = 3;\n'),
  f=>{f.scope.functions.push('decision-v13');write(f.repo,'delivery/product-authority-v1.json',JSON.stringify({codeOnlyDeliveryScope:f.scope}));},
  f=>write(f.repo,'supabase/config.toml',readFileSync(join(f.repo,'supabase/config.toml'),'utf8').replace(/(\[functions.send-spot-claim-approved-email\][\s\S]*?)verify_jwt = true/,'$1verify_jwt = false')),
  f=>write(f.repo,'supabase/migrations/20261203000100_unapproved.sql','select 1;\n'),
  f=>write(f.repo,'supabase/production/auth-config.json',authConfig()),
 ]){const f=ownerAccessFixture();edit(f);assert.throws(()=>plan(f,commit(f.repo)),/code_only_delivery_scope_invalid/);}
});

test('generic SQL scope runs through the canonical planner and rejects an extra migration', async () => {
 const { prepareSqlRelease }=await import('../ci/prepare-sql-release.mjs');
 const { DEFERRED_BOOKING_MIGRATIONS }=await import('./isolated-research-migration.mjs');
 const { prepareResearchMigrationWorkspace }=await import('./isolated-research-migration.mjs');
 const f=fixture();
 // Canonical Booking hashes are deliberately real immutable repository inputs.
 const realRoot=new URL('../..',import.meta.url).pathname;
 for(const row of DEFERRED_BOOKING_MIGRATIONS)write(f.repo,row.path,readFileSync(join(realRoot,row.path)));
 const migration='supabase/migrations/20261206000000_generic_scope_fixture.sql',sql='select 1;\n',testPath='supabase/tests/generic_scope_fixture.sql',testSql='-- backyrd:authorization-positive\n-- backyrd:authorization-negative\nselect 1;';
 write(f.repo,migration,sql);write(f.repo,testPath,testSql);
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 const evidencePath='delivery/database-releases/generic-scope-fixture.json';
 write(f.repo,evidencePath,JSON.stringify({schemaVersion:'backyrd-database-evidence-v1',kind:'release',id:'generic-scope-fixture',migrations:[{path:migration,sha256:sha(sql)}],tests:[{path:testPath,sha256:sha(testSql)}],fingerprints:{publicAclSha256:'a'.repeat(64),applicationSchemaSha256:'b'.repeat(64)}}));
 write(f.repo,'packages/shared/runtime.mjs','export const value = 2;\n');
 const candidate=commit(f.repo,'candidate SQL with tests');
 const prior={codeOnlyDeliveryScope:{contractVersion:'backyrd.code-only-delivery-scope@1.0',functions:['decision-v13'],deferredMigrations:DEFERRED_BOOKING_MIGRATIONS},completedPreviousDeliveryScope:{restoreDrill:{runId:1,artifactId:2,artifactDigest:'sha256:'+'a'.repeat(64)}}};
 const state={projectRef:'hjgcrrzfjchzqoegcywn',supabase:{shippedSourceSha:f.base}};
 const result=prepareSqlRelease({authority:prior,state,id:'generic-fixture',evidencePath,read:path=>readFileSync(join(f.repo,path)),functions:[{slug:'decision-v13',...getFunctionSourceIdentity({repo:f.repo,ref:candidate,slug:'decision-v13'})}],backup:{databaseId:1,workflowName:'Production Backup',status:'completed',conclusion:'success',createdAt:new Date().toISOString()}});
 write(f.repo,'delivery/product-authority-v1.json',JSON.stringify(result.authority));write(f.repo,'delivery/production-state.json',JSON.stringify(state));
 const p=plan(f,commit(f.repo,'reviewed bounded scope'));
 assert.deepEqual(p.pendingMigrations,result.scope.migrations);assert.deepEqual(p.deferredMigrations,DEFERRED_BOOKING_MIGRATIONS);assert.deepEqual(p.deployFunctions,['decision-v13']);
 const dir=mkdtempSync(join(tmpdir(),'generic-migration-workdir-'));
 prepareResearchMigrationWorkspace(p,f.repo,dir);
 assert.equal(readFileSync(join(dir,migration),'utf8'),sql);
 assert.throws(()=>readFileSync(join(dir,DEFERRED_BOOKING_MIGRATIONS[0].path)));
 write(f.repo,'supabase/migrations/20261206000001_extra.sql','select 2;');
 assert.throws(()=>plan(f,commit(f.repo,'unbound SQL')),/bounded_sql_pending_scope_changed/);
});
