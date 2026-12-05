#!/usr/bin/env node
import { isDeepStrictEqual as equal } from 'node:util';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadDeploymentProof, api, gh, REPO } from './release-proof-client.mjs';
import { verifyCertificationRun } from './verify-certification-run.mjs';
import { verifyReleaseReceipt } from './verify-release-receipt.mjs';
import { BOUNDED_SQL_SCOPE, BOUNDED_SQL_RECEIPT } from '../deployment/bounded-sql-release.mjs';

export function completeSqlRelease({ authority, state, proof, manifest }) {
  const scope = authority.boundedDeliveryScope;
  if (scope?.contractVersion !== BOUNDED_SQL_SCOPE || !/^[a-z][a-z0-9-]{2,60}$/.test(scope.id ?? '') || !scope.previousCodeOnlyScope || authority.codeOnlyDeliveryScope) throw Error('release_record_active_sql_scope_required');
  if (!equal(scope, proof.plan.isolatedResearchScope) || !equal(scope.migrations, proof.audit.appliedMigrations) || !equal([...scope.functions].sort(), [...proof.audit.deployFunctions].sort())) throw Error('release_record_scope_changed');
  if (!proof.certification || proof.certification.manifestHash !== manifest.manifestHash) throw Error('release_record_certification_unbound');
  const receipt = {
    schemaVersion: BOUNDED_SQL_RECEIPT, status: 'APPLIED_AND_VERIFIED',
    sourceSha: proof.sourceSha, deploymentRunId: proof.runId,
    certificationRunId: proof.certification.certificationRunId,
    manifestHash: manifest.manifestHash, auditHash: proof.audit.auditHash, planHash: proof.audit.planHash,
    migrations: scope.migrations, functions: scope.functions,
  };
  verifyReleaseReceipt({ receipt, audit: proof.audit, manifest, deployment: proof.deployment, repository: REPO });
  const nextAuthority = structuredClone(authority), nextState = structuredClone(state);
  const name = scope.id.split('-').map(part => part[0].toUpperCase() + part.slice(1)).join('');
  const key = name[0].toLowerCase() + name.slice(1) + 'Release';
  for (const key of [`completed${name}DeliveryScope`, `completed${name}MigrationScope`]) if (nextAuthority[key]) throw Error('release_record_archive_exists');
  if (nextAuthority[key] || nextState.supabase[key]) throw Error('release_record_receipt_exists');
  nextAuthority[`completed${name}DeliveryScope`] = nextAuthority.boundedDeliveryScope;
  nextAuthority[`completed${name}MigrationScope`] = nextAuthority.additiveProductMigrationScope;
  delete nextAuthority.boundedDeliveryScope;
  delete nextAuthority.additiveProductMigrationScope;
  nextAuthority.codeOnlyDeliveryScope = structuredClone(scope.previousCodeOnlyScope);
  nextAuthority[key] = receipt;
  nextState.supabase[key] = structuredClone(receipt);
  return { authority: nextAuthority, state: nextState, receipt };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let temp;
  try {
    const args = Object.fromEntries(process.argv.slice(2).flatMap((key, i, all) => key.startsWith('--') ? [[key.slice(2), all[i + 1]]] : []));
    const proof = downloadDeploymentProof(args['backend-run']);
    if (!proof.certification) throw Error('release_record_requires_certification_identity_from_deployment');
    const certRun = proof.certification.certificationRunId;
    verifyCertificationRun({ run: api(`actions/runs/${certRun}`), jobs: api(`actions/runs/${certRun}/jobs?per_page=100`).jobs, repository: REPO, sourceSha: proof.sourceSha, canonicalManualSource: true });
    temp = mkdtempSync(join(tmpdir(), 'backyrd-record-'));
    gh(['run', 'download', String(certRun), '--repo', REPO, '--name', `backyrd-product-release-${proof.sourceSha}`, '--dir', temp]);
    const manifest = JSON.parse(readFileSync(join(temp, 'release-manifest.json')));
    const authority = JSON.parse(readFileSync('delivery/product-authority-v1.json')), state = JSON.parse(readFileSync('delivery/production-state.json'));
    const result = completeSqlRelease({ authority, state, proof, manifest });
    if (args.write === 'YES') {
      writeFileSync('delivery/product-authority-v1.json', JSON.stringify(result.authority, null, 2) + '\n');
      writeFileSync('delivery/production-state.json', JSON.stringify(result.state, null, 2) + '\n');
    }
    console.log(JSON.stringify({ status: args.write === 'YES' ? 'VERIFIED_RECEIPT_WRITTEN_REVIEW_REQUIRED' : 'VERIFIED_NOT_WRITTEN', receipt: result.receipt }));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { if (temp) rmSync(temp, { recursive: true, force: true }); }
}
