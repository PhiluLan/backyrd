#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual as equal } from 'node:util';
import { classifyReleaseReceiptChange } from './release-receipt-change.mjs';
import { verifyCertificationRun } from './verify-certification-run.mjs';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function verifyReleaseReceipt({ receipt, audit, manifest, deployment, repository }) {
  const check = (value, message) => { if (!value) throw new Error(message); };
  check(deployment.repository?.full_name === repository && deployment.event === 'workflow_dispatch' && deployment.path === '.github/workflows/supabase-production.yml' && deployment.head_branch === 'main' && deployment.status === 'completed' && deployment.conclusion === 'success', 'receipt_deployment_not_verified');
  const { auditHash, ...auditBody } = audit;
  const { manifestHash, ...manifestBody } = manifest;
  check(audit.result === 'PASS' && digest(auditBody) === auditHash && auditHash === receipt.auditHash, 'receipt_audit_mismatch');
  check(digest(manifestBody) === manifestHash && manifestHash === receipt.manifestHash, 'receipt_manifest_mismatch');
  check(audit.canonicalMainSha === receipt.sourceSha && manifest.sourceSha === receipt.sourceSha && manifest.identity?.mode === 'POST_MERGE_MAIN', 'receipt_source_mismatch');
  check(manifest.productionPlan?.planHash === audit.planHash && (!receipt.planHash || receipt.planHash === audit.planHash), 'receipt_plan_mismatch');
  check(equal(receipt.migrations ?? [], audit.appliedMigrations ?? []) && equal((receipt.functions ?? []).map(x => typeof x === 'string' ? x : x.slug).sort(), [...(audit.deployFunctions ?? [])].sort()), 'receipt_applied_scope_mismatch');
  return { status: 'PASS', sourceSha: receipt.sourceSha, auditHash };
}
export function newBoundedReceipts(before, after, authority) {
  const result = [];
  for (const [key, value] of Object.entries(before?.supabase ?? {})) {
    if (value?.schemaVersion === 'backyrd.bounded-sql-release@1' && !equal(value, after?.supabase?.[key])) throw Error('bounded_receipt_history_changed');
  }
  for (const [key, value] of Object.entries(after?.supabase ?? {})) {
    if (value?.schemaVersion !== 'backyrd.bounded-sql-release@1' || before?.supabase?.[key] !== undefined) continue;
    if (!equal(value, authority?.[key])) throw Error('bounded_receipt_pair_mismatch');
    result.push({key,...value});
  }
  return result;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let temp;
  try {
    const [baseSha, headSha, repository] = process.argv.slice(2);
    if (!/^[a-f0-9]{40}$/.test(baseSha ?? '') || !/^[a-f0-9]{40}$/.test(headSha ?? '') || !/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) throw new Error('receipt_arguments_invalid');
    const git = args => execFileSync('git', args, { encoding: 'utf8' }).trim();
    const changedFiles = git(['diff', '--name-only', `${baseSha}..${headSha}`]).split('\n').filter(Boolean);
    const change = classifyReleaseReceiptChange({ root: process.cwd(), baseSha, headSha, changedFiles });
    const readAt = (ref, path) => { try { return JSON.parse(git(['show', `${ref}:${path}`])); } catch { return null; } };
    // An applied SQL claim must be independently checked even in a mixed PR;
    // otherwise adding runtime files could evade receipt-only verification.
    const bounded = newBoundedReceipts(readAt(baseSha, 'delivery/production-state.json'), readAt(headSha, 'delivery/production-state.json'), readAt(headSha, 'delivery/product-authority-v1.json'));
    const receipts = [...new Map([...(change?.receipts ?? []), ...bounded].map(row => [row.key, row])).values()];
    if (!receipts.length) { console.log('No new applied receipt; ordinary gates apply.'); process.exit(0); }
    temp = mkdtempSync(join(tmpdir(), 'backyrd-receipt-proof-'));
    const gh = args => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 12 * 1024 * 1024 });
    const api = path => JSON.parse(gh(['api', `repos/${repository}/${path}`]));
    for (const [index, receipt] of receipts.entries()) {
      const folder = join(temp, String(index));
      const cert = api(`actions/runs/${receipt.certificationRunId}`);
      verifyCertificationRun({ run: cert, canonicalManualSource: true, jobs: api(`actions/runs/${receipt.certificationRunId}/jobs?per_page=100`).jobs, repository, sourceSha: receipt.sourceSha });
      for (const [runId, name, dir] of [[receipt.deploymentRunId, `supabase-production-${receipt.sourceSha}`, 'audit'], [receipt.certificationRunId, `backyrd-product-release-${receipt.sourceSha}`, 'cert']]) {
        gh(['run', 'download', String(runId), '--repo', repository, '--name', name, '--dir', join(folder, dir)]);
      }
      const result = verifyReleaseReceipt({ receipt, audit: JSON.parse(readFileSync(join(folder, 'audit/result.json'))), manifest: JSON.parse(readFileSync(join(folder, 'cert/release-manifest.json'))), deployment: api(`actions/runs/${receipt.deploymentRunId}`), repository });
      console.log(JSON.stringify(result));
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { if (temp) rmSync(temp, { recursive: true, force: true }); }
}
