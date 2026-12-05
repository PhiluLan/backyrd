import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { verifyEdgeDeployClosure } from "./verify-edge-deploy-closure.mjs";
import { prepareEdgeBundleHarness } from "./prepare-edge-bundle-harness.mjs";

test('runtime smoke uses an isolated port fixture without altering certified source or running SQL', async () => {
  const source = mkdtempSync(join(tmpdir(), 'edge-certified-'));
  const output = join(mkdtempSync(join(tmpdir(), 'edge-smoke-')), 'harness');
  put(source, 'supabase/config.toml', 'project_id = "backyrd"\n');
  put(source, 'supabase/migrations/never-run.sql', 'select 1;');
  put(source, 'supabase/functions/example/index.ts', 'export const identity = "certified";');
  const ports = await prepareEdgeBundleHarness(source, output);
  assert.equal(new Set(Object.values(ports)).size, 3);
  assert.equal(readFileSync(join(source, 'supabase/config.toml'), 'utf8'), 'project_id = "backyrd"\n');
  assert.deepEqual(readdirSync(join(output, 'supabase/migrations')), []);
  assert.equal(readFileSync(join(output, 'supabase/functions/example/index.ts'), 'utf8'), readFileSync(join(source, 'supabase/functions/example/index.ts'), 'utf8'));
  assert.match(readFileSync(join(output, 'supabase/config.toml'), 'utf8'), new RegExp(`\\[api\\]\\nport = ${ports.api}`));
  await assert.rejects(prepareEdgeBundleHarness(source, source), /must_be_separate/);
});

const put = (root, path, value) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), value); };
const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "backyrd-edge-deploy-"));
  put(root, "supabase/functions/decision-v13/index.deploy.ts", 'import "./vnext-only.ts";\n');
  put(root, "supabase/functions/decision-v13/vnext-only.ts", 'import "../../../packages/decision-vnext-core/dist/product-decision-production-adapter.js"; import "../../../packages/decision-vnext-core/dist/product-decision.js";\n');
  put(root, "supabase/functions/decision-v13/deno.json", JSON.stringify({ imports: { "@backyrd/user-intelligence-vnext-core": "../../../packages/user-intelligence-vnext-core/dist/server-runtime.js", "@backyrd/world-knowledge-core": "../../../packages/world-knowledge-core/dist/server-runtime.js" } }));
  put(root, "packages/decision-vnext-core/dist/product-decision-production-adapter.js", 'import "@backyrd/user-intelligence-vnext-core"; import "@backyrd/world-knowledge-core";\n');
  put(root, "packages/decision-vnext-core/dist/product-decision.js", 'export const route = "vnext";\n');
  put(root, "packages/user-intelligence-vnext-core/dist/server-runtime.js", 'export const user = true;\n');
  put(root, "packages/world-knowledge-core/dist/server-runtime.js", 'export const world = true;\n');
  return root;
};

test("the deploy entrypoint closes over the exact packaged modules", () => {
  assert.equal(verifyEdgeDeployClosure(fixture()).status, "PASS");
});

test("missing, unmapped and non-literal imports fail closed", () => {
  const missing = fixture();
  put(missing, "packages/decision-vnext-core/dist/product-decision.js", 'import "./absent.js";\n');
  assert.throws(() => verifyEdgeDeployClosure(missing), /edge_import_unresolved/);
  const bare = fixture();
  put(bare, "packages/decision-vnext-core/dist/product-decision.js", 'import "@backyrd/unmapped";\n');
  assert.throws(() => verifyEdgeDeployClosure(bare), /edge_bare_import_unmapped/);
  const dynamic = fixture();
  put(dynamic, "packages/decision-vnext-core/dist/product-decision.js", 'import(moduleName);\n');
  assert.throws(() => verifyEdgeDeployClosure(dynamic), /edge_dynamic_import_unbounded/);
});

test("worker entrypoint and its research dependency are sealed, with no checkout fallback", () => {
  const root = fixture();
  put(root, "supabase/functions/decision-engine-worker/index.ts", 'import "../../../packages/spot-research-runtime/src/world-knowledge-worker.mjs"; import "../../../packages/spot-research-runtime/src/supabase-repository.mjs"; import "../../../packages/user-intelligence-runtime/src/queue-runner.mjs";\n');
  for (const path of ["packages/spot-research-runtime/src/world-knowledge-worker.mjs", "packages/spot-research-runtime/src/supabase-repository.mjs", "packages/user-intelligence-runtime/src/queue-runner.mjs"]) put(root, path, "export const sealed = true;\n");
  assert.equal(verifyEdgeDeployClosure(root, "decision-engine-worker").status, "PASS");
  put(root, "packages/spot-research-runtime/src/world-knowledge-worker.mjs", 'import "./missing.mjs";\n');
  assert.throws(() => verifyEdgeDeployClosure(root, "decision-engine-worker"), /edge_import_unresolved/);
});

test("production cannot reintroduce broad barrels or synthetic initialization", () => {
  for (const module of ["index", "fixtures", "calibration-fixtures", "research-batch"]) {
    const root = fixture();
    put(root, "packages/world-knowledge-core/dist/" + module + ".js", "export const unused = true;\n");
    put(root, "packages/world-knowledge-core/dist/server-runtime.js", 'export * from "./' + module + '.js";\n');
    assert.throws(() => verifyEdgeDeployClosure(root), /edge_non_runtime_module/);
  }
});

test("Admin diagnostic closes over the same canonical runtime and its own import map", () => {
  const root = fixture();
  put(root, "supabase/functions/decision-admin-diagnostic/index.ts", 'import "../../../packages/decision-vnext-core/dist/admin-diagnostic.js"; import "../../../packages/decision-vnext-core/dist/product-decision-production-adapter.js"; import "../../../packages/decision-vnext-core/dist/product-decision.js";\n');
  put(root, "supabase/functions/decision-admin-diagnostic/deno.json", JSON.stringify({ imports: { "@backyrd/user-intelligence-vnext-core": "../../../packages/user-intelligence-vnext-core/dist/server-runtime.js", "@backyrd/world-knowledge-core": "../../../packages/world-knowledge-core/dist/server-runtime.js" } }));
  put(root, "packages/decision-vnext-core/dist/admin-diagnostic.js", "export const admin = true;\n");
  assert.equal(verifyEdgeDeployClosure(root, "decision-admin-diagnostic").status, "PASS");
  put(root, "packages/decision-vnext-core/dist/admin-diagnostic.js", 'import "./absent.js";\n');
  assert.throws(() => verifyEdgeDeployClosure(root, "decision-admin-diagnostic"), /edge_import_unresolved/);
});

for(const slug of ['safety-evaluate','safety-image-worker','safety-text-worker'])test(`${slug}: sealed safety closure requires its canonical helpers and pinned SDK`,()=>{
 const root=mkdtempSync(join(tmpdir(),'safety-edge-closure-'));
 const helpers=['transport',...(slug==='safety-text-worker'?[]:['orchestrator','moment-media','source-media','symbol-classifier'])];
 put(root,`supabase/functions/${slug}/index.ts`,`import {createClient} from 'npm:@supabase/supabase-js@2.112.4';\n`+helpers.map(name=>`import '../_shared/safety/${name}.ts';`).join('\n')+(slug==='safety-text-worker'?'':"\nimport '../_shared/launch-cost-boundary.ts';"));
 for(const name of helpers)put(root,`supabase/functions/_shared/safety/${name}.ts`,name==='source-media'?"import '../../../../packages/shared/src/protected-media.ts';":'export {};');
 put(root,'packages/shared/src/protected-media.ts','export {};');
 put(root,'supabase/functions/_shared/launch-cost-boundary.ts','export {};');
 assert.equal(verifyEdgeDeployClosure(root,slug).status,'PASS');
 put(root,`supabase/functions/${slug}/index.ts`,"import {createClient} from 'npm:@supabase/supabase-js@2';");
 assert.throws(()=>verifyEdgeDeployClosure(root,slug),/edge_bare_import_unmapped/);
});


test('configured media runtime must reject anonymous private operations with the exact authentication contract',async()=>{
 const {isUnauthenticatedMediaDenial}=await import('./verify-edge-runtime-bundle.mjs');
 assert.equal(isUnauthenticatedMediaDenial(401,{error:'authentication_required'}),true);
 for(const [status,body] of [[200,{error:'authentication_required'}],[503,{error:'media_configuration_unavailable'}],[401,{error:'another'}],[401,null]])assert.equal(isUnauthenticatedMediaDenial(status,body),false);
});
