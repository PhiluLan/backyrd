#!/usr/bin/env node

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const isUnauthenticatedMediaDenial=(status,body)=>status===401 && body?.error==='authentication_required';

export async function verifyEdgeRuntimeBundle(bundleRoot, { timeoutMilliseconds = 90_000, slug = "decision-v13" } = {}) {
  const root = resolve(bundleRoot);
  const config = readFileSync(resolve(root, 'supabase/config.toml'), 'utf8');
  const port = Number(/^\[api\]\s*\nport\s*=\s*(\d+)/m.exec(config)?.[1] ?? 54321);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw Error('edge_runtime_port_invalid');
  if (!["content-media", "decision-v13", "decision-engine-worker", "decision-admin-diagnostic", "weather-context", "safety-evaluate", "safety-image-worker", "safety-text-worker"].includes(slug)) throw new Error("edge_function_slug_invalid");
  const child = spawn("supabase", ["--workdir", root, "functions", "serve", slug, "--no-verify-jwt"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  const record = (chunk) => { logs = `${logs}${chunk}`.slice(-4_000); };
  child.stdout.on("data", record);
  child.stderr.on("data", record);
  const deadline = Date.now() + timeoutMilliseconds;
  try {
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`edge_runtime_exited:${logs}`);
      if (logs.includes("Serving functions on")) {
        const response = await fetch(`http://127.0.0.1:${port}/functions/v1/${slug}`, {
          method: "POST", headers: { "content-type": "application/json" }, body: "{}",
        }).catch(() => null);
        if (response) {
          const body = await response.json().catch(() => null);
          const safetyFailure={"safety-evaluate":[500,"missing_server_secret"],"safety-image-worker":[500,"worker_environment_missing"],"safety-text-worker":[503,"worker_environment_missing"]}[slug];
          if(slug==='content-media' && isUnauthenticatedMediaDenial(response.status,body))return {status:"PASS",slug,httpStatus:response.status,authenticationRequired:true};
          if(safetyFailure && response.status===safetyFailure[0] && body?.error===safetyFailure[1])return {status:"PASS",slug,httpStatus:response.status,configurationRequired:true};
          if (slug === "weather-context" && response.status === 401 && body?.error === "authentication_required") {
            return { status: "PASS", slug, httpStatus: 401, authenticationRequired: true };
          }
          if (slug === "decision-v13" && response.status === 503 && body?.status === "UNAVAILABLE" && body.legacyFallbackUsed === false) {
            return { status: "PASS", slug, httpStatus: 503, productStatus: body.status, legacyFallbackUsed: false };
          }
          if (slug === "decision-engine-worker" && response.status === 503 && body?.error === "server_configuration_missing") {
            return { status: "PASS", slug, httpStatus: 503, workerStatus: body.error };
          }
          if (slug === "decision-admin-diagnostic" && response.status === 503 && body?.error === "diagnostic_configuration_unavailable") {
            return { status: "PASS", slug, httpStatus: 503, diagnosticStatus: body.error };
          }
          throw new Error(`edge_runtime_unexpected_response:${response.status}:${JSON.stringify(body).slice(0, 400)}`);
        }
      }
      await new Promise((done) => setTimeout(done, 500));
    }
    throw new Error(`edge_runtime_bundle_timeout:${logs}`);
  } finally {
    child.kill("SIGINT");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const index = process.argv.indexOf("--bundle");
    if (index < 0 || !process.argv[index + 1]) throw new Error("edge_bundle_path_required");
    const slugIndex = process.argv.indexOf("--slug");
    process.stdout.write(`${JSON.stringify(await verifyEdgeRuntimeBundle(process.argv[index + 1], { slug: slugIndex >= 0 ? process.argv[slugIndex + 1] : "decision-v13" }))}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
