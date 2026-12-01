import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export function createNuknukGateway({ apiKey, model = 'nuknuk-9b-r10', fetchImpl = fetch }) {
  if (typeof apiKey !== 'string' || apiKey.trim().length < 20) throw Error('nuknuk_gateway_key_invalid');
  if (!['nuknuk-9b-r10', 'nuknuk-9b-r13', 'nuknuk-9b-r14'].includes(model)) throw Error('nuknuk_gateway_model_invalid');
  const expected = Buffer.from(`Bearer ${apiKey}`);
  return createServer(async (request, response) => {
    response.setHeader('cache-control', 'no-store');
    const token = Buffer.from(request.headers.authorization ?? '');
    if (token.length !== expected.length || !timingSafeEqual(token, expected)) return response.writeHead(401).end();
    if (request.method !== 'POST' || request.url !== '/v1/chat/completions') return response.writeHead(404).end();
    request.setTimeout(5000, () => request.destroy());
    try {
      const chunks = [];
      let length = 0;
      for await (const chunk of request) {
        length += chunk.length;
        if (length > 65536) return response.writeHead(413).end();
        chunks.push(chunk);
      }
      // The five-second limit protects body upload, not model generation.
      request.setTimeout(0);
      const input = JSON.parse(Buffer.concat(chunks).toString());
      if (input.model !== model || input.stream !== false) return response.writeHead(400).end();
      const upstream = await fetchImpl('http://127.0.0.1:8088/v1/chat/completions', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input), signal: AbortSignal.timeout(29000),
      });
      if (!upstream.ok) return response.writeHead(upstream.status === 503 ? 503 : 502).end();
      const result = await upstream.json();
      if (result.model !== model) return response.writeHead(502).end();
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
    } catch {
      response.writeHead(502).end();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createNuknukGateway({ apiKey: process.env.BACKYRD_NUKNUK_API_KEY, model: process.env.BACKYRD_NUKNUK_MODEL }).listen(8092, '127.0.0.1');
}
