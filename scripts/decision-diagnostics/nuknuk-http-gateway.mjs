import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

/** One shared model/cache, one active request and a bounded FIFO waiting slot. */
function admission(maxQueued, waitMs) {
  let active = false;
  const queue = [];
  function release() {
    const next = queue.shift();
    if (!next) { active = false; return; }
    next.cleanup();
    next.resolve(release);
  }
  return signal => {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (!active) { active = true; return Promise.resolve(release); }
    if (queue.length >= maxQueued) return Promise.reject(Error('MODEL_BUSY'));
    return new Promise((resolve, reject) => {
      const entry = { resolve, cleanup() { clearTimeout(timer); signal.removeEventListener('abort', abort); } };
      function remove(error) {
        const index = queue.indexOf(entry);
        if (index < 0) return;
        queue.splice(index, 1); entry.cleanup(); reject(error);
      }
      const abort = () => remove(signal.reason);
      const timer = setTimeout(() => remove(Error('MODEL_BUSY')), waitMs);
      signal.addEventListener('abort', abort, { once: true });
      queue.push(entry);
    });
  };
}

export function createNuknukGateway({ apiKey, model = 'nuknuk-9b-r10', fetchImpl = fetch,
  maxQueued = 1, maxQueueWaitMs = 12_000, requestBudgetMs = 25_000 }) {
  if (typeof apiKey !== 'string' || apiKey.trim().length < 20) throw Error('nuknuk_gateway_key_invalid');
  if (!['nuknuk-9b-r10', 'nuknuk-9b-r13', 'nuknuk-9b-r14'].includes(model)) throw Error('nuknuk_gateway_model_invalid');
  if (!Number.isInteger(maxQueued) || maxQueued < 0 || maxQueued > 2
    || !Number.isInteger(maxQueueWaitMs) || maxQueueWaitMs < 1 || maxQueueWaitMs > 12_000
    || !Number.isInteger(requestBudgetMs) || requestBudgetMs < 1 || requestBudgetMs > 25_000) throw Error('nuknuk_gateway_budget_invalid');
  const expected = Buffer.from(`Bearer ${apiKey}`);
  const acquire = admission(maxQueued, maxQueueWaitMs);
  const server = createServer(async (request, response) => {
    response.setHeader('cache-control', 'no-store');
    const token = Buffer.from(request.headers.authorization ?? '');
    if (token.length !== expected.length || !timingSafeEqual(token, expected)) return response.writeHead(401).end();
    if (request.method !== 'POST' || request.url !== '/v1/chat/completions') return response.writeHead(404).end();
    const caller = new AbortController();
    const disconnected = () => { if (!response.writableEnded) caller.abort(Error('CLIENT_DISCONNECTED')); };
    response.once('close', disconnected);
    request.once('aborted', disconnected);
    const arrived = performance.now();
    const uploadTimer = setTimeout(() => request.destroy(), 5000);
    let release;
    const reply = (status, code) => {
      if (response.destroyed) return;
      if (code === 'MODEL_BUSY') response.setHeader('retry-after', '2');
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { code } }));
    };
    try {
      const chunks = [];
      let length = 0;
      for await (const chunk of request) {
        length += chunk.length;
        if (length > 65536) return reply(413, 'BODY_TOO_LARGE');
        chunks.push(chunk);
      }
      clearTimeout(uploadTimer);
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString()); } catch { return reply(400, 'INVALID_JSON'); }
      if (input?.model !== model || input.stream !== false) return reply(400, 'INVALID_MODEL');
      release = await acquire(caller.signal);
      caller.signal.throwIfAborted();
      const queueMs = Math.round(performance.now() - arrived);
      const remaining = requestBudgetMs - queueMs;
      if (remaining <= 0) return reply(429, 'MODEL_BUSY');
      response.setHeader('x-nuknuk-queue-ms', String(queueMs));
      const upstream = await fetchImpl('http://127.0.0.1:8088/v1/chat/completions', {
        method: 'POST', headers: { 'content-type': 'application/json',
          'x-nuknuk-time-budget-ms': String(Math.min(27_000, remaining)) },
        body: JSON.stringify(input), signal: AbortSignal.any([caller.signal, AbortSignal.timeout(remaining)]),
      });
      if (!upstream.ok) {
        let error; try { error = await upstream.json(); } catch { /* Fixed public codes only. */ }
        if (upstream.status === 503 && error?.error === 'model_busy') return reply(429, 'MODEL_BUSY');
        return reply(upstream.status === 504 ? 504 : upstream.status === 503 ? 503 : 502,
          upstream.status === 504 ? 'MODEL_TIMEOUT' : 'MODEL_UNAVAILABLE');
      }
      const result = await upstream.json();
      if (result.model !== model) return reply(502, 'MODEL_IDENTITY_INVALID');
      const inferenceMs = result.timing?.inference_ms;
      if (Number.isFinite(inferenceMs) && inferenceMs >= 0) response.setHeader('x-nuknuk-inference-ms', String(Math.round(inferenceMs)));
      if (!response.destroyed) response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
    } catch (error) {
      if (error?.message === 'MODEL_BUSY') reply(429, 'MODEL_BUSY');
      else if (!caller.signal.aborted) reply(error?.name === 'TimeoutError' ? 504 : 502,
        error?.name === 'TimeoutError' ? 'MODEL_TIMEOUT' : 'MODEL_UNAVAILABLE');
    } finally {
      clearTimeout(uploadTimer);
      release?.();
      response.removeListener('close', disconnected);
      request.removeListener('aborted', disconnected);
    }
  });
  server.maxConnections = 64;
  server.headersTimeout = 5000;
  server.requestTimeout = 6000; // Receiving the request, not generating its response.
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createNuknukGateway({ apiKey: process.env.BACKYRD_NUKNUK_API_KEY, model: process.env.BACKYRD_NUKNUK_MODEL }).listen(8092, '127.0.0.1');
}
