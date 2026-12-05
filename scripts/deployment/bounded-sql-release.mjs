import { createHash } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';
export const BOUNDED_SQL_SCOPE='backyrd.bounded-sql-delivery-scope@1';
export const BOUNDED_SQL_RECEIPT='backyrd.bounded-sql-release@1';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const HASH=/^[a-f0-9]{64}$/, SHA=/^[a-f0-9]{40}$/;
const fail=(value,code)=>{if(!value)throw Error(code);};
export function boundedSqlApplied(state,read,isAncestor){
 const receipts=Object.values(state?.supabase??{}).filter(row=>row?.schemaVersion===BOUNDED_SQL_RECEIPT);
 const seen=new Set();
 for(const receipt of receipts){
  fail(receipt.status==='APPLIED_AND_VERIFIED'&&SHA.test(receipt.sourceSha??'')&&isAncestor(receipt.sourceSha)&&HASH.test(receipt.manifestHash??'')&&HASH.test(receipt.auditHash??'')&&Number.isSafeInteger(receipt.deploymentRunId)&&receipt.deploymentRunId>0&&Number.isSafeInteger(receipt.certificationRunId)&&receipt.certificationRunId>0,'bounded_sql_receipt_invalid');
  fail(Array.isArray(receipt.migrations)&&receipt.migrations.length>0,'bounded_sql_receipt_empty');
  for(const row of receipt.migrations){fail(!seen.has(row.path)&&HASH.test(row.sha256??'')&&hash(read(row.path))===row.sha256,'bounded_sql_applied_bytes_invalid');seen.add(row.path);}
 }
 return receipts.flatMap(row=>row.migrations);
}
export function scopeBoundedSql({pending,scope,baseSha,deployFunctions,authDeploy,retiredFunctions=[],expectedDeferred,knownRestore,read,functions}){
 fail(scope?.contractVersion===BOUNDED_SQL_SCOPE&&scope.executionAuthorized===false&&scope.projectRef==='hjgcrrzfjchzqoegcywn'&&scope.baseSha===baseSha,'bounded_sql_scope_invalid');
 fail(!authDeploy&&retiredFunctions.length===0,'bounded_sql_auth_or_retirement_denied');
 fail(Array.isArray(scope.migrations)&&scope.migrations.length>0&&scope.migrations.length<=8&&new Set(scope.migrations.map(row=>row.path)).size===scope.migrations.length,'bounded_sql_migration_set_invalid');
 fail(equal(scope.deferredMigrations,expectedDeferred),'bounded_sql_deferred_set_invalid');
 const canonical=rows=>[...rows].map(({path,sha256})=>({path,sha256})).sort((a,b)=>a.path.localeCompare(b.path));
 fail(equal(canonical(pending),canonical([...scope.migrations,...expectedDeferred])),'bounded_sql_pending_scope_changed');
 fail(Array.isArray(scope.functions)&&new Set(scope.functions).size===scope.functions.length&&scope.functions.every(slug=>['decision-v13','decision-admin-diagnostic'].includes(slug))&&equal([...deployFunctions].sort(),[...scope.functions].sort()),'bounded_sql_functions_unbound');
 const selected=functions.filter(row=>deployFunctions.includes(row.slug));
 fail(selected.length===deployFunctions.length&&selected.every(row=>row.verifyJwt===true)&&equal(selected.map(({slug,sourceSetHash})=>({slug,sourceSetHash})).sort((a,b)=>a.slug.localeCompare(b.slug)),[...(scope.functionSourceBindings??[])].sort((a,b)=>a.slug.localeCompare(b.slug))),'bounded_sql_function_bytes_changed');
 fail(Number.isSafeInteger(scope.backupRunId)&&scope.backupRunId>0&&knownRestore===true,'bounded_sql_recovery_unverified');
 for(const row of scope.migrations)fail(/^supabase\/migrations\/\d{14}_[a-z0-9_]+\.sql$/.test(row.path??'')&&HASH.test(row.sha256??'')&&hash(read(row.path))===row.sha256,'bounded_sql_migration_bytes_changed');
 const evidence=scope.databaseEvidence;
 fail(/^delivery\/database-releases\/[a-z0-9-]+\.json$/.test(evidence?.path??'')&&HASH.test(evidence?.sha256??'')&&hash(read(evidence.path))===evidence.sha256,'bounded_sql_database_evidence_unbound');
 const record=JSON.parse(read(evidence.path));
 fail(record.schemaVersion==='backyrd-database-evidence-v1'&&record.kind==='release'&&equal(canonical(record.migrations),canonical(scope.migrations))&&HASH.test(record.fingerprints?.publicAclSha256??'')&&HASH.test(record.fingerprints?.applicationSchemaSha256??'')&&Array.isArray(record.tests)&&record.tests.length>0,'bounded_sql_database_evidence_invalid');
 const tests=record.tests.map(row=>{fail(/^supabase\/tests\/[a-z0-9_/-]+\.sql$/.test(row.path??'')&&HASH.test(row.sha256??'')&&hash(read(row.path))===row.sha256,'bounded_sql_database_test_changed');return read(row.path).toString();}).join('\n');
 fail(/^--\s*backyrd:authorization-positive\s*$/im.test(tests)&&/^--\s*backyrd:authorization-negative\s*$/im.test(tests),'bounded_sql_allow_and_deny_tests_required');
 return {pendingMigrations:scope.migrations,deferredMigrations:expectedDeferred,isolatedResearchScope:scope,isolatedVoltaScope:null};
}
export function boundedSqlRecovery(plan,additive,migrations,knownRestore){
 const scope=plan.isolatedResearchScope;
 return scope?.contractVersion===BOUNDED_SQL_SCOPE&&scope.executionAuthorized===false&&knownRestore===true&&equal(scope.migrations,migrations)
  &&!plan.authDeploy&&!plan.authConfig?.deploy&&additive?.restoreDrillStatus==='ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS'
  &&equal(additive.restoreDrillReceipt,scope.restoreDrill)&&equal(additive.migrations,migrations);
}
