import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
const mod = { exports: {} };
new Function('exports', ts.transpileModule(fs.readFileSync(new URL('../lib/decision/foregroundRequest.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(mod.exports);
const { runForegroundDecisionRequest: run, readPendingDecisionResult: readResult, createPendingDecisionRequests } = mod.exports;
function lifecycle() {
  const listeners = new Set();
  return { currentState: 'active', addEventListener(_, listener) { listeners.add(listener); return { remove: () => listeners.delete(listener) }; },
    change(state) { this.currentState = state; for (const listener of listeners) listener(state); }, get listeners() { return listeners.size; } };
}
const transport = new Error('transport');
const isTransportFailure = error => error === transport;
test('short app switch keeps a successful in-flight result without another request', async () => {
  const app = lifecycle(); let complete; let calls = 0;
  const result = run({ lifecycle: app, isTransportFailure, execute: () => { calls++; return new Promise(resolve => { complete = resolve; }); } });
  app.change('inactive'); app.change('background'); complete('original'); app.change('active');
  assert.equal(await result, 'original'); assert.equal(calls, 1); assert.equal(app.listeners, 0);
});
test('suspended transport reads the existing result after foreground without another evaluation', async () => {
  const app = lifecycle(); let fail; let evaluations = 0; let reads = 0;
  const result = run({ lifecycle: app, isTransportFailure,
    execute: () => { evaluations++; return new Promise((_, reject) => { fail = reject; }); },
    recover: async () => { reads++; return 'original-result'; },
  });
  app.change('background'); fail(transport); await Promise.resolve();
  assert.equal(reads, 0); app.change('active');
  assert.equal(await result, 'original-result'); assert.equal(evaluations, 1); assert.equal(reads, 1); assert.equal(app.listeners, 0);
});
test('foreground network errors and server failures never cause automatic retries', async () => {
  for (const background of [false, true]) {
    const app = lifecycle(); let calls = 0;
    await assert.rejects(run({ lifecycle: app, isTransportFailure, execute: async () => {
      calls++; if (background) app.change('background'); throw background ? new Error('server') : transport;
    } }));
    assert.equal(calls, 1); assert.equal(app.listeners, 0);
  }
});
test('multiple App switches and transient result-read failures never restart the model request', async () => {
  const app = lifecycle(); let evaluations = 0; let reads = 0;
  const result = run({ lifecycle: app, isTransportFailure,
    execute: async () => { evaluations++; app.change('background'); app.change('active'); throw transport; },
    recover: context => readResult({ ...context, pauseMs: 0, isTransportFailure, read: async () => {
      reads++;
      if (reads === 1) throw transport;
      if (reads === 2) return { pending: true };
      if (reads === 3) { app.change('background'); setTimeout(() => app.change('active'), 5); throw transport; }
      return { pending: false, value: 'same-durable-result' };
    } }),
  });
  assert.equal(await result, 'same-durable-result'); assert.equal(evaluations, 1); assert.equal(reads, 4); assert.equal(app.listeners, 0);
});
test('result polling is bounded, semantic failures stop, and background waits expire', async () => {
  let reads = 0;
  await assert.rejects(readResult({read:async()=>{reads++;throw transport;},pauseMs:0,waitForForeground:async()=>{},remainingMs:()=>1000,isTransportFailure}), /recovery_unavailable/);
  assert.equal(reads,10); reads=0;
  await assert.rejects(readResult({read:async()=>{reads++;throw Error('server');},pauseMs:0,waitForForeground:async()=>{},remainingMs:()=>1000,isTransportFailure}), /server/);
  assert.equal(reads,1);
  const app=lifecycle();
  await assert.rejects(run({ lifecycle:app,isTransportFailure,resumeWindowMs:10,execute:async()=>{app.change('background');throw transport;},recover:async()=>{throw Error('must not run');} }));
  assert.equal(app.listeners,0);
});
test('duplicate consumers share pending work, accounts stay separate, settled entries are removed', async () => {
  const pending = createPendingDecisionRequests(); let complete; let calls = 0;
  const execute = () => { calls++; return new Promise(resolve => { complete = resolve; }); };
  const one = pending('account-a:request', execute); const two = pending('account-a:request', execute);
  assert.equal(one, two); await Promise.resolve(); complete('result');
  assert.equal(await two, 'result'); assert.equal(calls, 1);
  assert.equal(await pending('account-b:request', async () => 'other'), 'other');
  assert.equal(await pending('account-a:request', async () => 'new'), 'new');
});

function loadClient(app) {
  const output = { exports: {} };
  class Unavailable extends Error { constructor(code) { super(code); this.code = code; } }
  new Function('exports', 'require', ts.transpileModule(fs.readFileSync(new URL('../lib/decision/productDecision.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText)(output.exports, name => {
    if (name === 'react-native') return { AppState: app, Platform: { OS: 'ios' } };
    if (name === './foregroundRequest') return mod.exports;
    if (name === './productDecisionRelease.generated') return { DECISION_PRODUCT_RELEASE_BINDING: { transportFunction: 'decision-v13' } };
    if (name === '@backyrd/product-decision-contract') return {
      executeDecisionProductSingleRoute: ({ invoke }) => invoke(), DecisionProductUnavailableError: Unavailable,
      decisionProductInputFailure: () => null,
    };
    throw new Error('unexpected import ' + name);
  });
  return output.exports.invokeDecisionProduct;
}
test('native integration resumes the exact request with a fresh token after a short switch', async () => {
  const app = lifecycle(); const invoke = loadClient(app); const request = { requestId: 'same', idempotencyKey: 'same' };
  const seen = []; let tokenReads = 0;
  const supabase = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'a' }, access_token: 'token-' + ++tokenReads } }, error: null }) },
    functions: { invoke: async (_, options) => {
      seen.push(options); if (seen.length === 1) {
        app.change('background'); app.change('active'); return { error: { name: 'FunctionsFetchError' }, data: null };
      }
      return { error: null, data: { result: 'original' } };
    } },
  };
  assert.deepEqual(await invoke({ supabase, request }), { result: 'original' });
  assert.equal(seen.length, 2); assert.equal(seen[0].body, request); assert.equal(seen[1].body, request);
  assert.equal(seen[0].headers.Authorization, 'Bearer token-1'); assert.equal(seen[1].headers.Authorization, 'Bearer token-2');
  assert.equal(seen[0].headers['x-backyrd-decision-result'],undefined); assert.equal(seen[1].headers['x-backyrd-decision-result'],'1');
});
test('native resume never sends the old request under a different logged-in account', async () => {
  const app = lifecycle(); const invoke = loadClient(app); let calls = 0; let account = 'a';
  const supabase = {
    auth: { getSession: async () => ({ data: { session: { user: { id: account }, access_token: 'token' } }, error: null }) },
    functions: { invoke: async () => { calls++; account = 'b'; app.change('background'); app.change('active'); return { error: { name: 'FunctionsFetchError' }, data: null }; } },
  };
  await assert.rejects(invoke({ supabase, request: { requestId: 'old' } }), /decision_session_not_available/);
  assert.equal(calls, 1); assert.equal(app.listeners, 0);
});
