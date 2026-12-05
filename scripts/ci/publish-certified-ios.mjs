#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyProductReleaseManifest } from './product-release-manifest.mjs';
import { findBackendProof } from './release-proof-client.mjs';
import { verifyIosOtaExport } from '../../mobile/scripts/verify-ios-ota-export.mjs';

export function resolveIosRuntime(config) {
  const runtime = config.ios?.runtimeVersion ?? config.runtimeVersion;
  if (typeof runtime === 'string') return runtime;
  if (runtime?.policy === 'appVersion' && typeof config.version === 'string') return config.version;
  throw new Error('ios_publish_runtime_policy_unresolved');
}
export function certifiedIosPublishArgs({ artifactDir, message }) {
  if (!message?.trim()) throw new Error('ios_publish_message_required');
  return ['update', '--skip-bundler', '--input-dir', resolve(artifactDir, 'bundle/mobile-update'), '--environment', 'production', '--channel', 'production', '--platform', 'ios', '--non-interactive', '--message', message];
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = Object.fromEntries(process.argv.slice(2).flatMap((key, index, all) => key.startsWith('--') ? [[key.slice(2), all[index + 1]]] : []));
    for (const key of ['artifact', 'source', 'hash', 'run', 'runtime', 'message']) if (!args[key]) throw new Error(`ios_publish_${key}_required`);
    const root = resolve(new URL('../..', import.meta.url).pathname);
    const git = values => execFileSync('git', values, { cwd: root, encoding: 'utf8' }).trim();
    if (git(['rev-parse', 'HEAD']) !== args.source || git(['status', '--porcelain', '--untracked-files=no'])) throw new Error('ios_publish_exact_clean_checkout_required');
    const artifactDir = resolve(args.artifact);
    const target = JSON.parse(readFileSync(resolve(artifactDir, 'release-manifest.json'))).deliveryTarget;
    if (!['PRODUCT', 'IOS_OTA'].includes(target)) throw Error('ios_publish_target_invalid');
    const manifest = verifyProductReleaseManifest({ artifactDir, expectedHash: args.hash, expectedSourceSha: args.source, expectedMode: 'POST_MERGE_MAIN', expectedDeliveryTarget: target, checkoutRoot: root });
    if ((manifest.certificationProfile ?? 'FULL') !== 'FULL') throw new Error('ios_publish_full_certification_required');
    execFileSync(process.execPath, [resolve(root, 'scripts/ci/verify-certification-run.mjs'), 'PhiluLan/backyrd', args.run, args.source], { cwd: root, stdio: 'inherit' });
    verifyIosOtaExport(resolve(artifactDir, 'bundle/mobile-update'), process.env.EXPO_PUBLIC_SUPABASE_URL, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
    const env = { ...process.env, APP_VARIANT: 'prod', BACKYRD_RELEASE_BUILD: '1', BACKYRD_IOS_OTA_RUNTIME: '' };
    const config = JSON.parse(execFileSync(resolve(root, 'mobile/node_modules/.bin/expo'), ['config', '--type', 'public', '--json'], { cwd: resolve(root, 'mobile'), env, encoding: 'utf8' }));
    if (resolveIosRuntime(config) !== args.runtime) throw new Error('ios_publish_runtime_mismatch');
    const command = certifiedIosPublishArgs({ artifactDir, message: args.message });
    if (args.publish !== 'YES') console.log(JSON.stringify({ status: 'VERIFIED_NOT_PUBLISHED', sourceSha: manifest.sourceSha, runtime: args.runtime, command }));
    else {
      findBackendProof({root,sourceSha:args.source});
      execFileSync(resolve(root, 'node_modules/.bin/eas'), command, { cwd: resolve(root, 'mobile'), env, stdio: 'inherit' });
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
