import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { certifiedIosPublishArgs, resolveIosRuntime } from './publish-certified-ios.mjs';
test('OTA publishes the verified sealed iOS bytes without rebuilding or opening other platforms', () => {
  const args = certifiedIosPublishArgs({ artifactDir: '/tmp/certified', message: 'Beta update' });
  for (const argument of ['--skip-bundler', '--input-dir', '/tmp/certified/bundle/mobile-update', '--platform', 'ios', '--channel', 'production', '--environment', 'production']) assert.ok(args.includes(argument));
  assert.throws(() => certifiedIosPublishArgs({ artifactDir: '/tmp/certified', message: '' }));
});
test('the old unverified production rebundle shortcut is retired', () => {
  const scripts = JSON.parse(readFileSync(new URL('../../mobile/package.json', import.meta.url))).scripts;
  assert.equal(scripts['release:ota:production'], 'node ../scripts/ci/publish-certified-ios.mjs');
});

test('the current appVersion runtime resolves to the actual installed 1.1.2 version', () => {
  assert.equal(resolveIosRuntime({ version: '1.1.2', runtimeVersion: { policy: 'appVersion' } }), '1.1.2');
  assert.equal(resolveIosRuntime({ version: '2.0.0', runtimeVersion: '1.1.2' }), '1.1.2');
  assert.equal(resolveIosRuntime({ version: '2.0.0', runtimeVersion: '2.0.0', ios: { runtimeVersion: '1.1.2' } }), '1.1.2');
  assert.throws(() => resolveIosRuntime({ runtimeVersion: { policy: 'fingerprint' } }), /runtime_policy_unresolved/);
});
