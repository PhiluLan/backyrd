import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { scopeBoundedSql, boundedSqlApplied, boundedSqlRecovery, BOUNDED_SQL_SCOPE, BOUNDED_SQL_RECEIPT } from './bounded-sql-release.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex'), sourceSha='a'.repeat(40), baseSha='b'.repeat(40);
function fixture(){
 const migration='supabase/migrations/20261206000000_fixture.sql',sql='select 1;',path='delivery/database-releases/fixture.json',testPath='supabase/tests/fixture.sql',testSql='-- backyrd:authorization-positive\nselect allowed;\n-- backyrd:authorization-negative\nselect denied;';
 const migrations=[{path:migration,sha256:hash(sql)}],deferred=[{path:'supabase/migrations/booking.sql',sha256:'c'.repeat(64)}];
 const record={schemaVersion:'backyrd-database-evidence-v1',kind:'release',migrations,tests:[{path:testPath,sha256:hash(testSql)}],fingerprints:{publicAclSha256:'c'.repeat(64),applicationSchemaSha256:'d'.repeat(64)}};
 const files={[migration]:sql,[testPath]:testSql,[path]:JSON.stringify(record)};
 const scope={contractVersion:BOUNDED_SQL_SCOPE,executionAuthorized:false,projectRef:'hjgcrrzfjchzqoegcywn',baseSha,migrations,deferredMigrations:deferred,functions:['decision-v13'],functionSourceBindings:[{slug:'decision-v13',sourceSetHash:'e'.repeat(64)}],backupRunId:123,databaseEvidence:{path,sha256:hash(files[path])}};
 return {scope,pending:[...migrations,...deferred],baseSha,deployFunctions:['decision-v13'],authDeploy:false,expectedDeferred:deferred,knownRestore:true,read:path=>Buffer.from(files[path]),functions:[{slug:'decision-v13',verifyJwt:true,sourceSetHash:'e'.repeat(64)}],files,record};
}
test('one generic reviewed scope binds SQL, actual test bytes, fingerprints and private Function sources',()=>{const f=fixture();assert.deepEqual(scopeBoundedSql(f).pendingMigrations,f.scope.migrations);});
for(const [name,mutate] of [
 ['auth',f=>f.authDeploy=true],['retirement',f=>f.retiredFunctions=['old']],['recovery',f=>f.knownRestore=false],
 ['extra SQL',f=>f.pending.push({path:'extra',sha256:'a'.repeat(64)})],['wrong source',f=>f.functions[0].sourceSetHash='f'.repeat(64)],
 ['public function',f=>f.scope.functions=['content-media']],['JWT disabled',f=>f.functions[0].verifyJwt=false],
 ['extra Booking',f=>f.scope.deferredMigrations=[]],['mutated SQL',f=>f.files[f.scope.migrations[0].path]='select changed;'],
 ['mutated test',f=>f.files[f.record.tests[0].path]='select changed;'],['unbound evidence',f=>f.files[f.scope.databaseEvidence.path]+=' '],
 ['duplicate migration',f=>f.scope.migrations.push(f.scope.migrations[0])],['execution grant',f=>f.scope.executionAuthorized=true],
 ['wrong baseline',f=>f.baseSha='c'.repeat(40)],['missing backup',f=>f.scope.backupRunId=0],
])test('rejects '+name,()=>{const f=fixture();mutate(f);assert.throws(()=>scopeBoundedSql(f));});
test('both allowed and denied authorization cases are mandatory',()=>{const f=fixture();const path=f.record.tests[0].path;f.files[path]='-- backyrd:authorization-positive\nselect 1;';f.record.tests[0].sha256=hash(f.files[path]);f.files[f.scope.databaseEvidence.path]=JSON.stringify(f.record);f.scope.databaseEvidence.sha256=hash(f.files[f.scope.databaseEvidence.path]);assert.throws(()=>scopeBoundedSql(f),/allow_and_deny/);});
test('applied receipt excludes only exact immutable observed SQL on reviewed ancestry',()=>{
 const f=fixture(),receipt={schemaVersion:BOUNDED_SQL_RECEIPT,status:'APPLIED_AND_VERIFIED',sourceSha,manifestHash:'a'.repeat(64),auditHash:'b'.repeat(64),deploymentRunId:123,certificationRunId:124,migrations:f.scope.migrations};
 const state={supabase:{fixtureRelease:receipt}};assert.deepEqual(boundedSqlApplied(state,f.read,()=>true),receipt.migrations);assert.throws(()=>boundedSqlApplied(state,f.read,()=>false));f.files[f.scope.migrations[0].path]+=' changed';assert.throws(()=>boundedSqlApplied(state,f.read,()=>true));
});
test('generic SQL does not turn restore evidence into an Auth or wider SQL grant',()=>{const f=fixture();f.scope.restoreDrill={runId:123};const plan={isolatedResearchScope:f.scope,authDeploy:false};const additive={restoreDrillStatus:'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS',restoreDrillReceipt:f.scope.restoreDrill,migrations:f.scope.migrations};assert.equal(boundedSqlRecovery(plan,additive,f.scope.migrations,true),true);assert.equal(boundedSqlRecovery({...plan,authDeploy:true},additive,f.scope.migrations,true),false);assert.equal(boundedSqlRecovery(plan,additive,[],true),false);});
