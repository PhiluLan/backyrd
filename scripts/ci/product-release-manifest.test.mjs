import { isExactProductAdditiveSet } from "./product-additive-migration-scope.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  buildProductReleaseManifest,
  buildProductReleaseTestEvidence,
  resolveProductReleaseIdentity,
  verifyProductReleaseIdentity,
  verifyProductReleaseManifest,
} from "./product-release-manifest.mjs";

const git = (root, args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const put = (root, path, value) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), value); };
const hash = (value) => createHash("sha256").update(value).digest("hex");
const pendingMigrations = Array.from({ length: 13 }, (_, index) => ({ path: `supabase/migrations/202609190000${String(index).padStart(2, "0")}_fixture.sql`, sha256: hash(`migration-${index}`) }));
const commit = (root, message) => { git(root, ["add", "."]); git(root, ["commit", "--quiet", "-m", message]); return git(root, ["rev-parse", "HEAD"]); };
const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "backyrd-release-manifest-"));
  git(root, ["init", "--quiet", "-b", "main"]); git(root, ["config", "user.email", "fixture@example.invalid"]); git(root, ["config", "user.name", "Fixture"]);
  put(root, "supabase/config.toml", "project_id=\"fixture\"\n[functions.decision-v13]\nenabled = true\nverify_jwt = true\nentrypoint=\"./functions/decision-v13/index.deploy.ts\"\n[functions.decision-engine-worker]\nenabled = true\nverify_jwt = true\nentrypoint=\"./functions/decision-engine-worker/index.ts\"\n");
  put(root, "supabase/functions/decision-v13/index.deploy.ts", "import './vnext-only.ts';\n");
  put(root, "supabase/functions/decision-v13/vnext-only.ts", "export default true;\n");
  put(root, "supabase/functions/decision-engine-worker/index.ts", "export default true;\n");
  put(root, "supabase/migrations/20260101000000_base.sql", "select 1;\n");
  pendingMigrations.forEach((entry, index) => put(root, entry.path, `migration-${index}`));
  put(root, "packages/world-knowledge-core/package.json", "{}\n"); put(root, "packages/world-knowledge-core/src/port.ts", "export const world = true;\n");
  put(root, "packages/user-intelligence-vnext-core/package.json", "{}\n"); put(root, "packages/user-intelligence-vnext-core/src/product-decision-learning.ts", "export const user = true;\n");
  put(root, "packages/decision-vnext-core/package.json", "{}\n"); put(root, "packages/decision-vnext-core/src/product-decision.ts", "export const decision = true;\n");
  put(root, "mobile/packages/product-decision-contract/index.mjs", "export const contract = true;\n");
  put(root, "mobile/lib/decision/productDecision.ts", "export const client = true;\n");
  put(root, "mobile/app/(tabs)/decision.tsx", "export default true;\n");
  put(root, "mobile/app/(tabs)/wohin.tsx", "export default true;\n");
  put(root, "mobile/lib/decision/wohinModel.ts", "export const wohin = true;\n");
  put(root, "web/lib/decision-web-api.ts", "export const web = true;\n");
  put(root, "docs/architecture/PRODUCT_V1_ACTIVE_SURFACE.md", "# Product v1\n");
  put(root, "delivery/product-authority-v1.json", `${JSON.stringify({ status: "ACTIVE", productRoute: "DECISION_VNEXT_SINGLE_ROUTE", legacyDecisionAuthority: false, runtimeScope: { activeTransport: "decision-v13", quarantinedTransports: [] }, founderRecoveryRiskAcceptance: { contractVersion: "backyrd.product-v1-founder-recovery-risk-acceptance@1.0", decision: "ACCEPT_UNTESTED_DATABASE_RECOVERY_RISK", canonicalStartingMainSha: "a58d829a6c5f231e48f3582bcd69adf9245c0589", projectRef: "hjgcrrzfjchzqoegcywn", pendingMigrationCount: 13, pendingMigrationSetSha256: hash(JSON.stringify(pendingMigrations)), restoreDrillStatus: "NOT_PERFORMED_BY_FOUNDER_DECISION", guaranteedDatabaseRollback: false, productionDataCopyAuthorized: false } })}\n`);
  put(root, "mobile-export/_expo/static/js/ios/entry-abc123.hbc", "synthetic-ios-bundle\n");
  put(root, "mobile-export/metadata.json", `${JSON.stringify({ version: 0, bundler: "metro", fileMetadata: { ios: { bundle: "_expo/static/js/ios/entry-abc123.hbc", assets: [] } } })}\n`);
  const base = commit(root, "base");
  put(root, "packages/decision-vnext-core/src/product-decision.ts", "export const decision = 'candidate';\n");
  const head = commit(root, "candidate");
  return { root, base, head };
};
const plan = (baseSha, headSha) => ({
  version: "backyrd-supabase-production-deployment-plan-v1", baseSha, canonicalMainSha: headSha,
  projectRef: "hjgcrrzfjchzqoegcywn", functions: [], deployFunctions: [], migrations: [], pendingMigrations, authConfig: null,
  runtimeDeploymentRequired: false, planHash: "a".repeat(64),
});

function buildFixture() {
  const { root, base, head } = fixture();
  const output = join(root, "release"); mkdirSync(output);
  const identity = resolveProductReleaseIdentity({ root, mode: "PR_CANDIDATE", sourceSha: head, baseSha: base, checkoutSha: head, canonicalMainSha: base });
  const testEvidence = buildProductReleaseTestEvidence({ root, sourceSha: head });
  const manifest = buildProductReleaseManifest({ root, sourceSha: head, outputDir: output, mobileBundle: join(root, "mobile-export"), identity, testEvidence, productionPlan: plan(base, head) });
  return { root, base, head, output, manifest };
}

test("a release manifest binds source, tree, domain artifacts, evidence and every deployable byte", () => {
  const { root, head, output, manifest } = buildFixture();
  assert.equal(verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head, expectedMode: "PR_CANDIDATE", checkoutRoot: root }).manifestHash, manifest.manifestHash);
  assert.deepEqual(manifest.components.productRuntime.map(({ path }) => path), ["supabase/functions/decision-engine-worker/index.ts", "supabase/functions/decision-v13/index.deploy.ts", "supabase/functions/decision-v13/vnext-only.ts"]);
  for (const name of ["worldArtifact", "userArtifact", "decisionArtifact", "productPolicy"]) assert.match(manifest.componentIdentities[name].artifactHash, /^[0-9a-f]{64}$/);
  assert.equal(manifest.testEvidence.results["product-release-e2e"], "PASS");
  assert.equal(manifest.productionPlan.executionAuthorized, false);
  put(output, "bundle/supabase/functions/decision-v13/unsealed.js", "export const unsealed = true;\n");
  assert.throws(() => verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head }), /release_unsealed_artifact_file/);
  unlinkSync(join(output, "bundle/supabase/functions/decision-v13/unsealed.js"));
  put(output, "bundle/supabase/config.toml", "tampered\n");
  assert.throws(() => verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head }), /release_artifact_file_mismatch/);
});

test("fully shipped Founder migration risk stays historically bound while pending SQL stays empty", () => {
  const { root, base } = fixture();
  put(root, "supabase/production/preapplied-product-migrations-v1.json", `${JSON.stringify({
    version: "backyrd-preapplied-product-migrations-v1", projectRef: "hjgcrrzfjchzqoegcywn", migrations: pendingMigrations,
  })}\n`);
  const head = commit(root, "record shipped migration ledger");
  const identity = resolveProductReleaseIdentity({ root, mode: "PR_CANDIDATE", sourceSha: head, baseSha: base, checkoutSha: head, canonicalMainSha: base });
  const testEvidence = buildProductReleaseTestEvidence({ root, sourceSha: head });
  const output = join(root, "release");
  const shippedPlan = { ...plan(base, head), pendingMigrations: [] };
  const manifest = buildProductReleaseManifest({ root, sourceSha: head, outputDir: output, mobileBundle: join(root, "mobile-export"), identity, testEvidence, productionPlan: shippedPlan });
  assert.deepEqual(manifest.productionPlan.pendingMigrations, []);
  assert.deepEqual(manifest.productionPlan.recoveryRiskMigrationSet, pendingMigrations);
  assert.equal(verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head, checkoutRoot: root }).manifestHash, manifest.manifestHash);
  const newMigration = { path: "supabase/migrations/20260920000000_unapproved.sql", sha256: hash("unapproved") };
  assert.throws(() => buildProductReleaseManifest({ root, sourceSha: head, outputDir: output, mobileBundle: join(root, "mobile-export"), identity, testEvidence, productionPlan: { ...shippedPlan, pendingMigrations: [newMigration] } }), /release_recovery_risk_acceptance_invalid/);
});

for (const migrationPath of [
  "supabase/migrations/20260922183824_create_growth_intelligence_cockpit_v2.sql",
  "supabase/migrations/20260926142253_world_research_reviewed_import_v2.sql",
  "supabase/migrations/20260927134435_world_product_admin_research_queue_v1.sql",
  "supabase/migrations/20260927153722_spot_detail_explanation_projection_v1.sql",
  "supabase/migrations/20260927190000_spot_public_contact_presentation.sql",
  "supabase/migrations/20261001202402_decision_continuous_authority_v1.sql",
  "supabase/migrations/20261002202705_owner_pro_stripe_billing_v1.sql",
  "supabase/migrations/20261003130322_align_decision_product_world_taxonomy.sql",
  "supabase/migrations/20261012063312_world_knowledge_comparable_prices_and_cake_v2_2.sql",
  "supabase/migrations/20261012152228_world_knowledge_open_discovery_v2_3.sql",
  "supabase/migrations/20261014072400_world_knowledge_scoped_experience_cards_v2_4.sql",
  "supabase/migrations/20261015110000_universal_spot_catalog_v2_5.sql",
  "supabase/migrations/20261015122708_world_verification_clock_skew_guard.sql",
  "supabase/migrations/20261019203759_booking_restaurant_console_v1.sql",
  "supabase/migrations/20261024113000_world_research_current_profile_import_v3.sql",
]) test(`separately bound additive migration seals without inheriting Founder authority: ${migrationPath}`, () => {
  const { root, base } = fixture();
  put(root, "supabase/production/preapplied-product-migrations-v1.json", `${JSON.stringify({
    version: "backyrd-preapplied-product-migrations-v1", projectRef: "hjgcrrzfjchzqoegcywn", migrations: pendingMigrations,
  })}\n`);
  const path = migrationPath;
  const source = readFileSync(new URL(`../../${migrationPath}`, import.meta.url), "utf8");
  put(root, path, source);
  const newMigration = { path, sha256: hash(source) };
  const authority = JSON.parse(readFileSync(join(root, "delivery/product-authority-v1.json"), "utf8"));
  authority.additiveProductMigrationScope = {
    contractVersion: "backyrd.product-v1-additive-migration-scope@1.0",
    projectRef: "hjgcrrzfjchzqoegcywn", migrations: [newMigration],
    executionAuthorized: false, restoreDrillStatus: "NOT_PERFORMED_BY_FOUNDER_DECISION",
    guaranteedDatabaseRollback: false,
  };
  put(root, "delivery/product-authority-v1.json", `${JSON.stringify(authority)}\n`);
  const head = commit(root, "bind exact additive Product scope");
  const identity = resolveProductReleaseIdentity({ root, mode: "PR_CANDIDATE", sourceSha: head, baseSha: base, checkoutSha: head, canonicalMainSha: base });
  const testEvidence = buildProductReleaseTestEvidence({ root, sourceSha: head });
  const output = join(root, "release");
  const manifest = buildProductReleaseManifest({ root, sourceSha: head, outputDir: output,
    mobileBundle: join(root, "mobile-export"), identity, testEvidence,
    productionPlan: { ...plan(base, head), pendingMigrations: [newMigration] } });
  assert.deepEqual(manifest.productionPlan.recoveryRiskMigrationSet, pendingMigrations);
  assert.deepEqual(manifest.productionPlan.pendingMigrations, [newMigration]);
  assert.equal(verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head, checkoutRoot: root }).manifestHash, manifest.manifestHash);
});

test("the World Product bridge extends only the exact additive prefix and fails closed on drift", () => {
  const { root, base } = fixture();
  put(root, "supabase/production/preapplied-product-migrations-v1.json", `${JSON.stringify({
    version: "backyrd-preapplied-product-migrations-v1", projectRef: "hjgcrrzfjchzqoegcywn", migrations: pendingMigrations,
  })}\n`);
  const paths = ["20260919205256_decision_vnext_verified_world_catalog_priority.sql", "20260920190048_bridge_product_world_knowledge_v1.sql"];
  const additive = paths.map((name) => {
    const path = `supabase/migrations/${name}`;
    const source = readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
    put(root, path, source);
    return { path, sha256: hash(source) };
  });
  const authority = JSON.parse(readFileSync(join(root, "delivery/product-authority-v1.json"), "utf8"));
  authority.additiveProductMigrationScope = { contractVersion: "backyrd.product-v1-additive-migration-scope@1.0",
    projectRef: "hjgcrrzfjchzqoegcywn", migrations: additive, executionAuthorized: false,
    restoreDrillStatus: "NOT_PERFORMED_BY_FOUNDER_DECISION", guaranteedDatabaseRollback: false };
  put(root, "delivery/product-authority-v1.json", `${JSON.stringify(authority)}\n`);
  const head = commit(root, "bind exact two-file additive Product scope");
  const identity = resolveProductReleaseIdentity({ root, mode: "PR_CANDIDATE", sourceSha: head, baseSha: base, checkoutSha: head, canonicalMainSha: base });
  const testEvidence = buildProductReleaseTestEvidence({ root, sourceSha: head });
  const output = join(root, "release");
  const productionPlan = { ...plan(base, head), pendingMigrations: additive };
  const manifest = buildProductReleaseManifest({ root, sourceSha: head, outputDir: output,
    mobileBundle: join(root, "mobile-export"), identity, testEvidence, productionPlan });
  assert.deepEqual(manifest.productionPlan.pendingMigrations, additive);
  assert.equal(verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head, checkoutRoot: root }).manifestHash, manifest.manifestHash);
  for (const pendingMigrations of [[...additive, { path: "supabase/migrations/20260920190100_foreign.sql", sha256: hash("foreign") }],
    [additive[0], { ...additive[1], sha256: hash("changed") }], [...additive].reverse()]) {
    assert.throws(() => buildProductReleaseManifest({ root, sourceSha: head, outputDir: output,
      mobileBundle: join(root, "mobile-export"), identity, testEvidence,
      productionPlan: { ...productionPlan, pendingMigrations } }), /release_recovery_risk_acceptance_invalid/);
  }
});

test("a Web export cannot be sealed as the iPhone OTA artifact", () => {
  const { root, base, head } = fixture();
  put(root, "mobile-export/index.html", "web-only\n");
  const identity = resolveProductReleaseIdentity({ root, mode: "PR_CANDIDATE", sourceSha: head, baseSha: base, checkoutSha: head, canonicalMainSha: base });
  const testEvidence = buildProductReleaseTestEvidence({ root, sourceSha: head });
  assert.throws(() => buildProductReleaseManifest({ root, sourceSha: head, outputDir: join(root, "release"), mobileBundle: join(root, "mobile-export"), identity, testEvidence, productionPlan: plan(base, head) }), /release_ios_ota_artifact_required/);
});

test("the Supabase deploy package seals generated JS and rejects missing build output", () => {
  const { root, base } = fixture();
  put(root, "supabase/functions/decision-v13/deno.json", JSON.stringify({ imports: {} }));
  const head = commit(root, "add deploy configuration");
  const identity = resolveProductReleaseIdentity({ root, mode: "PR_CANDIDATE", sourceSha: head, baseSha: base, checkoutSha: head, canonicalMainSha: base });
  const testEvidence = buildProductReleaseTestEvidence({ root, sourceSha: head });
  const output = join(root, "release");
  assert.throws(() => buildProductReleaseManifest({ root, sourceSha: head, outputDir: output, mobileBundle: join(root, "mobile-export"), identity, testEvidence, productionPlan: plan(base, head) }), /ENOENT|release_edge_build_missing/);
  for (const path of [
    "packages/decision-vnext-core/dist/product-decision-production-adapter.js",
    "packages/decision-vnext-core/dist/product-decision.js",
    "packages/user-intelligence-vnext-core/dist/index.js",
    "packages/world-knowledge-core/dist/index.js",
  ]) put(root, path, "export const sealed = true;\n");
  const manifest = buildProductReleaseManifest({ root, sourceSha: head, outputDir: output, mobileBundle: join(root, "mobile-export"), identity, testEvidence, productionPlan: plan(base, head) });
  assert.equal(verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head, checkoutRoot: root }).manifestHash, manifest.manifestHash);
  put(output, "bundle/packages/decision-vnext-core/dist/product-decision.js", "export const sealed = false;\n");
  assert.throws(() => verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head }), /release_artifact_file_mismatch/);
});

test("tree, artifact, evidence and mode manipulation fail closed", () => {
  const { head, output, manifest } = buildFixture();
  const original = readFileSync(join(output, "release-manifest.json"), "utf8");
  const attacks = [
    (value) => { value.identity.sourceTreeSha = "0".repeat(40); },
    (value) => { value.componentIdentities.decisionArtifact.artifactHash = "0".repeat(64); },
    (value) => { value.testEvidence.results["product-release-e2e"] = "SKIP"; },
    (value) => { value.identity.mode = "UNKNOWN"; },
  ];
  for (const attack of attacks) {
    const value = JSON.parse(original); attack(value); writeFileSync(join(output, "release-manifest.json"), `${JSON.stringify(value, null, 2)}\n`);
    assert.throws(() => verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head }), /release_manifest_hash_mismatch/);
  }
});

test("PR and post-merge identities enforce canonical parents and candidate tree parity", () => {
  const { root, base, head } = fixture();
  const pr = resolveProductReleaseIdentity({ root, mode: "PR_CANDIDATE", sourceSha: head, baseSha: base, checkoutSha: head, canonicalMainSha: base });
  assert.equal(verifyProductReleaseIdentity(pr), true);
  git(root, ["switch", "--quiet", "-c", "integration", base]);
  git(root, ["merge", "--quiet", "--no-ff", head, "-m", "merge candidate"]);
  const merge = git(root, ["rev-parse", "HEAD"]);
  const main = resolveProductReleaseIdentity({ root, mode: "POST_MERGE_MAIN", sourceSha: merge, baseSha: base, checkoutSha: merge, canonicalMainSha: merge, candidateHeadSha: head });
  assert.equal(verifyProductReleaseIdentity(main), true);
  assert.throws(() => verifyProductReleaseIdentity({ ...main, parents: [head, base] }), /main_parents_mismatch/);
  assert.throws(() => verifyProductReleaseIdentity({ ...main, candidateTreeSha: "0".repeat(40) }), /candidate_tree_mismatch/);
  assert.throws(() => verifyProductReleaseIdentity({ ...pr, canonicalAncestryVerified: false }), /ancestry_invalid/);
});

test("a canonical squash merge binds its single parent and exact resulting Main tree", () => {
  const { root, base, head } = fixture();
  git(root, ["switch", "--quiet", "-c", "squash-integration", base]);
  git(root, ["merge", "--quiet", "--squash", head]);
  const squash = commit(root, "squash candidate into Main");
  const main = resolveProductReleaseIdentity({ root, mode: "POST_MERGE_MAIN", sourceSha: squash, baseSha: base, checkoutSha: squash, canonicalMainSha: squash });
  assert.equal(main.candidateHeadSha, squash);
  assert.equal(verifyProductReleaseIdentity(main), true);
  assert.throws(() => verifyProductReleaseIdentity({ ...main, baseSha: head }), /main_parents_mismatch/);
  assert.throws(() => verifyProductReleaseIdentity({ ...main, candidateHeadSha: head }), /main_parents_mismatch/);
  assert.throws(() => verifyProductReleaseIdentity({ ...main, candidateTreeSha: "0".repeat(40) }), /candidate_tree_mismatch/);
});

test("a different release identity cannot replay the artifact", () => {
  const { head, output, manifest } = buildFixture();
  assert.throws(() => verifyProductReleaseManifest({ artifactDir: output, expectedHash: "0".repeat(64), expectedSourceSha: head }), /release_manifest_hash_mismatch/);
  assert.throws(() => verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: "0".repeat(40) }), /release_manifest_source_mismatch/);
  assert.throws(() => verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head, expectedMode: "POST_MERGE_MAIN" }), /release_manifest_mode_mismatch/);
});

test("scoped World authoring migrations are an exact contiguous set, not an open SQL allowance", () => {
  const migrations = [{"path": "supabase/migrations/20261012063312_world_knowledge_comparable_prices_and_cake_v2_2.sql", "sha256": "ba5bfec59e6b087e52804c5231d4ea03bf6ce7012579158101383298dab681ae"}, {"path": "supabase/migrations/20261012152228_world_knowledge_open_discovery_v2_3.sql", "sha256": "79032ec9dc2ba5b1827772cd7f98f4a3f6a24cd4511d11a1e1f9a6548b6ee0d4"}, {"path": "supabase/migrations/20261014072400_world_knowledge_scoped_experience_cards_v2_4.sql", "sha256": "52aa079748137e3edefa0dd6cac3f840ca75fa2d3f2272a5704b069fca5eb639"}];
  assert.equal(isExactProductAdditiveSet(migrations), true);
  assert.equal(isExactProductAdditiveSet([...migrations].reverse()), false);
  assert.equal(isExactProductAdditiveSet([migrations[0], migrations[2]]), false);
  assert.equal(isExactProductAdditiveSet([...migrations, { path: "supabase/migrations/future.sql", sha256: "0".repeat(64) }]), false);
  for (let index = 0; index < migrations.length; index += 1) {
    assert.equal(isExactProductAdditiveSet(migrations.map((entry, at) => at === index ? { ...entry, sha256: "0".repeat(64) } : entry)), false);
  }
});

 test("Event release acceptance binds both exact migrations in order", () => {
  const migrations = [{"path": "supabase/migrations/20261017234644_decision_manual_event_candidates_v1.sql", "sha256": "464e9e58bc2f4076692a1439213c910937c4be8726dabe56d2fbdde0c56a4722"}, {"path": "supabase/migrations/20261018010454_decision_event_activities_v1.sql", "sha256": "df79b33065f4f5fd09c995d88eaa85ffb05086fed0f48fd172de2168e6eabb9a"}];
  assert.equal(isExactProductAdditiveSet(migrations),true);
  assert.equal(isExactProductAdditiveSet([...migrations].reverse()),false);
  assert.equal(isExactProductAdditiveSet(migrations.map((m,i)=>i===1?{...m,sha256:"0".repeat(64)}:m)),false);
  assert.equal(isExactProductAdditiveSet([...migrations,{path:"supabase/migrations/unapproved.sql",sha256:"0".repeat(64)}]),false);
 });

 test("Spot event release accepts only the exact reviewed migration", () => {
   const migration = { path: "supabase/migrations/20261018015918_spot_event_authoring_v1.sql", sha256: "e1d5608ce05a1149c16f2aac2220a7d8f313dfd83181f9c34440492d9c2e820b" };
   assert.equal(isExactProductAdditiveSet([migration]), true);
   assert.equal(isExactProductAdditiveSet([{...migration,sha256:"0".repeat(64)}]), false);
   assert.equal(isExactProductAdditiveSet([{...migration,path:"supabase/migrations/future.sql"}]), false);
   assert.equal(isExactProductAdditiveSet([migration,{path:"supabase/migrations/future.sql",sha256:"0".repeat(64)}]), false);
 });

test("Mood release approval binds the exact pair and rejects changed scope", () => {
  const migrations = [{"path": "supabase/migrations/20261018162100_public_spot_review_counts_v1.sql", "sha256": "d94344813caa42578d9203d8791f51b81d62db83527abc24c21c1fe0148fdd9c"}, {"path": "supabase/migrations/20261018171218_public_spot_mood_counts_v1.sql", "sha256": "9c9a547f38c645f44f8d283c073e32ecceecd21910ffa79c54efbab7a9d776fd"}];
  assert.equal(isExactProductAdditiveSet(migrations), true);
  assert.equal(isExactProductAdditiveSet([...migrations].reverse()), false);
  for (let i = 0; i < migrations.length; i += 1) {
    assert.equal(isExactProductAdditiveSet(migrations.map((m, at) => at === i ? {...m, sha256: "0".repeat(64)} : m)), false);
  }
  assert.equal(isExactProductAdditiveSet([...migrations, {path: "supabase/migrations/unapproved.sql", sha256: "0".repeat(64)}]), false);
});

test("two-person Mood display approval binds only the reviewed migration", () => {
  const migration = { path: "supabase/migrations/20261019152123_mood_two_person_display_v1.sql", sha256: "5907a21d48629cc1ea883fa08716614b7b4f05ccc2acd55ec7734b505594bfed" };
  assert.equal(isExactProductAdditiveSet([migration]), true);
  assert.equal(isExactProductAdditiveSet([{ ...migration, sha256: "0".repeat(64) }]), false);
  assert.equal(isExactProductAdditiveSet([{ ...migration, path: "supabase/migrations/unapproved.sql" }]), false);
  assert.equal(isExactProductAdditiveSet([migration, { path: "supabase/migrations/unapproved.sql", sha256: "0".repeat(64) }]), false);
});

test("Booking Console release scope binds the exact migration bytes", () => {
  const migration = { path: "supabase/migrations/20261019203759_booking_restaurant_console_v1.sql", sha256: "e982735f7a36d258e1b162970e844f841de408137d9ac0721ee31ddf220ec36b" };
  assert.equal(isExactProductAdditiveSet([migration]), true);
  assert.equal(isExactProductAdditiveSet([{ ...migration, sha256: "0".repeat(64) }]), false);
  assert.equal(isExactProductAdditiveSet([{ ...migration, path: "supabase/migrations/unapproved.sql" }]), false);
  assert.equal(isExactProductAdditiveSet([migration, { path: "supabase/migrations/unapproved.sql", sha256: "0".repeat(64) }]), false);
});

test("iOS-only certification preserves pending SQL without granting backend delivery", () => {
  const { root, base } = fixture();
  put(root, "supabase/production/preapplied-product-migrations-v1.json", JSON.stringify({version:"backyrd-preapplied-product-migrations-v1",projectRef:"hjgcrrzfjchzqoegcywn",migrations:pendingMigrations}));
  const path="supabase/migrations/20261020184245_unapproved_fixture.sql";
  put(root,path,"select 'not authorized for production';\n");
  const head=commit(root,"unrelated SQL is pending on Main");
  const identity=resolveProductReleaseIdentity({root,mode:"POST_MERGE_MAIN",sourceSha:head,baseSha:git(root,["rev-parse",`${head}^`]),checkoutSha:head,canonicalMainSha:head});
  const testEvidence=buildProductReleaseTestEvidence({root,sourceSha:head});
  const pending=[{path,sha256:hash("select 'not authorized for production';\n")}];
  const productionPlan={...plan(base,head),pendingMigrations:pending};
  const args={root,sourceSha:head,mobileBundle:join(root,"mobile-export"),identity,testEvidence,productionPlan};
  assert.throws(()=>buildProductReleaseManifest({...args,outputDir:join(root,"product")}),/release_recovery_risk_acceptance_invalid/);
  assert.throws(()=>buildProductReleaseManifest({...args,outputDir:join(root,"bad-target"),deliveryTarget:"ALL_WITHOUT_APPROVAL"}),/release_delivery_target_invalid/);
  const output=join(root,"ios");
  const manifest=buildProductReleaseManifest({...args,outputDir:output,deliveryTarget:"IOS_OTA"});
  assert.equal(manifest.deliveryTarget,"IOS_OTA");
  assert.deepEqual(manifest.productionPlan.pendingMigrations,pending,"pending SQL remains explicit, never relabelled as applied/approved");
  assert.equal(manifest.productionPlan.executionAuthorized,false);
  const verify={artifactDir:output,expectedHash:manifest.manifestHash,expectedSourceSha:head,expectedMode:"POST_MERGE_MAIN",checkoutRoot:root};
  assert.equal(verifyProductReleaseManifest({...verify,expectedDeliveryTarget:"IOS_OTA"}).manifestHash,manifest.manifestHash);
  assert.throws(()=>verifyProductReleaseManifest({...verify,expectedDeliveryTarget:"PRODUCT"}),/release_delivery_target_mismatch/);
  put(output,`bundle/${path}`,"tampered pending SQL\n");
  assert.throws(()=>verifyProductReleaseManifest({...verify,expectedDeliveryTarget:"IOS_OTA"}),/release_artifact_file_mismatch/);
});

test("Admin diagnostic source is sealed in the deployable Product artifact", () => {
  const { root, base } = fixture();
  put(root, "supabase/functions/decision-admin-diagnostic/index.ts", "export const diagnostic = true;\n");
  const head = commit(root, "add Admin diagnostic");
  const output = join(root, "release");
  const identity = resolveProductReleaseIdentity({ root, mode: "PR_CANDIDATE", sourceSha: head, baseSha: base, checkoutSha: head, canonicalMainSha: base });
  const manifest = buildProductReleaseManifest({ root, sourceSha: head, outputDir: output, mobileBundle: join(root, "mobile-export"), identity, testEvidence: buildProductReleaseTestEvidence({ root, sourceSha: head }), productionPlan: plan(base, head) });
  assert.ok(manifest.components.productRuntime.some(entry => entry.path === "supabase/functions/decision-admin-diagnostic/index.ts"));
  assert.equal(verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head, checkoutRoot: root }).manifestHash, manifest.manifestHash);
  put(output, "bundle/supabase/functions/decision-admin-diagnostic/index.ts", "tampered");
  assert.throws(() => verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head }), /release_artifact_file_mismatch/);
});

test('verified recovery permits only the exact Beta security/privacy pair and password flag',async()=>{
 const {verifiedBetaSecurityRecovery:verify}=await import('./product-release-manifest.mjs');
 const {BETA_SECURITY_MIGRATIONS:targets}=await import('../deployment/isolated-research-migration.mjs');
 const restore={path:'delivery/recovery/beta-security-rehearsal-v1.json',sha256:'a'.repeat(64),runId:1};
 const scope={contractVersion:'backyrd.beta-security-delivery-scope@1.0',executionAuthorized:false,migrations:targets,authConfig:{keys:['password_hibp_enabled']},restoreDrill:restore};
 const p={isolatedResearchScope:scope,deployFunctions:[],authDeploy:true};const a={restoreDrillStatus:'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS',restoreDrillReceipt:restore};
 assert.equal(verify(p,a,targets),true);
 assert.equal(verify(p,{...a,restoreDrillStatus:'ISOLATED_SOURCE_RESTORE_AND_EXACT_REPAIR_REHEARSAL_PASS'},targets),true);
 assert.equal(verify(p,{...a,restoreDrillStatus:'UNKNOWN'},targets),false);
 assert.equal(verify(p,a,[{...targets[0],sha256:'b'.repeat(64)},targets[1]]),false);
 assert.equal(verify({...p,deployFunctions:['decision-v13']},a,targets),false);
 assert.equal(verify({...p,isolatedResearchScope:{...scope,authConfig:{keys:['password_hibp_enabled','site_url']}}},a,targets),false);
 assert.equal(verify(p,{...a,restoreDrillReceipt:{...restore,sha256:'b'.repeat(64)}},targets),false);
});


test("a Social function and its private-media helper ship as sealed artifact bytes", async()=>{
 const {getFunctionSourceIdentity}=await import('../deployment/supabase-production-plan.mjs');
 const {root,base}=fixture();
 const functionPath='supabase/functions/safety-evaluate/index.ts',helperPath='supabase/functions/_shared/safety/moment-media.ts';
 put(root,'supabase/config.toml',readFileSync(join(root,'supabase/config.toml'),'utf8')+'\n[functions.safety-evaluate]\nenabled = true\nverify_jwt = true\nentrypoint = "./functions/safety-evaluate/index.ts"\n');
 put(root,functionPath,"import '../_shared/safety/moment-media.ts';\n");put(root,helperPath,'export const privateMedia = true;\n');
 put(root,'supabase/functions/decision-v13/deno.json',JSON.stringify({imports:{}}));
 for(const path of [
  'packages/decision-vnext-core/dist/product-decision-production-adapter.js',
  'packages/decision-vnext-core/dist/product-decision.js',
  'packages/user-intelligence-vnext-core/dist/index.js',
  'packages/world-knowledge-core/dist/index.js',
 ])put(root,path,'export const sealed = true;\n');
 const head=commit(root,'Social function'),output=join(root,'social-output');
 const identity=resolveProductReleaseIdentity({root,mode:'PR_CANDIDATE',sourceSha:head,baseSha:base,checkoutSha:head,canonicalMainSha:base});
 const planned=plan(base,head);planned.functions=[{...getFunctionSourceIdentity({repo:root,ref:head,slug:'safety-evaluate'}),deploy:true}];planned.deployFunctions=['safety-evaluate'];
 const manifest=buildProductReleaseManifest({root,sourceSha:head,outputDir:output,mobileBundle:join(root,'mobile-export'),identity,testEvidence:buildProductReleaseTestEvidence({root,sourceSha:head}),productionPlan:planned});
 for(const path of [functionPath,helperPath])assert.ok(manifest.components.productRuntime.some(file=>file.path===path));
 assert.match(readFileSync(join(output,'bundle/supabase/config.toml'),'utf8'),/\[functions.safety-evaluate\]/);
 verifyProductReleaseManifest({artifactDir:output,expectedHash:manifest.manifestHash,expectedSourceSha:head,checkoutRoot:root});
 const configPath='supabase/config.toml',originalConfig=readFileSync(join(root,configPath),'utf8');
 put(root,configPath,originalConfig.replace('[functions.safety-evaluate]\nenabled = true\nverify_jwt = true','[functions.safety-evaluate]\nenabled = true\nverify_jwt = false'));
 assert.throws(()=>verifyProductReleaseManifest({artifactDir:output,expectedHash:manifest.manifestHash,expectedSourceSha:head,checkoutRoot:root}),/release_edge_function_config_mismatch/);
 put(root,configPath,originalConfig);
 put(output,'bundle/'+helperPath,'tampered\n');
 assert.throws(()=>verifyProductReleaseManifest({artifactDir:output,expectedHash:manifest.manifestHash,expectedSourceSha:head}),/release_artifact_file_mismatch/);
});

test('regional context timeout PRODUCT recovery proof is bound to exact SQL, archive and no deployed code',async()=>{
 const {verifiedArchiveRecovery}=await import('./product-release-manifest.mjs');
 const {DECISION_CONTEXT_TIMEOUT_SCOPE:contractVersion,DECISION_CONTEXT_TIMEOUT_MIGRATION:migration}=await import('../deployment/isolated-research-migration.mjs');
 const proof={runId:1,artifactId:2,artifactDigest:'sha256:'+'a'.repeat(64)};
 const plan={isolatedResearchScope:{contractVersion,executionAuthorized:false,migrations:[migration],restoreDrill:proof},authConfig:{deploy:false},deployFunctions:[]};
 const additive={restoreDrillStatus:'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS',restoreDrillReceipt:proof};
 assert.equal(verifiedArchiveRecovery(plan,additive,[migration]),true);
 for(const changed of [{...migration,sha256:'b'.repeat(64)},{...migration,path:'supabase/migrations/other.sql'}])assert.equal(verifiedArchiveRecovery(plan,additive,[changed]),false);
 assert.equal(verifiedArchiveRecovery({...plan,deployFunctions:['decision-v13']},additive,[migration]),false);
 assert.equal(verifiedArchiveRecovery({...plan,authConfig:{deploy:true}},additive,[migration]),false);
 assert.equal(verifiedArchiveRecovery(plan,{...additive,restoreDrillReceipt:{...proof,artifactId:3}},[migration]),false);
});

test('outer Context v8 recovery remains exact SQL-only with its verified restore receipt',async()=>{
 const {verifiedArchiveRecovery}=await import('./product-release-manifest.mjs');
 const {CONTEXT_V8_TIMEOUT_SCOPE,CONTEXT_V8_TIMEOUT_MIGRATIONS}=await import('../deployment/nuknuk-beta-feedback-release.mjs');
 const {DEFERRED_BOOKING_MIGRATIONS}=await import('../deployment/isolated-research-migration.mjs');
 const proof={runId:1,artifactId:2,artifactDigest:'sha256:'+'a'.repeat(64)};
 const scope={contractVersion:CONTEXT_V8_TIMEOUT_SCOPE,executionAuthorized:false,migrations:CONTEXT_V8_TIMEOUT_MIGRATIONS,functions:[],deferredMigrations:DEFERRED_BOOKING_MIGRATIONS,restoreDrill:proof};
 const plan={isolatedResearchScope:scope,deployFunctions:[],authConfig:{deploy:false}};
 const additive={restoreDrillStatus:'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS',restoreDrillReceipt:proof};
 assert.equal(verifiedArchiveRecovery(plan,additive,CONTEXT_V8_TIMEOUT_MIGRATIONS),true);
 assert.equal(verifiedArchiveRecovery({...plan,deployFunctions:['decision-v13']},additive,CONTEXT_V8_TIMEOUT_MIGRATIONS),false);
 assert.equal(verifiedArchiveRecovery({...plan,authConfig:{deploy:true}},additive,CONTEXT_V8_TIMEOUT_MIGRATIONS),false);
 assert.equal(verifiedArchiveRecovery(plan,additive,[{...CONTEXT_V8_TIMEOUT_MIGRATIONS[0],sha256:'0'.repeat(64)}]),false);
 assert.equal(verifiedArchiveRecovery(plan,{...additive,restoreDrillReceipt:{...proof,artifactId:3}},CONTEXT_V8_TIMEOUT_MIGRATIONS),false);
});

test('Spot Knowledge recovery accepts only the exact tested migration, matching restore and two authenticated runtimes',async()=>{
 const {verifiedArchiveRecovery}=await import('./product-release-manifest.mjs');
 const {SPOT_KNOWLEDGE_SCOPE,SPOT_KNOWLEDGE_MIGRATION:migration}=await import('../deployment/isolated-research-migration.mjs');
 const proof={runId:2,artifactId:3,artifactDigest:'sha256:'+'a'.repeat(64)};
 const additive={restoreDrillStatus:'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS',restoreDrillReceipt:proof};
 const scope={contractVersion:SPOT_KNOWLEDGE_SCOPE,executionAuthorized:false,migrations:[migration],restoreDrill:proof};
 const plan={isolatedResearchScope:scope,deployFunctions:['decision-admin-diagnostic','decision-v13']};
 assert.equal(verifiedArchiveRecovery(plan,additive,[migration]),true);
 assert.equal(verifiedArchiveRecovery({...plan,authConfig:{deploy:true}},additive,[migration]),false);
 assert.equal(verifiedArchiveRecovery({...plan,deployFunctions:['decision-v13']},additive,[migration]),false);
 assert.equal(verifiedArchiveRecovery(plan,additive,[{...migration,sha256:'b'.repeat(64)}]),false);
 assert.equal(verifiedArchiveRecovery(plan,{...additive,restoreDrillReceipt:{...proof,artifactId:4}},[migration]),false);
});

test('failure diagnosis recovery requires exact migration, matching restore and only its two runtimes', async () => {
 const {verifiedArchiveRecovery}=await import('./product-release-manifest.mjs');
 const {NUKNUK_FAILURE_SCOPE,NUKNUK_FAILURE_MIGRATION:migration}=await import('../deployment/isolated-research-migration.mjs');
 const proof={runId:2,artifactId:3,artifactDigest:'sha256:'+'a'.repeat(64)};
 const scope={contractVersion:NUKNUK_FAILURE_SCOPE,executionAuthorized:false,migrations:[migration],restoreDrill:proof};
 const plan={isolatedResearchScope:scope,deployFunctions:['decision-admin-diagnostic','decision-v13']};
 const additive={restoreDrillStatus:'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS',restoreDrillReceipt:proof};
 assert.equal(verifiedArchiveRecovery(plan,additive,[migration]),true);
 for(const patch of [{authConfig:{deploy:true}},{deployFunctions:['decision-v13']},{deployFunctions:[...plan.deployFunctions,'other']},{isolatedResearchScope:{...scope,executionAuthorized:true}},{isolatedResearchScope:{...scope,restoreDrill:null}}])assert.equal(verifiedArchiveRecovery({...plan,...patch},additive,[migration]),false);
 assert.equal(verifiedArchiveRecovery(plan,additive,[{...migration,sha256:'b'.repeat(64)}]),false);
 assert.equal(verifiedArchiveRecovery(plan,additive,[migration,migration]),false);
 assert.equal(verifiedArchiveRecovery(plan,{...additive,restoreDrillReceipt:{...proof,artifactId:4}},[migration]),false);
});

test('Mood learning archive recovery requires its exact SQL and authenticated function set',async()=>{
 const {verifiedArchiveRecovery}=await import('./product-release-manifest.mjs');
 const {MOOD_LEARNING_SCOPE,MOOD_LEARNING_MIGRATION:migration}=await import('../deployment/isolated-research-migration.mjs');
 const proof={runId:2,artifactId:3,artifactDigest:'sha256:'+'a'.repeat(64)};
 const scope={contractVersion:MOOD_LEARNING_SCOPE,executionAuthorized:false,migrations:[migration],restoreDrill:proof};
 const plan={isolatedResearchScope:scope,deployFunctions:['decision-admin-diagnostic','decision-v13']};
 const additive={restoreDrillStatus:'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS',restoreDrillReceipt:proof};
 assert.equal(verifiedArchiveRecovery(plan,additive,[migration]),true);
 for(const patch of [{authConfig:{deploy:true}},{deployFunctions:['decision-v13']},{deployFunctions:[...plan.deployFunctions,'other']},{isolatedResearchScope:{...scope,executionAuthorized:true}},{isolatedResearchScope:{...scope,restoreDrill:null}}])assert.equal(verifiedArchiveRecovery({...plan,...patch},additive,[migration]),false);
 assert.equal(verifiedArchiveRecovery(plan,additive,[{...migration,sha256:'b'.repeat(64)}]),false);
 assert.equal(verifiedArchiveRecovery(plan,additive,[migration,migration]),false);
 assert.equal(verifiedArchiveRecovery(plan,{...additive,restoreDrillReceipt:{...proof,artifactId:4}},[migration]),false);
});

test('sealing preserves secret worker gateway modes only for the exact bound moderation batch',async()=>{
 const {validateAdditionalFunctionConfig}=await import('./product-release-manifest.mjs');
 const {MODERATION_CHAIN_SCOPE,MODERATION_CHAIN_FUNCTIONS}=await import('../deployment/nuknuk-beta-feedback-release.mjs');
 const functions=MODERATION_CHAIN_FUNCTIONS.map(slug=>({slug,deploy:true,verifyJwt:slug==='safety-evaluate',sourceSetHash:'f'.repeat(64)}));
 const plan={functions,isolatedResearchScope:{contractVersion:MODERATION_CHAIN_SCOPE,functionSourceBindings:functions.map(({slug,verifyJwt,sourceSetHash})=>({slug,verifyJwt,sourceSetHash}))}};
 const config=item=>({enabled:true,verifyJwt:item.verifyJwt,entrypoint:`./functions/${item.slug}/index.ts`});
 for(const item of functions)validateAdditionalFunctionConfig(plan,item,config(item));
 const item=functions[1];
 assert.throws(()=>validateAdditionalFunctionConfig({...plan,isolatedResearchScope:null},item,config(item)),/additional_function_config_invalid/);
 assert.throws(()=>validateAdditionalFunctionConfig(plan,item,{...config(item),entrypoint:'./functions/other/index.ts'}),/additional_function_config_invalid/);
 assert.throws(()=>validateAdditionalFunctionConfig(plan,item,{...config(item),verifyJwt:true}),/additional_function_config_invalid/);
 const wrong=structuredClone(plan);wrong.functions[1].sourceSetHash='e'.repeat(64);
 assert.throws(()=>validateAdditionalFunctionConfig(wrong,wrong.functions[1],config(item)),/moderation_function_binding_invalid/);
 const extra=structuredClone(plan);extra.functions.push({slug:'unexpected',deploy:true,verifyJwt:false});
 assert.throws(()=>validateAdditionalFunctionConfig(extra,item,config(item)),/moderation_function_binding_invalid/);
});


test('anonymous media transport is allowed only in its exact source-bound media scope',async()=>{
 const {validateAdditionalFunctionConfig}=await import('./product-release-manifest.mjs');
 const {MODERATION_MEDIA_SCOPE}=await import('../deployment/nuknuk-beta-feedback-release.mjs');
 const item={slug:'content-media',deploy:true,verifyJwt:false,sourceSetHash:'f'.repeat(64)};
 const plan={functions:[item],isolatedResearchScope:{contractVersion:MODERATION_MEDIA_SCOPE,functionSourceBindings:[{...item}]}};
 const config={enabled:true,verifyJwt:false,entrypoint:'./functions/content-media/index.ts'};
 validateAdditionalFunctionConfig(plan,item,config);
 assert.throws(()=>validateAdditionalFunctionConfig({...plan,isolatedResearchScope:null},item,config),/additional_function_config_invalid/);
 assert.throws(()=>validateAdditionalFunctionConfig(plan,item,{...config,entrypoint:'./functions/other/index.ts'}),/additional_function_config_invalid/);
 assert.throws(()=>validateAdditionalFunctionConfig(plan,item,{...config,verifyJwt:true}),/additional_function_config_invalid/);
 const drift=structuredClone(plan);drift.functions[0].sourceSetHash='e'.repeat(64);
 assert.throws(()=>validateAdditionalFunctionConfig(drift,drift.functions[0],config),/binding_invalid/);
});

test('media cutover retains only the bound image-worker gateway exception',async()=>{
 const {validateAdditionalFunctionConfig}=await import('./product-release-manifest.mjs');
 const {MODERATION_MEDIA_CUTOVER_SCOPE}=await import('../deployment/nuknuk-beta-feedback-release.mjs');
 const functions=['safety-evaluate','safety-image-worker'].map(slug=>({slug,deploy:true,verifyJwt:slug==='safety-evaluate',sourceSetHash:'f'.repeat(64)}));
 const plan={functions,isolatedResearchScope:{contractVersion:MODERATION_MEDIA_CUTOVER_SCOPE,functionSourceBindings:functions.map(f=>({...f}))}};
 for(const item of functions)validateAdditionalFunctionConfig(plan,item,{enabled:true,verifyJwt:item.verifyJwt,entrypoint:`./functions/${item.slug}/index.ts`});
 const item=functions[1],config={enabled:true,verifyJwt:false,entrypoint:'./functions/safety-image-worker/index.ts'};
 assert.throws(()=>validateAdditionalFunctionConfig({...plan,isolatedResearchScope:null},item,config),/additional_function_config_invalid/);
 assert.throws(()=>validateAdditionalFunctionConfig(plan,item,{...config,verifyJwt:true}),/additional_function_config_invalid/);
 const extra=structuredClone(plan);extra.functions.push({slug:'safety-text-worker',deploy:true,verifyJwt:false});assert.throws(()=>validateAdditionalFunctionConfig(extra,item,config),/binding_invalid/);
});


test("backend-only certification seals exact backend bytes without inventing Mobile evidence", () => {
  const { root, base, head } = fixture();
  const identity = resolveProductReleaseIdentity({ root, mode: "POST_MERGE_MAIN", sourceSha: head, baseSha: base, checkoutSha: head, canonicalMainSha: head });
  const testEvidence = buildProductReleaseTestEvidence({ root, sourceSha: head, certificationProfile: "BACKEND" });
  const output = join(root, "backend-release");
  const args = { root, sourceSha: head, outputDir: output, identity, testEvidence, productionPlan: plan(base, head), certificationProfile: "BACKEND" };
  const manifest = buildProductReleaseManifest(args);
  assert.equal(manifest.certificationProfile, "BACKEND");
  assert.equal(manifest.testEvidence.results["product-release-e2e"], undefined);
  assert.equal(manifest.testEvidence.results["ios-ota-export"], undefined);
  assert.deepEqual(manifest.components.mobileUpdate, []);
  assert.equal(verifyProductReleaseManifest({ artifactDir: output, expectedHash: manifest.manifestHash, expectedSourceSha: head, expectedDeliveryTarget: "PRODUCT", checkoutRoot: root }).manifestHash, manifest.manifestHash);
  assert.throws(() => buildProductReleaseManifest({ ...args, deliveryTarget: "IOS_OTA" }), /cannot_publish_ios/);
  assert.throws(() => buildProductReleaseManifest({ ...args, mobileBundle: join(root, "mobile-export") }), /contains_mobile/);
  assert.throws(() => buildProductReleaseManifest({ ...args, certificationProfile: "FULL" }), /profile_mismatch/);
  assert.throws(() => buildProductReleaseManifest({ ...args, certificationProfile: "TRUST_ME" }), /profile_mismatch|profile_invalid/);
});

test('Main seals already tested executable bytes with honest PR provenance, including report-only followups', async () => {
  const { promoteTestedArtifact } = await import('./promote-tested-artifact.mjs');
  const { productTestInput } = await import('./product-test-input.mjs');
  const { root,base,head }=fixture();
  const producer=mkdtempSync(join(tmpdir(),'producer-artifact-'));
  const identity=resolveProductReleaseIdentity({root,mode:'PR_CANDIDATE',sourceSha:head,baseSha:base,checkoutSha:head,canonicalMainSha:base});
  const original=buildProductReleaseManifest({root,sourceSha:head,outputDir:producer,mobileBundle:join(root,'mobile-export'),identity,testEvidence:buildProductReleaseTestEvidence({root,sourceSha:head}),productionPlan:plan(base,head),deliveryTarget:'PRODUCT'});
  put(root,'docs/operations/RELEASE_PROCESS_OPTIMIZATION.md','actual verification report');
  git(root,['add','docs/operations/RELEASE_PROCESS_OPTIMIZATION.md']);git(root,['commit','-qm','report only']);
  const reported=git(root,['rev-parse','HEAD']);git(root,['branch','tested-candidate',reported]);
  git(root,['checkout','--detach',base]);git(root,['merge','--no-ff','tested-candidate','-m','canonical Main']);const main=git(root,['rev-parse','HEAD']);
  assert.equal(productTestInput(root,head),productTestInput(root,main));
  const output=mkdtempSync(join(tmpdir(),'main-promoted-'));
  const sealed=promoteTestedArtifact({root,artifactDir:producer,outputDir:output,sourceSha:main,runId:123,productionPlan:plan(base,main)});
  assert.equal(sealed.sourceSha,main);assert.equal(sealed.identity.mode,'POST_MERGE_MAIN');
  assert.equal(sealed.testEvidence.contractVersion,'backyrd.product-release-test-evidence@2.0');
  assert.equal(sealed.testEvidence.reusedExecution.sourceSha,head);
  assert.notEqual(sealed.manifestHash,original.manifestHash);assert.deepEqual(sealed.components,original.components);
  assert.equal(verifyProductReleaseManifest({artifactDir:output,expectedHash:sealed.manifestHash,expectedSourceSha:main,checkoutRoot:root}).sourceSha,main);
  put(root,'mobile/app/(tabs)/wohin.tsx','changed runtime');const changed=commit(root,'new runtime');
  assert.notEqual(productTestInput(root,changed),productTestInput(root,head));
  assert.throws(()=>promoteTestedArtifact({root,artifactDir:producer,outputDir:join(root,'bad'),sourceSha:changed,runId:123,productionPlan:plan(base,changed)}),/artifact_checkout_mismatch|inputs_changed/);
});
