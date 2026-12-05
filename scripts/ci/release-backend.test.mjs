import test from 'node:test';
import assert from 'node:assert/strict';
import { backendDispatchArgs } from './release-backend.mjs';
test('one backend command passes exact verified identities to the existing manual protected workflow', () => {
  const args = backendDispatchArgs({ sourceSha: 'a'.repeat(40), runId: 42, manifestHash: 'b'.repeat(64) });
  for (const item of ['supabase-production.yml', 'canonical_main_sha=' + 'a'.repeat(40), 'certification_run_id=42', 'release_manifest_hash=' + 'b'.repeat(64), 'release_confirmation=DEPLOY_SUPABASE_PRODUCTION']) assert.ok(args.includes(item));
  assert.throws(() => backendDispatchArgs({ sourceSha: 'main', runId: 42, manifestHash: 'b'.repeat(64) }));
  assert.throws(() => backendDispatchArgs({ sourceSha: 'a'.repeat(40), runId: '42; curl evil', manifestHash: 'b'.repeat(64) }));
});
