import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyVerifiedGateResume, classifyChange, isAuthorizedBoundedMigration, isDestructiveMigration } from "./classify-change.mjs";

const policy = {
  decisionTrustAnchor: "decision-lab/config/anchor.json",
  surfacePrefixes: { mobile: ["mobile/"], web: ["web/", "packages/world-knowledge-authoring-ui/"], admin: ["admin-dashboard/", "packages/world-knowledge-authoring-ui/"], shared: ["packages/shared/"], user: ["packages/user-intelligence-vnext-core/", "scripts/user-intelligence/"], world: ["packages/world-knowledge-core/", "scripts/world-knowledge/"] },
  databasePrefixes: ["supabase/migrations/", "supabase/canonical/", "supabase/tests/"],
  authorizationPrefixes: ["mobile/app/auth/", "mobile/app/gate.tsx", "mobile/app/onboarding/index.tsx", "mobile/hooks/useAuth.tsx", "mobile/lib/authDeepLink.ts", "mobile/lib/googleSignIn.ts", "mobile/lib/signOut.ts", "mobile/lib/supabase.ts", "supabase/canonical/auth_hooks.sql", "supabase/canonical/storage.sql"],
  privilegedServerPrefixes: ["supabase/functions/", "supabase/config.toml", "supabase/production/auth-config.json"],
  decisionSemanticPrefixes: ["scripts/decision-diagnostics/nuknuk-http", "packages/decision-vnext-core/src/", "packages/world-knowledge-core/src/port.ts", "supabase/functions/decision-v13/"],
  decisionEvaluationPrefixes: ["scripts/decision-diagnostics/test_nuknuk_http", "packages/decision-vnext-core/test/", "packages/decision-vnext-core/sandbox/", "decision-lab/"],
  decisionConsumerPrefixes: ["packages/shared/", "packages/user-intelligence-vnext-core/", "packages/world-knowledge-core/"],
  decisionPipelineControlPrefixes: [".github/workflows/", "package.json", "package-lock.json", "scripts/ci/classify-change.mjs", "scripts/ci/decision-", "scripts/ci/verify-decision-shards.mjs"],
  integrationControlPrefixes: ["delivery/integration/", "docs/operations/integration/", "scripts/ci/integration-", "scripts/ci/week2-dark-wiring", "scripts/ci/founder-live-control-plane", "scripts/ci/founder-activation-control-plane", "scripts/ci/source-aware-idempotency-migration-scope", "scripts/world-knowledge/build-week1-production-release-foundation"],
  productReleasePrefixes: ["scripts/decision-diagnostics/nuknuk-http", "mobile/app/auth/", "mobile/app/gate.tsx", "mobile/app/onboarding/index.tsx", "mobile/hooks/useAuth.tsx", "mobile/lib/authDeepLink.ts", "mobile/lib/googleSignIn.ts", "mobile/lib/signOut.ts", "mobile/app/(tabs)/decision.tsx", "mobile/app/(tabs)/wohin.tsx", "mobile/lib/supabase.ts", "mobile/lib/decision/", "packages/decision-vnext-core/src/product-", "supabase/functions/decision-", "scripts/deployment/"],
  knownRepositoryPrefixes: [".github/", ".gitleaks.toml", "README.md", "admin-dashboard/", "decision-lab/", "docs/", "mobile/", "package.json", "package-lock.json", "packages/", "scripts/", "supabase/", "web/"],
  deliveryControlPrefixes: [".github/workflows/", ".gitleaks.toml", "delivery/", "scripts/ci/", "scripts/deployment/", "docs/operations/"],
  releaseEvidencePrefixes: ["docs/operations/releases/"],
  retiredPrefixes: ["decision-lab/", "scripts/decision/", "packages/decision-vnext-core/sandbox/", "docs/operations/integration/"],
};
const git = (root, args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const put = (root, path, value) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), value); };
const commit = (root, message) => { git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", message]); return git(root, ["rev-parse", "HEAD"]); };
const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "backyrd-classify-"));
  git(root, ["init", "--quiet", "-b", "main"]); git(root, ["config", "user.email", ["fixture", "example.invalid"].join("@")]); git(root, ["config", "user.name", "Fixture"]);
  put(root, "decision-lab/config/anchor.json", JSON.stringify({ protectedSemanticSourceSet: { paths: ["mobile/lib/protected-decision.ts"] } }));
  put(root, "README.md", "base\n");
  const base = commit(root, "base");
  return { root, base };
};
const plan = ({ files }) => {
  const { root, base } = fixture();
  for (const [path, value] of Object.entries(files)) put(root, path, value);
  const head = commit(root, "candidate");
  const context = { baseSha: base, headSha: head };
  return classifyChange({ root, context, policy });
};

for (const path of ['scripts/decision-diagnostics/nuknuk-http.py', 'scripts/decision-diagnostics/nuknuk-http-gateway.mjs']) {
  test(`active Mac runtime selects Product and Decision checks: ${path}`, () => {
    const result = plan({ files: { [path]: 'runtime transport change' } });
    assert.equal(result.flags.decisionSemantics, true);
    assert.equal(result.flags.productRelease, true);
    assert.ok(result.requiredGates.includes('decision'));
    assert.ok(result.requiredGates.includes('release-certification'));
  });
}
test('offline model diagnostics do not acquire active Product release authority', () => {
  const result = plan({ files: { 'scripts/decision-diagnostics/nuknuk-fit-score.py': 'offline diagnostic' } });
  assert.equal(result.flags.productRelease, false);
});

test("Founder-approved Beta feedback retention is bound to exact bytes, path and scope", () => {
  const path = "supabase/migrations/20261130092504_nuknuk_beta_feedback.sql";
  const sql = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const authority = JSON.parse(readFileSync(new URL("../../delivery/product-authority-v1.json", import.meta.url), "utf8"));
  const entry = authority.authorizedBoundedMigrations.find(item => item.path === path);
  assert.equal(isDestructiveMigration(sql), true);
  assert.equal(isAuthorizedBoundedMigration(path, sql, authority), true);
  assert.equal(plan({ files: { [path]: sql, "decision-lab/config/anchor.json": JSON.stringify(authority) } })
    .blockedReasons.includes("destructive_migration_requires_separate_founder_cto_authorization"), false);
  assert.equal(isAuthorizedBoundedMigration(path, sql, { authorizedBoundedMigrations: [] }), false);
  for (const change of [{ path: "supabase/migrations/future.sql" }, { sha256: "0".repeat(64) }, { scope: "BROAD_DELETE" }]) {
    const altered = { ...entry, ...change };
    assert.equal(isAuthorizedBoundedMigration(altered.path, sql, { authorizedBoundedMigrations: [altered] }), false);
  }
  const modified = `${sql}\ndelete from public.spots;`;
  const replacement = { ...entry, sha256: createHash("sha256").update(modified).digest("hex") };
  assert.equal(isAuthorizedBoundedMigration(path, modified, { authorizedBoundedMigrations: [replacement] }), false);
  assert.equal(plan({ files: { [path]: modified, "decision-lab/config/anchor.json": JSON.stringify({ ...authority, authorizedBoundedMigrations: [replacement] }) } })
    .blockedReasons.includes("destructive_migration_requires_separate_founder_cto_authorization"), true);
});

for (const [label, path, flag] of [
  ["Mobile presentation", "mobile/components/Card.tsx", "mobile"],
  ["Web presentation", "web/components/Card.tsx", "web"],
  ["Admin presentation", "admin-dashboard/components/Card.tsx", "admin"],
  ["shared Product contract", "packages/shared/src/contract.ts", "shared"],
  ["User Intelligence vNext contract", "packages/user-intelligence-vnext-core/src/contracts.ts", "user"],
  ["World Knowledge foundation contract", "packages/world-knowledge-core/src/contracts.ts", "world"],
]) test(`${label} selects only its relevant surface gate`, () => {
  const result = plan({ files: { [path]: "export const value = true;\n" } });
  assert.equal(result.flags[flag], true);
  assert.equal(result.flags.decisionSemantics, false);
  assert.equal(result.flags.database, false);
});

test("Wohin is classified as a Product release, not an unguarded Mobile-only screen", () => {
  const result = plan({ files: { "mobile/app/(tabs)/wohin.tsx": "export default true;\n" } });
  assert.equal(result.flags.mobile, true);
  assert.equal(result.flags.productRelease, true);
});

test("native Supabase Auth lifecycle selects authorization and Product release certification", () => {
  const result = plan({ files: { "mobile/lib/supabase.ts": "export const authLifecycle = true;\n" } });
  assert.equal(result.flags.mobile, true);
  assert.equal(result.flags.authorizationBoundary, true);
  assert.equal(result.flags.productRelease, true);
  assert.ok(result.requiredGates.includes("release-certification"));
  assert.ok(result.requiredGates.includes("repository-security"));
});

test("mobile login and startup Auth changes require release certification", () => {
  for (const path of ["mobile/app/auth/login.tsx", "mobile/app/gate.tsx", "mobile/lib/googleSignIn.ts", "mobile/lib/signOut.ts"]) {
    const result = plan({ files: { [path]: "export const authFlow = true;\n" } });
    assert.equal(result.flags.authorizationBoundary, true, `${path} must select the Auth boundary`);
    assert.equal(result.flags.productRelease, true, `${path} must select release certification`);
    assert.ok(result.requiredGates.includes("release-certification"));
  }
  const presentation = plan({ files: { "mobile/components/Card.tsx": "export const card = true;\n" } });
  assert.equal(presentation.flags.productRelease, false, "unrelated mobile UI must stay on the focused gate");
});

test("additive migration is separated from authorization and destructive changes", () => {
  const result = plan({ files: { "supabase/migrations/20260101000000_add_column.sql": "alter table public.example add column note text;\n" } });
  assert.deepEqual(result.classes, ["database-additive"]);
  assert.deepEqual(result.blockedReasons, []);
});

test("Product context RPC migrations require Decision and release certification", () => {
  const result = plan({ files: {
    "supabase/migrations/20260101000000_product_context.sql":
      "create or replace function public.backyrd_decision_vnext_product_context_v2() returns void language sql as $$ select 1 $$;\n",
  } });
  assert.equal(result.flags.database, true);
  assert.equal(result.flags.decisionEvaluation, true);
  assert.equal(result.flags.productRelease, true);
  assert.ok(result.requiredGates.includes("decision"));
  assert.ok(result.requiredGates.includes("release-certification"));
});

test("RLS migration selects the strict authorization boundary", () => {
  const result = plan({ files: { "supabase/migrations/20260101000000_add_rls.sql": "create policy own_rows on public.example to authenticated using ((select auth.uid()) = user_id);\n" } });
  assert.equal(result.flags.authorizationBoundary, true);
  assert.ok(result.classes.includes("authorization-boundary"));
});

test("destructive migration is a separate blocked class", () => {
  const result = plan({ files: { "supabase/migrations/20260101000000_drop_data.sql": "drop table public.example;\n" } });
  assert.ok(result.classes.includes("destructive-production-operation"));
  assert.ok(result.blockedReasons.includes("destructive_migration_requires_separate_founder_cto_authorization"));
});

test("only the exact private Founder Live expired-key purge is non-destructive", () => {
  const migration = readFileSync(new URL("../../supabase/migrations/20260918123000_founder_live_durable_idempotency_v1.sql", import.meta.url), "utf8");
  assert.equal(isDestructiveMigration(migration), false);
  assert.equal(isDestructiveMigration(migration.replace("create function public.backyrd_founder_live_idempotency_purge_expired_v1", "create function public.other_purge")), true);
  assert.equal(isDestructiveMigration(migration.replaceAll("founder_live_private.idempotency_records_v1", "public.idempotency_records_v1")), true);
  assert.equal(isDestructiveMigration(migration.replaceAll("founder_live_private.idempotency_records_v1", "other_private.idempotency_records_v1")), true);
  assert.equal(isDestructiveMigration(migration.replaceAll("perform founder_live_private.assert_service_authority_v1();", "perform true;")), true);
  assert.equal(isDestructiveMigration(`${migration}\ngrant execute on function public.backyrd_founder_live_idempotency_purge_expired_v1(integer) to authenticated;`), true);
  assert.equal(isDestructiveMigration(migration.replaceAll("expires_at <= clock_timestamp()", "expires_at < clock_timestamp()")), true);
  assert.equal(isDestructiveMigration(migration.replaceAll("expires_at <= clock_timestamp()", "expires_at <= statement_timestamp()")), true);
  assert.equal(isDestructiveMigration(migration.replace("p_limit not between 1 and 1000", "p_limit not between 1 and 1001")), true);
  assert.equal(isDestructiveMigration(migration.replace("limit p_limit", "limit 1000")), true);
  assert.equal(isDestructiveMigration(migration.replace("limit p_limit", "limit least(p_limit, 1000)")), true);
  assert.equal(isDestructiveMigration(migration.replace("for update skip locked", "for update")), true);
  assert.equal(isDestructiveMigration(migration.replace("for update skip locked", "skip locked")), true);
  assert.equal(isDestructiveMigration(migration.replace("using expired_keys", "where target.expires_at <= clock_timestamp()")), true);
  assert.equal(isDestructiveMigration(migration.replace("where expires_at <= clock_timestamp()", "where expires_at <= clock_timestamp() or true")), true);
  assert.equal(isDestructiveMigration(migration.replace("delete from founder_live_private.idempotency_records_v1 as target", "execute 'delete from founder_live_private.idempotency_records_v1'")), true);
  assert.equal(isDestructiveMigration(migration.replaceAll("set search_path = ''", "set search_path = public")), true);
  assert.equal(isDestructiveMigration(`${migration}\nupdate founder_live_private.idempotency_records_v1 set expires_at=now();`), true);
  assert.equal(isDestructiveMigration(`${migration}\ndelete from founder_live_private.idempotency_records_v1;`), true);
  assert.equal(isDestructiveMigration(`${migration}\ntruncate founder_live_private.idempotency_records_v1;`), true);
  const reformatted = migration.replace(/\n/g, "\n  ").replace("with expired_keys", "-- bounded expired selection\n  with expired_keys");
  assert.equal(isDestructiveMigration(reformatted), false);
});

test("only the exact authority-hashed Product consent/expiry migration clears the destructive blocker", () => {
  const path = "supabase/migrations/20260918182831_decision_vnext_product_runtime_v1.sql";
  const migration = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const authority = JSON.parse(readFileSync(new URL("../../delivery/product-authority-v1.json", import.meta.url), "utf8"));
  assert.equal(isDestructiveMigration(migration), true);
  assert.equal(isAuthorizedBoundedMigration(path, migration, authority), true);
  assert.equal(isAuthorizedBoundedMigration(path, migration.trim(), authority), false);
  assert.equal(isAuthorizedBoundedMigration(path, `${migration}\n-- drift`, authority), false);
  assert.equal(isAuthorizedBoundedMigration("supabase/migrations/other.sql", migration, authority), false);
  assert.equal(isAuthorizedBoundedMigration(path, migration, { ...authority, authorizedBoundedMigrations: authority.authorizedBoundedMigrations.map((entry) => ({ ...entry, scope: "BROAD_DELETE" })) }), false);
  assert.equal(isAuthorizedBoundedMigration(path, migration, { ...authority, authorizedBoundedMigrations: authority.authorizedBoundedMigrations.map((entry) => ({ ...entry, sha256: "0".repeat(64) })) }), false);
});

test("only the approved, byte-identical private AI cache expiry migration clears its deletion blocker", () => {
  const path = "supabase/migrations/20261003111539_decision_ai_intent_cache_v1.sql";
  const migration = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const authority = JSON.parse(readFileSync(new URL("../../delivery/product-authority-v1.json", import.meta.url), "utf8"));
  assert.equal(isDestructiveMigration(migration), true);
  assert.equal(isAuthorizedBoundedMigration(path, migration, authority), true);
  assert.equal(isAuthorizedBoundedMigration(path, `${migration}\n-- additional SQL`, authority), false);
  assert.equal(isAuthorizedBoundedMigration("supabase/migrations/other.sql", migration, authority), false);
  const altered = { ...authority, authorizedBoundedMigrations: authority.authorizedBoundedMigrations.map((entry) =>
    entry.path === path ? { ...entry, scope: "BROAD_DELETE" } : entry) };
  assert.equal(isAuthorizedBoundedMigration(path, migration, altered), false);
});

test("the AI cache deletion scope cannot authorize another path, hash or broader operation", () => {
  const path = "supabase/migrations/20261003111539_decision_ai_intent_cache_v1.sql";
  const sql = "delete from decision_vnext_private.product_intent_cache_v1 where expires_at < now();\n";
  const entry = { path, sha256: createHash("sha256").update(sql).digest("hex"), scope: "EXPIRED_PRIVATE_AI_INTENT_CACHE_ONLY" };
  const anchor = { authorizedBoundedMigrations: [entry] };
  assert.equal(isAuthorizedBoundedMigration(path, sql, anchor), true);
  assert.equal(isAuthorizedBoundedMigration(path, `${sql}delete from public.spots;`, anchor), false);
  assert.equal(isAuthorizedBoundedMigration("supabase/migrations/other.sql", sql, anchor), false);
  assert.equal(isAuthorizedBoundedMigration(path, sql, { authorizedBoundedMigrations: [{ ...entry, scope: "BROAD_DELETE" }] }), false);
});

test("only the approved, byte-identical private AI query cache expiry migration is authorized", () => {
  const path = "supabase/migrations/20261003160222_decision_ai_query_cache_v1.sql";
  const migration = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const authority = JSON.parse(readFileSync(new URL("../../delivery/product-authority-v1.json", import.meta.url), "utf8"));
  assert.equal(isDestructiveMigration(migration), true);
  assert.equal(isAuthorizedBoundedMigration(path, migration, authority), true);
  assert.equal(isAuthorizedBoundedMigration(path, `${migration}\ndelete from public.spots;`, authority), false);
  assert.equal(isAuthorizedBoundedMigration("supabase/migrations/other.sql", migration, authority), false);
  const altered = { ...authority, authorizedBoundedMigrations: authority.authorizedBoundedMigrations.map((entry) =>
    entry.path === path ? { ...entry, scope: "BROAD_DELETE" } : entry) };
  assert.equal(isAuthorizedBoundedMigration(path, migration, altered), false);
});

test("protected source changes select Decision recertification while evaluator-only changes do not", () => {
  const source = plan({ files: { "mobile/lib/protected-decision.ts": "export const semantic = 2;\n" } });
  assert.equal(source.flags.decisionSemantics, true);
  const evaluator = plan({ files: { "decision-lab/test/new.test.mjs": "// test\n" } });
  assert.equal(evaluator.flags.decisionSemantics, false);
  assert.equal(evaluator.flags.decisionEvaluation, true);
});

test("a new Product authority can replace the legacy anchor without opening Decision source routing", () => {
  const { root, base } = fixture();
  put(root, "delivery/product-authority-v1.json", JSON.stringify({ protectedSemanticSourceSet: { paths: ["packages/decision-vnext-core/src/product.ts"] } }));
  put(root, "packages/decision-vnext-core/src/product.ts", "export const product = true;\n");
  const head = commit(root, "product authority transition");
  const result = classifyChange({ root, context: { baseSha: base, headSha: head }, policy: { ...policy, decisionTrustAnchor: "delivery/product-authority-v1.json" } });
  assert.equal(result.flags.decisionSemantics, true);
  assert.ok(result.requiredGates.includes("decision"));
});

test("secret scanner policy changes are explicit delivery-control changes", () => {
  const result = plan({ files: { ".gitleaks.toml": "[extend]\nuseDefault = true\n" } });
  assert.equal(result.flags.unknown, false);
  assert.equal(result.flags.deliveryControl, true);
  assert.ok(result.requiredGates.includes("delivery-policy"));
  assert.deepEqual(result.blockedReasons, []);
});

test("independent vNext core and sandbox select the Decision gate", () => {
  const core = plan({ files: { "packages/decision-vnext-core/src/index.ts": "export const spine = true;\n" } });
  assert.equal(core.flags.decisionSemantics, true);
  assert.ok(core.requiredGates.includes("decision"));
  const sandbox = plan({ files: { "packages/decision-vnext-core/sandbox/config.json": "{}\n" } });
  assert.equal(sandbox.flags.decisionEvaluation, true);
  assert.ok(sandbox.requiredGates.includes("decision"));
});

test("World, User and shared contract changes select Decision consumer regression", () => {
  for (const path of ["packages/world-knowledge-core/src/contracts.ts", "packages/user-intelligence-vnext-core/src/contracts.ts", "packages/shared/src/contracts.ts"]) {
    const result = plan({ files: { [path]: "export const changed = true;\n" } });
    assert.equal(result.flags.decisionConsumer, true);
    assert.ok(result.requiredGates.includes("decision"));
  }
});

test("historical integration controls select delivery policy without rebuilding every product surface", () => {
  for (const path of ["delivery/integration/week2-dark-wiring-manifest.json", "scripts/ci/week2-dark-wiring-preflight.mjs", "docs/operations/integration/WEEK2_RELEASE_TRAIN.md", "scripts/ci/founder-live-control-plane.mjs", "scripts/ci/founder-activation-control-plane.mjs", "scripts/ci/source-aware-idempotency-migration-scope.mjs", "scripts/world-knowledge/build-week1-production-release-foundation.mjs"]) {
    const result = plan({ files: { [path]: path.endsWith(".json") ? "{}\n" : "control\n" } });
    assert.equal(result.flags.integrationControl, true);
    assert.ok(result.classes.includes("integration-control-plane"));
    const expected = path.startsWith("scripts/world-knowledge/") ? ["delivery-policy", "repository-security", "world"] : ["delivery-policy", "repository-security"];
    assert.deepEqual(result.requiredGates, expected);
  }
});

test("workflow and package routing changes validate delivery policy without triggering unrelated products", () => {
  for (const path of [".github/workflows/risk-gate.yml", "package.json", "scripts/ci/decision-test-plan.mjs"]) {
    const result = plan({ files: { [path]: "changed\n" } });
    assert.equal(result.flags.pipelineControl, true);
    assert.ok(result.requiredGates.includes("delivery-policy"));
    if (path !== "scripts/ci/decision-test-plan.mjs") assert.deepEqual(result.requiredGates, ["delivery-policy", "repository-security", "supply-chain"]);
  }
});

test("canonical browser-gate workflow changes exercise the Admin journeys", () => {
  const actualPolicy = JSON.parse(readFileSync(new URL("../../delivery/change-policy.json", import.meta.url), "utf8"));
  const {root,base} = fixture();
  put(root,".github/workflows/risk-gate.yml","jobs: {admin: {runs-on: ubuntu-24.04}}\n");
  const head = commit(root,"browser runner change");
  const result = classifyChange({root,context:{baseSha:base,headSha:head},policy:{...actualPolicy,decisionTrustAnchor:policy.decisionTrustAnchor}});
  assert.ok(result.requiredGates.includes("admin"));
  assert.ok(result.requiredGates.includes("delivery-policy"));
  assert.ok(result.requiredGates.includes("supply-chain"));
  assert.equal(result.flags.productRelease,false);
});

test("unknown files and deleted tests cannot silently bypass routing", () => {
  const unknown = plan({ files: { "unclassified-surface/value.bin": "opaque\n" } });
  assert.equal(unknown.flags.unknown, true);
  assert.deepEqual(unknown.requiredGates, ["delivery-policy", "repository-security"]);
  assert.deepEqual(unknown.blockedReasons, ["unknown_path_requires_explicit_risk_classification"]);

  const { root, base } = fixture();
  put(root, "packages/decision-vnext-core/test/deleted.test.mjs", "test('required',()=>{});\n");
  const withTest = commit(root, "test exists");
  execFileSync("git", ["rm", "packages/decision-vnext-core/test/deleted.test.mjs"], { cwd: root });
  const head = commit(root, "test deleted");
  const result = classifyChange({ root, context: { baseSha: withTest, headSha: head }, policy });
  assert.equal(result.flags.testDeletion, true);
  assert.ok(result.classes.includes("test-routing-change"));
  assert.notEqual(base, head);
});

test("retired systems are read-only history and can only be deleted", () => {
  const mutation = plan({ files: { "decision-lab/src/revival.mjs": "export const revived = true;\n" } });
  assert.ok(mutation.classes.includes("retired-system-removal"));
  assert.ok(mutation.blockedReasons.includes("retired_system_is_read_only_and_may_only_be_deleted"));
});

test("cross-domain changes receive the union of every affected gate", () => {
  const result = plan({ files: {
    "packages/user-intelligence-vnext-core/src/contracts.ts": "export const user = true;\n",
    "packages/decision-vnext-core/src/product-policy.ts": "export const decision = true;\n",
    "supabase/migrations/20260101000000_union.sql": "create table public.union_fixture(id uuid primary key);\n",
  } });
  assert.deepEqual(result.requiredGates, ["database", "decision", "release-certification", "repository-security", "user"]);
});

test("dependency and workflow changes always select the supply-chain gate", () => {
  for (const path of ["package-lock.json", "mobile/package.json", "packages/shared/package.json", ".github/workflows/risk-gate.yml"]) {
    const result = plan({ files: { [path]: "{}\n" } });
    assert.equal(result.flags.supplyChain, true);
    assert.ok(result.requiredGates.includes("supply-chain"));
  }
});

test("a verified prior green gate is reused only when the incremental delta cannot affect it", () => {
  const fullPlan = { context: { baseSha: "a".repeat(40), headSha: "c".repeat(40) }, requiredGates: ["admin", "database", "decision", "repository-security", "supply-chain"] };
  const deltaPlan = { context: { baseSha: "b".repeat(40), headSha: "c".repeat(40) }, changedFiles: ["admin-dashboard/package.json"], requiredGates: ["admin", "repository-security", "supply-chain"] };
  const result = applyVerifiedGateResume({ fullPlan, deltaPlan, resume: { eligible: true, baseSha: "a".repeat(40), previousHeadSha: "b".repeat(40), headSha: "c".repeat(40), previousTree: "d".repeat(40), successfulGates: ["database", "decision"] } });
  assert.deepEqual(result.requiredGates, ["admin", "repository-security", "supply-chain"]);
  assert.deepEqual(result.gateResume.reusedGates, ["database", "decision"]);
});

test("Product release certification never reuses an ancestor-bound artifact", () => {
  const fullPlan = { context: { baseSha: "a".repeat(40), headSha: "c".repeat(40) }, requiredGates: ["database", "release-certification", "repository-security"] };
  const deltaPlan = { context: { baseSha: "b".repeat(40), headSha: "c".repeat(40) }, changedFiles: ["delivery/database-releases/new.json"], requiredGates: ["database", "repository-security"] };
  const result = applyVerifiedGateResume({ fullPlan, deltaPlan, resume: { eligible: true, baseSha: "a".repeat(40), previousHeadSha: "b".repeat(40), headSha: "c".repeat(40), previousTree: "d".repeat(40), successfulGates: ["database", "release-certification"] } });
  assert.deepEqual(result.requiredGates, ["database", "release-certification", "repository-security"]);
  assert.deepEqual(result.gateResume.reusedGates, []);
});

test("routing-control edits cannot inherit aggregate green evidence for newly selected gates", () => {
  for (const path of ["delivery/change-policy.json","scripts/ci/classify-change.mjs","scripts/ci/resolve-prior-gates.mjs",".github/workflows/risk-gate.yml"]) {
    const fullPlan={context:{baseSha:"a".repeat(40),headSha:"c".repeat(40)},requiredGates:["admin","delivery-policy","repository-security"]};
    const deltaPlan={context:{baseSha:"b".repeat(40),headSha:"c".repeat(40)},changedFiles:[path],requiredGates:["delivery-policy","repository-security"]};
    const result=applyVerifiedGateResume({fullPlan,deltaPlan,resume:{eligible:true,baseSha:"a".repeat(40),previousHeadSha:"b".repeat(40),headSha:"c".repeat(40),successfulGates:["admin","delivery-policy"]}});
    assert.deepEqual(result.requiredGates,fullPlan.requiredGates,path);
    assert.deepEqual(result.gateResume.reusedGates,[],path);
  }
});

test("missing or failed prior evidence never suppresses a full-plan gate", () => {
  const fullPlan = { context: { baseSha: "a".repeat(40), headSha: "c".repeat(40) }, requiredGates: ["database", "decision", "repository-security"] };
  const deltaPlan = { context: { baseSha: "b".repeat(40), headSha: "c".repeat(40) }, changedFiles: ["README.md"], requiredGates: ["repository-security"] };
  const result = applyVerifiedGateResume({ fullPlan, deltaPlan, resume: { eligible: true, baseSha: "a".repeat(40), previousHeadSha: "b".repeat(40), headSha: "c".repeat(40), previousTree: "d".repeat(40), successfulGates: ["decision"] } });
  assert.deepEqual(result.requiredGates, ["database", "repository-security"]);
  assert.deepEqual(result.gateResume.reusedGates, ["decision"]);
});

test("resume evidence is fail-closed when plan identities differ", () => {
  assert.throws(() => applyVerifiedGateResume({
    fullPlan: { context: { baseSha: "a".repeat(40), headSha: "c".repeat(40) }, requiredGates: [] },
    deltaPlan: { context: { baseSha: "b".repeat(40), headSha: "c".repeat(40) }, changedFiles: [], requiredGates: [] },
    resume: { eligible: true, baseSha: "0".repeat(40), previousHeadSha: "b".repeat(40), headSha: "c".repeat(40), successfulGates: [] },
  }), /identity_mismatch/);
});

test("only proven non-executable Markdown takes the documentation-only shortcut", () => {
  const markdown = plan({ files: { "docs/product/note.md": "prose only\n" } });
  assert.equal(markdown.flags.documentationOnly, true);
  assert.deepEqual(markdown.requiredGates, ["repository-security"]);
  assert.ok(markdown.classes.includes("documentation-only"));

  const machineReadable = plan({ files: { "docs/product/contract.json": "{}\n" } });
  assert.equal(machineReadable.flags.documentationOnly, false);
  assert.deepEqual(machineReadable.requiredGates, ["delivery-policy", "repository-security"]);
});

test("Supabase deployment controls select database and delivery verification", () => {
  const result = plan({ files: { "scripts/deployment/release.mjs": "export const release = false;\n" } });
  assert.equal(result.flags.deploymentControl, true);
  assert.ok(!result.requiredGates.includes("database"));
  assert.ok(result.requiredGates.includes("delivery-policy"));
  assert.ok(result.requiredGates.includes("release-certification"));
});

test("shipped Production state requires a new exact-source Product artifact", () => {
  const shipped = plan({ files: { "delivery/production-state.json": "{}\n" } });
  assert.equal(shipped.flags.deploymentControl, true);
  assert.equal(shipped.flags.productRelease, true);
  assert.ok(shipped.requiredGates.includes("release-certification"));
  assert.ok(shipped.requiredGates.includes("delivery-policy"));
  const unrelated = plan({ files: { "delivery/notes.json": "{}\n" } });
  assert.equal(unrelated.flags.productRelease, false);
  assert.ok(!unrelated.requiredGates.includes("release-certification"));
});

test("shared authoring UI selects web and admin fast lanes without Decision recertification", () => {
  const result = plan({ files: { "packages/world-knowledge-authoring-ui/src/index.tsx": "export const authoring = true;\n" } });
  assert.equal(result.flags.web, true);
  assert.equal(result.flags.admin, true);
  assert.equal(result.flags.decisionSemantics, false);
});

test("WorldKnowledgePort changes still select relevant Decision checks", () => {
  const result = plan({ files: { "packages/world-knowledge-core/src/port.ts": "export const port = true;\n" } });
  assert.equal(result.flags.world, true);
  assert.equal(result.flags.decisionSemantics, true);
  assert.ok(result.requiredGates.includes("decision"));
});

test("privileged Edge Function source selects the server deployment contract", () => {
  const result = plan({ files: { "supabase/functions/example/index.ts": "Deno.serve(() => new Response('ok'));\n" } });
  assert.equal(result.flags.privilegedServer, true);
  assert.ok(result.classes.includes("privileged-server"));
  assert.ok(result.requiredGates.includes("delivery-policy"));
  assert.ok(result.requiredGates.includes("release-certification"));
});

test("published migration mutation is identified independently", () => {
  const { root, base } = fixture();
  put(root, "supabase/migrations/20260101000000_existing.sql", "select 1;\n");
  const withMigration = commit(root, "published migration");
  put(root, "supabase/migrations/20260101000000_existing.sql", "select 2;\n");
  const head = commit(root, "mutated migration");
  const result = classifyChange({ root, context: { baseSha: withMigration, headSha: head }, policy });
  assert.equal(result.flags.migrationMutation, true);
  assert.ok(result.blockedReasons.includes("published_migration_mutation"));
  assert.notEqual(base, head);
});

test("additive ALTER TABLE and later DROP TRIGGER are not joined into a destructive operation", () => {
  const result = plan({ files: { "supabase/migrations/20260102120000_additive_rls.sql": "alter table private.example enable row level security;\ndrop trigger if exists old_trigger on private.example;\n" } });
  assert.equal(result.flags.destructive, false);
  assert.ok(!result.blockedReasons.includes("destructive_migration_requires_separate_founder_cto_authorization"));
});

test("an atomic named CHECK replacement is an authorization change, not a destructive data operation", () => {
  const result = plan({ files: { "supabase/migrations/20260102120000_expand_check.sql": "alter table private.example drop constraint example_kind_check;\nalter table private.example add constraint example_kind_check check (kind in ('A','B'));\n" } });
  assert.equal(result.flags.destructive, false);
  assert.equal(result.flags.database, true);
  assert.ok(!result.blockedReasons.includes("destructive_migration_requires_separate_founder_cto_authorization"));
});

test("an unpaired or differently named constraint drop remains fail-closed", () => {
  for (const sql of [
    "alter table private.example drop constraint example_kind_check;\n",
    "alter table private.example drop constraint example_kind_check;\nalter table private.example add constraint other_check check (kind in ('A','B'));\n",
  ]) {
    const result = plan({ files: { "supabase/migrations/20260102120000_drop_check.sql": sql } });
    assert.equal(result.flags.destructive, true);
    assert.ok(result.blockedReasons.includes("destructive_migration_requires_separate_founder_cto_authorization"));
  }
});

test("an atomic same-name GiST exclusion replacement is a schema change, with database acceptance still required", () => {
  const result = plan({ files: { "supabase/migrations/20260102120000_expand_overlap.sql": "alter table public.booking_reservations drop constraint booking_overlap;\nalter table public.booking_reservations add constraint booking_overlap exclude using gist (table_id with =, period with &&) where (status in ('pending','confirmed','arrived','seated'));\n" } });
  assert.equal(result.flags.destructive, false);
  assert.equal(result.flags.database, true);
  assert.ok(result.requiredGates.includes("database"));
});

test("GiST replacement recognition never permits unpaired drops, different relations or data removal", () => {
  const drop = "alter table public.booking_reservations drop constraint booking_overlap;\n";
  for (const sql of [
    drop,
    drop + "alter table public.booking_reservations add constraint different_overlap exclude using gist (table_id with =, period with &&);\n",
    drop + "alter table private.other add constraint booking_overlap exclude using gist (table_id with =, period with &&);\n",
    drop + "alter table public.booking_reservations add constraint booking_overlap exclude using gist (table_id with =, period with &&);\ndelete from public.booking_reservations;\n",
    drop + "alter table public.booking_reservations add constraint booking_overlap exclude using gist (table_id with =, period with &&);\nalter table public.booking_reservations drop column guest_name;\n",
  ]) assert.equal(isDestructiveMigration(sql), true);
});

for (const path of ["supabase/migrations/20261012152228_world_knowledge_open_discovery_v2_3.sql", "supabase/migrations/20261014072400_world_knowledge_scoped_experience_cards_v2_4.sql"]) {
  test(`actor counter approval is bound to exact bytes and path: ${path}`, () => {
    const migration = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
    const authority = JSON.parse(readFileSync(new URL("../../delivery/product-authority-v1.json", import.meta.url), "utf8"));
    const entry = authority.authorizedBoundedMigrations.find((item) => item.path === path);
    assert.equal(isDestructiveMigration(migration), true);
    assert.equal(isAuthorizedBoundedMigration(path, migration, authority), true);
    const result = plan({ files: { [path]: migration, "decision-lab/config/anchor.json": JSON.stringify({ ...authority, protectedSemanticSourceSet: { paths: ["mobile/lib/protected-decision.ts"] } }) } });
    assert.equal(result.blockedReasons.includes("destructive_migration_requires_separate_founder_cto_authorization"), false);
    const rejected = plan({ files: { [path]: `${migration}\n-- changed`, "decision-lab/config/anchor.json": JSON.stringify({ ...authority, protectedSemanticSourceSet: { paths: ["mobile/lib/protected-decision.ts"] } }) } });
    assert.equal(rejected.blockedReasons.includes("destructive_migration_requires_separate_founder_cto_authorization"), true);
    assert.equal(isAuthorizedBoundedMigration(path, `${migration}\ndelete from public.spots;`, authority), false);
    assert.equal(isAuthorizedBoundedMigration(path, migration, { authorizedBoundedMigrations: [] }), false);
    for (const change of [{ path: "supabase/migrations/future.sql" }, { sha256: "0".repeat(64) }, { scope: "BROAD_DELETE" }]) {
      const altered = { ...entry, ...change };
      assert.equal(isAuthorizedBoundedMigration(altered.path, migration, { authorizedBoundedMigrations: [altered] }), false);
    }
    const modified = `${migration}\n-- changed bytes`;
    const replacedHash = createHash("sha256").update(modified).digest("hex");
    assert.equal(isAuthorizedBoundedMigration(path, modified, { authorizedBoundedMigrations: [{ ...entry, sha256: replacedHash }] }), false);
  });
}

test("Spot event series approval is exact, candidate-bound, and does not authorize other deletion", () => {
  const path = "supabase/migrations/20261018015918_spot_event_authoring_v1.sql";
  const sql = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
  const authority = JSON.parse(readFileSync(new URL("../../delivery/product-authority-v1.json", import.meta.url), "utf8"));
  const entry = authority.authorizedBoundedMigrations.find(item => item.path === path);
  assert.equal(isDestructiveMigration(sql), true);
  assert.equal(isAuthorizedBoundedMigration(path, sql, authority), true);
  const files = { [path]: sql, "decision-lab/config/anchor.json": JSON.stringify({ ...authority, protectedSemanticSourceSet: { paths: ["mobile/lib/protected-decision.ts"] } }) };
  assert.equal(plan({files}).blockedReasons.includes("destructive_migration_requires_separate_founder_cto_authorization"), false);
  for (const change of [{path:"supabase/migrations/future.sql"},{sha256:"0".repeat(64)},{scope:"BROAD_DELETE"}]) {
    const changed = {...entry,...change};
    assert.equal(isAuthorizedBoundedMigration(changed.path, sql, {authorizedBoundedMigrations:[changed]}), false);
  }
  const modified = sql + "\ndelete from public.spots;";
  assert.equal(isAuthorizedBoundedMigration(path, modified, {authorizedBoundedMigrations:[{...entry,sha256:createHash("sha256").update(modified).digest("hex")}]}), false);
  assert.equal(isAuthorizedBoundedMigration(path, sql, {authorizedBoundedMigrations:[]}), false);
});


test("Expo archive exclusions receive Mobile and release-control certification", () => {
  const actualPolicy = JSON.parse(readFileSync(new URL("../../delivery/change-policy.json", import.meta.url), "utf8"));
  const { root, base } = fixture();
  put(root, ".easignore", ".git\njwt/\n");
  const head = commit(root, "archive exclusion policy");
  const result = classifyChange({ root, context: {baseSha:base,headSha:head}, policy: {...actualPolicy,decisionTrustAnchor:policy.decisionTrustAnchor} });
  assert.deepEqual(result.blockedReasons, []);
  assert.equal(result.flags.mobile, true);
  assert.equal(result.flags.productRelease, true);
  assert.equal(result.flags.deliveryControl, true);
  for (const gate of ["mobile", "release-certification", "repository-security", "delivery-policy"]) assert.ok(result.requiredGates.includes(gate));
});


test('Owner email handler and its template retain privileged release certification; Owner display alone stays Web-scoped',()=>{
 for(const path of ['supabase/functions/send-spot-claim-approved-email/index.ts','supabase/functions/send-spot-claim-approved-email/email.ts']){
  const result=plan({files:{[path]:'export const message = "Owner";\n'}});
  assert.equal(result.flags.privilegedServer,true);assert.ok(result.requiredGates.includes('release-certification'));assert.ok(result.requiredGates.includes('repository-security'));
 }
 const presentation=plan({files:{'web/app/owner/page.tsx':'export default function Page(){return null;}\n'}});
 assert.ok(presentation.requiredGates.includes('web'));assert.ok(!presentation.requiredGates.includes('release-certification'));
});

test('human Admin content-removal RPC permits only its exact DDL, never arbitrary delete SQL',()=>{
 const path='supabase/migrations/20261204130840_admin_community_content_removal_v1.sql';
 const text=readFileSync(new URL('../../'+path,import.meta.url),'utf8');
 const entry={path,sha256:createHash('sha256').update(text).digest('hex'),scope:'ADMIN_COMMUNITY_CONTENT_REMOVAL_RPC_ONLY'};
 assert.equal(isAuthorizedBoundedMigration(path,text,{authorizedBoundedMigrations:[entry]}),true);
 assert.equal(isAuthorizedBoundedMigration(path,text+'\ndelete from public.reviews;',{authorizedBoundedMigrations:[entry]}),false);
 assert.equal(isAuthorizedBoundedMigration('supabase/migrations/20261204130841_other.sql',text,{authorizedBoundedMigrations:[entry]}),false);
 assert.equal(isAuthorizedBoundedMigration(path,text,{authorizedBoundedMigrations:[{...entry,scope:'ANY_DELETE'}]}),false);
});

test('media cleanup authority cannot authorize changed bytes or unrelated deletions',async()=>{
 const {isAuthorizedBoundedMigration}=await import('./classify-change.mjs');
 const {MODERATION_MEDIA_MIGRATIONS}=await import('../deployment/nuknuk-beta-feedback-release.mjs');
 const m=MODERATION_MEDIA_MIGRATIONS[0];
 const source=readFileSync(new URL('../../'+m.path,import.meta.url),'utf8');
 const authority={authorizedBoundedMigrations:[{...m,scope:'DELETED_SOURCE_PRIVATE_MEDIA_BINDINGS_AND_EXPIRED_RATE_COUNTERS_ONLY'}]};
 assert.equal(isAuthorizedBoundedMigration(m.path,source,authority),true);
 assert.equal(isAuthorizedBoundedMigration(m.path,source+'\ndelete from public.reviews;',authority),false);
 assert.equal(isAuthorizedBoundedMigration('supabase/migrations/20990101000000_unrelated.sql',source,authority),false);
 assert.equal(isAuthorizedBoundedMigration(m.path,source,{}),false);
});


test('protected-media cutover binds only reviewed transport and existing photo-deletion bytes',async()=>{
 const {MODERATION_MEDIA_CUTOVER_MIGRATIONS}=await import('../deployment/nuknuk-beta-feedback-release.mjs');
 const m=MODERATION_MEDIA_CUTOVER_MIGRATIONS[0],source=readFileSync(new URL('../../'+m.path,import.meta.url),'utf8');
 const entry={...m,scope:'PROTECTED_MEDIA_TRANSPORT_AND_EXISTING_TWO_PHASE_PHOTO_DELETE_ONLY'};
 assert.equal(isAuthorizedBoundedMigration(m.path,source,{authorizedBoundedMigrations:[entry]}),true);
 for(const [path,text,authority]of [[m.path,source+'\ndelete from public.reviews;',{authorizedBoundedMigrations:[entry]}],['supabase/migrations/20990101000000_other.sql',source,{authorizedBoundedMigrations:[entry]}],[m.path,source,{}],[m.path,source,{authorizedBoundedMigrations:[{...entry,scope:'ANY_DELETE'}]}]])assert.equal(isAuthorizedBoundedMigration(path,text,authority),false);
});


test('cutover classification imports only the exact bounded candidate authority before Main',async()=>{
 const {MODERATION_MEDIA_CUTOVER_MIGRATIONS}=await import('../deployment/nuknuk-beta-feedback-release.mjs');
 const m=MODERATION_MEDIA_CUTOVER_MIGRATIONS[0],source=readFileSync(new URL('../../'+m.path,import.meta.url),'utf8');
 const anchor={protectedSemanticSourceSet:{paths:['mobile/lib/protected-decision.ts']},authorizedBoundedMigrations:[{...m,scope:'PROTECTED_MEDIA_TRANSPORT_AND_EXISTING_TWO_PHASE_PHOTO_DELETE_ONLY'}]};
 const accepted=plan({files:{[m.path]:source,'decision-lab/config/anchor.json':JSON.stringify(anchor)}});
 assert.equal(accepted.flags.destructive,false);assert.ok(accepted.requiredGates.includes('database'));
 const rejected=plan({files:{[m.path]:source+'\ndelete from public.reviews;','decision-lab/config/anchor.json':JSON.stringify(anchor)}});
 assert.equal(rejected.flags.destructive,true);
});

test('a production-state edit without the strict matching receipt transition still certifies Product', () => {
  const result = plan({ files: { 'delivery/production-state.json': '{"claim":"evidence only"}' } });
  assert.equal(result.flags.receiptOnly, false);
  assert.ok(result.requiredGates.includes('release-certification'));
});

function certificationResumeFixture(files = ['docs/operations/report.md']) {
  const baseSha = 'a'.repeat(40), previousHeadSha = 'b'.repeat(40), headSha = 'c'.repeat(40);
  return {
    fullPlan: { context: { eventName: 'pull_request', baseSha, headSha }, requiredGates: ['delivery-policy', 'release-certification', 'repository-security'] },
    deltaPlan: { context: { baseSha: previousHeadSha, headSha }, flags: {}, changedFiles: files, requiredGates: ['delivery-policy', 'repository-security'] },
    resume: { eligible: true, baseSha, headSha, previousHeadSha, successfulGates: ['delivery-policy', 'release-certification'], actualSuccessfulGates: ['release-certification'] },
  };
}
test('unchanged PR runtime tests survive publication-only fixes without fabricating a new artifact', () => {
  const result = applyVerifiedGateResume(certificationResumeFixture(['scripts/ci/publish-certified-ios.mjs', 'scripts/ci/publish-certified-ios.test.mjs']));
  assert.deepEqual(result.requiredGates, ['delivery-policy', 'repository-security']);
  assert.deepEqual(result.gateResume.candidateCertificationTestReuse, { kind: 'PR_TEST_RESULTS_ONLY', productionArtifactAuthorized: false, freshMainCertificationRequired: true });
});
test('manual publishing control fixes retain their own checks while reusing unchanged PR runtime tests', () => {
  const args = certificationResumeFixture(['.github/workflows/manual-product-artifact-certification.yml']);
  args.deltaPlan.requiredGates.push('release-certification', 'supply-chain');
  args.fullPlan.requiredGates.push('supply-chain');
  const result = applyVerifiedGateResume(args);
  assert.ok(!result.requiredGates.includes('release-certification'));
  assert.ok(result.requiredGates.includes('delivery-policy'));
  assert.ok(result.requiredGates.includes('supply-chain'));
});
for (const file of ['mobile/app/(tabs)/wohin.tsx', 'package-lock.json', 'delivery/product-authority-v1.json', 'docs/architecture/PRODUCT_V1_ACTIVE_SURFACE.md', '.github/workflows/risk-gate.yml', 'scripts/ci/product-release-manifest.mjs']) {
  test('changed protected runtime or certification input still runs Product: ' + file, () => {
    assert.ok(applyVerifiedGateResume(certificationResumeFixture(['docs/operations/report.md', file])).requiredGates.includes('release-certification'));
  });
}
test('an aggregate green result without an actual Product job cannot supply certification evidence', () => {
  const args = certificationResumeFixture(); args.resume.actualSuccessfulGates = [];
  assert.ok(applyVerifiedGateResume(args).requiredGates.includes('release-certification'));
});
test('Main always certifies its own exact artifact and cannot reuse a PR test receipt', () => {
  const args = certificationResumeFixture(); args.fullPlan.context.eventName = 'push';
  assert.ok(applyVerifiedGateResume(args).requiredGates.includes('release-certification'));
});
test('test deletion never takes the publication-only runtime reuse path', () => {
  const args = certificationResumeFixture(); args.deltaPlan.flags.testDeletion = true;
  assert.ok(applyVerifiedGateResume(args).requiredGates.includes('release-certification'));
});

test('scope-only common SQL authority selects real database execution and a fresh Product artifact',()=>{
 const result=plan({files:{'decision-lab/config/anchor.json':JSON.stringify({schemaVersion:'fixture',authorizedBoundedMigrations:[],boundedDeliveryScope:{contractVersion:'backyrd.bounded-sql-delivery-scope@1',id:'new-scope'}})}});
 assert.equal(result.flags.database,true);assert.equal(result.flags.productRelease,true);
 assert.ok(result.requiredGates.includes('database'));assert.ok(result.requiredGates.includes('release-certification'));
});
