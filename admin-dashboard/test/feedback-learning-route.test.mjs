import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { draftUnderstandingDataset } from '../../scripts/decision-diagnostics/nuknuk-understanding-cases.mjs';
const path = new URL('../app/api/feedback/learning-review/route.ts', import.meta.url);
let source = await readFile(path, 'utf8');
const authModule = `data:text/javascript;base64,${Buffer.from('export async function authorizeAdminRequest(request) { return globalThis.__betaFeedbackAuthorization(request); }').toString('base64')}`;
source = source.replace("'@/lib/server/adminAuthorization'", JSON.stringify(authModule))
  .replace("'../../../../../packages/decision-vnext-core/dist/beta-feedback-learning.js'", JSON.stringify(new URL('../../packages/decision-vnext-core/dist/beta-feedback-learning.js', import.meta.url).href));
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const { POST } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const approved = draftUnderstandingDataset().cases[0];
function body() { return { id: '23000000-0000-4000-8000-000000000001', revision: 0, disposition: 'approved', note: ' Reviewed meaning and privacy ',
  package: { query: approved.content.query, reference: approved.content.reference, target: approved.content.target,
    scenario_group: approved.scenarioGroup, semantics_reviewed: true, privacy_reviewed: true } }; }
const request = value => new Request('https://admin.invalid/api/feedback/learning-review', { method: 'POST', body: JSON.stringify(value) });
test('authorization runs before parsing feedback or invoking privileged review', async () => {
  for (const status of [401, 403]) {
    globalThis.__betaFeedbackAuthorization = async () => ({ ok: false, status, error: 'denied' });
    const response = await POST({ async text() { throw Error('must not read unauthenticated body'); } });
    assert.equal(response.status, status); assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});
test('approved targets are schema-validated before RPC, while drafts remain unapproved', async () => {
  const calls = [];
  globalThis.__betaFeedbackAuthorization = async () => ({ ok: true, client: { async rpc(name, args) { calls.push({ name, args }); return { data: 1, error: null }; } } });
  assert.equal((await POST(request({ ...body(), package: { ...body().package, target: {} } }))).status, 422);
  assert.equal(calls.length, 0);
  assert.equal((await POST(request(body()))).status, 200);
  assert.equal(calls[0].name, 'admin_review_product_feedback_learning_v1');
  assert.equal(calls[0].args.p_expected_revision, 0);
  assert.equal(calls[0].args.p_note, 'Reviewed meaning and privacy');
  assert.equal((await POST(request({ ...body(), disposition: 'pending', package: { target: {} } }))).status, 200);
  assert.equal(calls[1].args.p_disposition, 'pending');
});
test('conflicts and oversized or invalid requests never report success', async () => {
  let calls = 0;
  globalThis.__betaFeedbackAuthorization = async () => ({ ok: true, client: { async rpc() { calls++; return { error: { code: '40001' } }; } } });
  assert.equal((await POST(request(body()))).status, 409);
  assert.equal((await POST(request({ ...body(), revision: -1 }))).status, 422);
  assert.equal((await POST(new Request('https://admin.invalid', { method: 'POST', body: 'x'.repeat(70001) }))).status, 413);
  assert.equal(calls, 1);
});
