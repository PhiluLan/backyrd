#!/usr/bin/env node

import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, relative } from "node:path";
import { createServer } from "node:net";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

export async function prepareEdgeBundleHarness(bundle, output) {
  const source = resolve(bundle), root = resolve(output);
  if (root === source || !relative(source, root).startsWith('..') || !relative(root, source).startsWith('..')) throw Error('edge_harness_must_be_separate');
  if (existsSync(root)) throw Error('edge_harness_output_must_be_new');
  const sockets = [];
  try {
    for (let i = 0; i < 3; i++) {
      const server = createServer();
      await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
      sockets.push(server);
    }
    const [api, database, shadow] = sockets.map(server => server.address().port);
    cpSync(source, root, { recursive: true, filter: path => !/^(?:supabase\/migrations|mobile-update)(?:\/|$)/.test(relative(source, path)) });
    mkdirSync(resolve(root, 'supabase/migrations'), { recursive: true });
    const config = readFileSync(resolve(source, 'supabase/config.toml'), 'utf8');
    if (!/^project_id\s*=\s*"[^"]+"/m.test(config) || /^\[(?:api|db)\]/m.test(config)) throw Error('edge_harness_minimal_config_required');
    writeFileSync(resolve(root, 'supabase/config.toml'), config.replace(/^project_id\s*=\s*"[^"]+"/m,
      `project_id = "edge-${randomUUID().slice(0, 8)}"`) + `\n[api]\nport = ${api}\n\n[db]\nport = ${database}\nshadow_port = ${shadow}\n`);
    return { api, database, shadow };
  } finally {
    await Promise.all(sockets.map(server => new Promise(done => server.close(done))));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const index = process.argv.indexOf('--output'), bundle = process.argv.indexOf('--bundle');
  if (index < 0 || bundle < 0 || !process.argv[index + 1] || !process.argv[bundle + 1]) throw Error('edge_harness_paths_required');
  process.stdout.write(`${JSON.stringify(await prepareEdgeBundleHarness(process.argv[bundle + 1], process.argv[index + 1]))}\n`);
}
