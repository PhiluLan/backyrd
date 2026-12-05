#!/usr/bin/env node

import { readFileSync, existsSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const SAFETY_SLUGS=['safety-evaluate','safety-image-worker','safety-text-worker'];
const ENTRYPOINTS = Object.freeze({
  "content-media":"supabase/functions/content-media/index.ts",
  ...Object.fromEntries(SAFETY_SLUGS.map(slug=>[slug,`supabase/functions/${slug}/index.ts`])),
  "decision-internal-meaning-preview": "supabase/functions/decision-internal-meaning-preview/index.ts",
  "decision-admin-diagnostic": "supabase/functions/decision-admin-diagnostic/index.ts",
  "decision-v13": "supabase/functions/decision-v13/index.deploy.ts",
  "decision-engine-worker": "supabase/functions/decision-engine-worker/index.ts",
});
const requireValue = (value, reason) => { if (!value) throw new Error(reason); };

export function verifyEdgeDeployClosure(bundleRoot, slug = "decision-v13") {
  const root = resolve(bundleRoot);
  const entrypoint = ENTRYPOINTS[slug];
  requireValue(entrypoint, "edge_function_slug_invalid");
  const configPath = resolve(root, `supabase/functions/${slug}/deno.json`);
  const imports = slug !== "decision-engine-worker" && slug !== "content-media" && !SAFETY_SLUGS.includes(slug) ? (JSON.parse(readFileSync(configPath, "utf8")).imports ?? {}) : {};
  requireValue(typeof imports === "object" && !Array.isArray(imports), "edge_import_map_invalid");
  const visited = new Set();
  const queue = [resolve(root, entrypoint)];
  while (queue.length) {
    const file = queue.pop();
    const path = relative(root, file);
    requireValue(path && path !== ".." && !path.startsWith(`..${sep}`), `edge_import_outside_artifact:${path}`);
    requireValue(existsSync(file), `edge_import_unresolved:${path}`);
    if (visited.has(path)) continue;
    if (slug !== "decision-engine-worker") {
      // Production may use the canonical implementations, never initialize
      // the historical package barrels or synthetic evaluation modules.
      requireValue(!/^packages\/(?:world-knowledge-core|user-intelligence-vnext-core)\/dist\/index\.js$/.test(path)
        && !/(?:^|\/)(?:fixtures|calibration-fixtures|research-batch|legacy-rehearsal|phase3d-lab|founder-handoff)\.js$/.test(path), `edge_non_runtime_module:${path}`);
    }
    visited.add(path);
    const source = readFileSync(file, "utf8");
    requireValue(!/\bimport\s*\(\s*(?!["'`])/.test(source), `edge_dynamic_import_unbounded:${path}`);
    for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles) {
      if (fileName.startsWith("node:")) continue;
      if (fileName === "npm:@supabase/supabase-js@2.112.4") continue;
      const mapped = imports[fileName];
      requireValue(fileName.startsWith("./") || fileName.startsWith("../") || typeof mapped === "string", `edge_bare_import_unmapped:${fileName}`);
      const target = mapped ? resolve(dirname(configPath), mapped) : resolve(dirname(file), fileName);
      queue.push(target);
    }
  }
  const requiredModules = slug==='content-media' ? [
    'supabase/functions/_shared/media-capability.ts',
    'supabase/functions/_shared/protected-media-storage.ts',
    'supabase/functions/_shared/protected-media-handler.ts',
    'packages/shared/src/protected-media.ts',
    'supabase/functions/_shared/safety/transport.ts',
    'supabase/functions/_shared/safety/moment-media.ts',
  ] : SAFETY_SLUGS.includes(slug) ? [
    'supabase/functions/_shared/safety/transport.ts',
    ...(slug==='safety-text-worker'?[]:['supabase/functions/_shared/safety/orchestrator.ts','supabase/functions/_shared/safety/moment-media.ts','supabase/functions/_shared/safety/source-media.ts','packages/shared/src/protected-media.ts','supabase/functions/_shared/safety/symbol-classifier.ts','supabase/functions/_shared/launch-cost-boundary.ts']),
  ] : slug === "decision-internal-meaning-preview" ? [
    "packages/decision-vnext-core/dist/internal-meaning-preview.js",
    "packages/decision-vnext-core/dist/product-luna-provider.js",
  ] : slug !== "decision-engine-worker" ? [
    ...(slug === "decision-v13" ? ["supabase/functions/decision-v13/vnext-only.ts"] : ["packages/decision-vnext-core/dist/admin-diagnostic.js"]),
    "packages/decision-vnext-core/dist/product-decision-production-adapter.js",
    "packages/decision-vnext-core/dist/product-decision.js",
    "packages/user-intelligence-vnext-core/dist/server-runtime.js",
    "packages/world-knowledge-core/dist/server-runtime.js",
  ] : [
    "packages/spot-research-runtime/src/world-knowledge-worker.mjs",
    "packages/spot-research-runtime/src/supabase-repository.mjs",
    "packages/user-intelligence-runtime/src/queue-runner.mjs",
  ];
  for (const required of requiredModules) requireValue(visited.has(required), `edge_required_module_unreached:${required}`);
  return { status: "PASS", entrypoint, visitedModules: visited.size };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const index = process.argv.indexOf("--bundle");
    requireValue(index >= 0 && process.argv[index + 1], "edge_bundle_path_required");
    const slugIndex = process.argv.indexOf("--slug");
    process.stdout.write(`${JSON.stringify(verifyEdgeDeployClosure(process.argv[index + 1], slugIndex >= 0 ? process.argv[slugIndex + 1] : "decision-v13"))}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
