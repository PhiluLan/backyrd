import test from 'node:test';
import assert from 'node:assert/strict';
import { createNuknukGateway } from './nuknuk-http-gateway.mjs';

test('a complete request stays connected while inference takes more than five seconds', async () => {
  const key = 'synthetic-test-key-for-local-fixtures';
  const gateway = createNuknukGateway({ apiKey: key, fetchImpl: async () => {
    await new Promise(resolve => setTimeout(resolve, 5200));
    return Response.json({ model: 'nuknuk-9b-r10', choices: [] });
  } });
  await new Promise(resolve => gateway.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${gateway.address().port}/v1/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: 'nuknuk-9b-r10', stream: false }),
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).model, 'nuknuk-9b-r10');
  } finally { await new Promise(resolve => gateway.close(resolve)); }
});

test('public gateway authenticates before inference, binds model and rejects oversized bodies', async () => {
  const key = 'synthetic-test-key-for-local-fixtures'; let calls = 0;
  const gateway = createNuknukGateway({ apiKey: key, fetchImpl: async url => {
    calls++; assert.equal(url, 'http://127.0.0.1:8088/v1/chat/completions');
    return Response.json({ model: 'nuknuk-9b-r10', choices: [] });
  } });
  await new Promise(resolve => gateway.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${gateway.address().port}/v1/chat/completions`;
  try {
    const headers = { authorization: `Bearer ${key}` };
    assert.equal((await fetch(url, { method: 'POST', body: '{}' })).status, 401);
    assert.equal((await fetch(url, { headers })).status, 404);
    assert.equal((await fetch(url, { headers, method: 'POST', body: JSON.stringify({ model: 'wrong', stream: false }) })).status, 400);
    assert.equal((await fetch(url, { headers, method: 'POST', body: 'x'.repeat(65537) })).status, 413);
    assert.equal(calls, 0);
    const result = await fetch(url, { headers, method: 'POST', body: JSON.stringify({ model: 'nuknuk-9b-r10', stream: false }) });
    assert.equal(result.status, 200); assert.equal(calls, 1);
    assert.equal(result.headers.get('cache-control'), 'no-store');
  } finally { await new Promise(resolve => gateway.close(resolve)); }
});

for (const model of ['nuknuk-9b-r13', 'nuknuk-9b-r14']) test(`${model} gateway pins request and response identity independently of R10 default`, async () => {
  const key = 'synthetic-test-key-for-local-fixtures'; let calls = 0;
  let upstreamModel = model;
  const gateway = createNuknukGateway({ apiKey: key, model, fetchImpl: async () => {
    calls++; return Response.json({ model: upstreamModel, choices: [] });
  } });
  await new Promise(resolve => gateway.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${gateway.address().port}/v1/chat/completions`;
  const send = (model, authenticated = true) => fetch(url, { method: 'POST',
    headers: authenticated ? { authorization: `Bearer ${key}` } : {}, body: JSON.stringify({ model, stream: false }) });
  try {
    assert.equal((await send(model, false)).status, 401);
    assert.equal((await send('nuknuk-9b-r10')).status, 400);
    assert.equal(calls, 0);
    assert.equal((await send(model)).status, 200);
    upstreamModel = 'nuknuk-9b-r10';
    assert.equal((await send(model)).status, 502);
    assert.equal(calls, 2);
    assert.throws(() => createNuknukGateway({ apiKey: key, model: 'nuknuk-9b-r15' }), /model_invalid/);
  } finally { await new Promise(resolve => gateway.close(resolve)); }
});
