#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scopeBoundedSql, BOUNDED_SQL_SCOPE } from '../deployment/bounded-sql-release.mjs';
import { DEFERRED_BOOKING_MIGRATIONS, hasNuknukActivityRestoreIdentity } from '../deployment/isolated-research-migration.mjs';
import { getFunctionSourceIdentity } from '../deployment/supabase-production-plan.mjs';
import { gh, REPO } from './release-proof-client.mjs';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function prepareSqlRelease({ authority, state, id, evidencePath, read, functions, backup, now = Date.now() }) {
  if (!/^[a-z][a-z0-9-]{2,60}$/.test(id ?? '') || !authority.codeOnlyDeliveryScope || authority.boundedDeliveryScope || authority.additiveProductMigrationScope) throw Error('sql_prepare_active_scope_or_id_invalid');
  const age = now - Date.parse(backup.createdAt);
  if (backup.workflowName !== 'Production Backup' || backup.status !== 'completed' || backup.conclusion !== 'success' || !Number.isFinite(age) || age < 0 || age > 86400000) throw Error('sql_prepare_fresh_successful_backup_required');
  const previousCodeOnlyScope = structuredClone(authority.codeOnlyDeliveryScope);
  const restoreDrill = Object.values(authority).find(value => hasNuknukActivityRestoreIdentity(value?.restoreDrill))?.restoreDrill;
  if (!restoreDrill) throw Error('sql_prepare_verified_restore_required');
  const evidence = JSON.parse(read(evidencePath));
  const scope = {
    ...previousCodeOnlyScope,
    contractVersion: BOUNDED_SQL_SCOPE, id, executionAuthorized: false,
    projectRef: state.projectRef, baseSha: state.supabase.shippedSourceSha,
    migrations: evidence.migrations, deferredMigrations: DEFERRED_BOOKING_MIGRATIONS,
    functions: functions.map(row => row.slug), functionSourceBindings: functions.map(({ slug, sourceSetHash }) => ({ slug, sourceSetHash })),
    backupRunId: backup.databaseId, restoreDrill,
    databaseEvidence: { path: evidencePath, sha256: hash(read(evidencePath)) },
    previousCodeOnlyScope,
  };
  scopeBoundedSql({ pending: [...scope.migrations, ...DEFERRED_BOOKING_MIGRATIONS], scope, baseSha: state.supabase.shippedSourceSha, deployFunctions: scope.functions, authDeploy: false, expectedDeferred: DEFERRED_BOOKING_MIGRATIONS, knownRestore: true, read, functions });
  const nextAuthority = structuredClone(authority), nextState = structuredClone(state);
  delete nextAuthority.codeOnlyDeliveryScope;
  nextAuthority.boundedDeliveryScope = scope;
  nextAuthority.additiveProductMigrationScope = {
    contractVersion: 'backyrd.product-v1-additive-migration-scope@1.0', projectRef: state.projectRef,
    migrations: scope.migrations, executionAuthorized: false,
    restoreDrillStatus: 'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS', guaranteedDatabaseRollback: false, restoreDrillReceipt: restoreDrill,
  };
  return { authority: nextAuthority, state: nextState, scope };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = Object.fromEntries(process.argv.slice(2).flatMap((key, i, all) => key.startsWith('--') ? [[key.slice(2), all[i + 1]]] : []));
    const root = process.cwd(), read = path => readFileSync(resolve(root, path));
    const authority = JSON.parse(read('delivery/product-authority-v1.json')), state = JSON.parse(read('delivery/production-state.json'));
    if (execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim()) throw Error('sql_prepare_commit_migration_and_tests_first');
    const functions = ['decision-admin-diagnostic', 'decision-v13'].map(slug => ({ slug, ...getFunctionSourceIdentity({ repo: root, ref: 'HEAD', slug }) }));
    const backups = JSON.parse(gh(['run', 'list', '--repo', REPO, '--workflow', 'production-backup.yml', '--branch', 'main', '--status', 'success', '--json', 'databaseId,workflowName,status,conclusion,createdAt', '--limit', '1']));
    if (!backups[0]) throw Error('sql_prepare_fresh_successful_backup_required');
    const result = prepareSqlRelease({ authority, state, id: args.id, evidencePath: args.evidence, read, functions, backup: backups[0] });
    if (args.write === 'YES') {
      writeFileSync('delivery/product-authority-v1.json', JSON.stringify(result.authority, null, 2) + '\n');
      // No applied-state entry is created before an actual deployment.
    }
    console.log(JSON.stringify({ status: args.write === 'YES' ? 'SCOPE_PREPARED_NOT_DEPLOYED' : 'VERIFIED_NOT_WRITTEN', scope: result.scope }));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
