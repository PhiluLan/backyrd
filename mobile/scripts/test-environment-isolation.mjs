import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const eas = JSON.parse(readFileSync(new URL("../eas.json", import.meta.url), "utf8"));
const appConfig = readFileSync(new URL("../app.config.ts", import.meta.url), "utf8");
const profiles = eas.build ?? {};

for (const [name, environment] of Object.entries({ development: "development", "development-sim": "development", preview: "preview", "map-validation-sim": "preview", production: "production" })) {
  assert.equal(profiles[name]?.environment, environment, `${name} must bind an explicit EAS environment`);
  assert.equal("EXPO_PUBLIC_SUPABASE_URL" in (profiles[name]?.env ?? {}), false, `${name} must not commit a Supabase URL`);
  assert.equal("EXPO_PUBLIC_SUPABASE_ANON_KEY" in (profiles[name]?.env ?? {}), false, `${name} must not commit a Supabase key`);
}
for (const name of ["development", "development-sim", "preview", "map-validation-sim"]) {
  assert.equal(profiles[name]?.env?.APP_VARIANT, "dev", `${name} must use the isolated dev application identity`);
  assert.notEqual(profiles[name]?.channel, "production", `${name} must not receive the Production OTA channel`);
}
assert.match(appConfig, /Development and preview builds must not use the Production Supabase project/);
assert.match(appConfig, /Production releases must use the bound Production Supabase project/);
console.log("Mobile EAS environment isolation contract passed.");

// Execute the actual config: a new native SDK must never be sent to old clients.
const { transpileModule, ModuleKind } = await import("typescript");
const { runInNewContext } = await import("node:vm");
const compiled = transpileModule(appConfig, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText;
function evaluateConfig(env) {
  const exports = {};
  runInNewContext(compiled, { exports, require: name => {
    assert.equal(name, "dotenv/config");
    return {};
  }, process: { env } });
  return exports.default({ config: {} });
}
const nativeConfig = evaluateConfig({ APP_VARIANT: "prod" });
assert.equal(nativeConfig.version, "1.1.2");
assert.equal(nativeConfig.runtimeVersion.policy, "appVersion");
for (const runtime of ["1.1.0", "1.1.1"]) {
  assert.throws(() => evaluateConfig({ APP_VARIANT: "prod", BACKYRD_IOS_OTA_RUNTIME: runtime }), /requires the new native 1\.1\.2 runtime/);
}
console.log("Native Rive runtime compatibility and old-client OTA rejection passed.");
