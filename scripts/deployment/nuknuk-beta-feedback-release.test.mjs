import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ADMIN_PROFILE_SCOPE, ADMIN_PROFILE_MIGRATIONS, adminProfileAppliedReceipt, BETA_FEEDBACK_SCOPE, BETA_FEEDBACK_MIGRATIONS, BETA_FEEDBACK_FUNCTIONS, scopeBetaFeedbackMigrations, verifiedBetaFeedbackRecovery, betaFeedbackAppliedReceipt } from './nuknuk-beta-feedback-release.mjs';
import { DEFERRED_BOOKING_MIGRATIONS, SPOT_KNOWLEDGE_MIGRATION, prepareResearchMigrationWorkspace } from './isolated-research-migration.mjs';

const authority = JSON.parse(readFileSync(new URL('../../delivery/product-authority-v1.json', import.meta.url)));
// The original SQL delivery remains testable after the current release moves
// to code-only scope. These are fixture inputs, not new production authority.
const scope = {contractVersion:BETA_FEEDBACK_SCOPE,executionAuthorized:false,
  baseSha:'018fd76c3c6b76c7e558fa5e6f84c89d421f05f9',
  migrations:BETA_FEEDBACK_MIGRATIONS,deferredMigrations:DEFERRED_BOOKING_MIGRATIONS,
  functions:BETA_FEEDBACK_FUNCTIONS,backupRunId:46410037774,
  restoreDrill:{runId:43878789183,artifactId:14231428566,artifactDigest:'sha256:05df22f9723963b1cf7d0861bfed98154da461ab90405ed79a9ec1ce145323af'}};

test('applied Beta receipt recognizes only exact deployed bytes with verified source lineage',()=>{
 const state=JSON.parse(readFileSync(new URL('../../delivery/production-state.json',import.meta.url)));
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url));
 const original=state.supabase.nuknukBetaFeedbackRelease;
 assert.equal(betaFeedbackAppliedReceipt({},read,()=>true),null);
 assert.deepEqual(betaFeedbackAppliedReceipt(state,read,()=>true),original);
 for(const mutate of [
  r=>r.status='PENDING',r=>r.migrations.pop(),r=>r.migrations[0].sha256='0'.repeat(64),
  r=>r.migrations.push(DEFERRED_BOOKING_MIGRATIONS[0]),r=>r.sourceSha='invalid',
  r=>r.deploymentRunId=0,r=>r.manifestHash='invalid',
 ]){const value=structuredClone(state);mutate(value.supabase.nuknukBetaFeedbackRelease);
  assert.throws(()=>betaFeedbackAppliedReceipt(value,read,()=>true),/applied_receipt_invalid/);}
 assert.throws(()=>betaFeedbackAppliedReceipt(state,read,()=>false),/applied_receipt_invalid/);
 assert.throws(()=>betaFeedbackAppliedReceipt(state,()=>Buffer.from('changed bytes'),()=>true),/applied_receipt_invalid/);
});
const input = () => ({ scope: structuredClone(scope), baseSha: scope.baseSha, pending: [...DEFERRED_BOOKING_MIGRATIONS, ...BETA_FEEDBACK_MIGRATIONS], deployFunctions: [...BETA_FEEDBACK_FUNCTIONS], authDeploy: false });
test('production migration workspace preserves exact approved SQL and physically excludes Booking', () => {
  assert.equal(BETA_FEEDBACK_MIGRATIONS.some(m => m.path === SPOT_KNOWLEDGE_MIGRATION.path), false);
  const output = mkdtempSync(join(tmpdir(), 'beta-migration-install-'));
  const plan = { isolatedResearchScope: scope, baseSha: scope.baseSha, pendingMigrations: BETA_FEEDBACK_MIGRATIONS,
    deferredMigrations: DEFERRED_BOOKING_MIGRATIONS, deployFunctions: BETA_FEEDBACK_FUNCTIONS, authConfig: {deploy:false}, retiredFunctions:[] };
  prepareResearchMigrationWorkspace(plan, new URL('../..', import.meta.url).pathname, output);
  for (const entry of BETA_FEEDBACK_MIGRATIONS) {
    assert.equal(createHash('sha256').update(readFileSync(join(output, entry.path))).digest('hex'), entry.sha256);
  }
  for (const entry of DEFERRED_BOOKING_MIGRATIONS) assert.equal(existsSync(join(output, entry.path)), false);
});
test('Beta release selects exact authorized SQL and functions while excluding Booking', () => {
  const result = scopeBetaFeedbackMigrations(input());
  assert.deepEqual(result.pendingMigrations, BETA_FEEDBACK_MIGRATIONS);
  assert.deepEqual(result.deferredMigrations, DEFERRED_BOOKING_MIGRATIONS);
  const plan = { ...result, deployFunctions: BETA_FEEDBACK_FUNCTIONS };
  // Historical recovery is a fixture, independent from today's active SQL scope.
  const recovery = { restoreDrillStatus: 'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS', restoreDrillReceipt: scope.restoreDrill };
  assert.equal(verifiedBetaFeedbackRecovery(plan, recovery, BETA_FEEDBACK_MIGRATIONS), true);
  assert.equal(verifiedBetaFeedbackRecovery({ ...plan, authDeploy: true }, recovery, BETA_FEEDBACK_MIGRATIONS), false);
  assert.equal(verifiedBetaFeedbackRecovery(plan, { ...recovery, restoreDrillReceipt: {} }, BETA_FEEDBACK_MIGRATIONS), false);
});
test('Beta release rejects SQL, Auth, function, retirement, base and recovery drift', () => {
  for (const mutate of [
    v => v.pending.push({path:'supabase/migrations/other.sql',sha256:'0'.repeat(64)}),
    v => v.pending[4] = {...v.pending[4],sha256:'0'.repeat(64)},
    v => v.authDeploy = true,
    v => v.retiredFunctions = ['decision-v13'],
    v => v.deployFunctions.push('safety-evaluate'),
    v => v.baseSha = '0'.repeat(40),
    v => v.scope.restoreDrill = {},
    v => v.scope.executionAuthorized = true,
  ]) { const value = input(); mutate(value); assert.throws(() => scopeBetaFeedbackMigrations(value), /delivery_scope_invalid/); }
});

const adminInput=()=>({scope:{...structuredClone(scope),contractVersion:ADMIN_PROFILE_SCOPE,migrations:ADMIN_PROFILE_MIGRATIONS,functions:[]},baseSha:scope.baseSha,pending:[...DEFERRED_BOOKING_MIGRATIONS,...ADMIN_PROFILE_MIGRATIONS],deployFunctions:[],authDeploy:false,retiredFunctions:[]});
test('Admin batch allows only the two bound migrations and no runtime/Auth changes',()=>{
 const input=adminInput(),result=scopeBetaFeedbackMigrations(input);
 assert.deepEqual(result.pendingMigrations,ADMIN_PROFILE_MIGRATIONS);
 assert.equal(verifiedBetaFeedbackRecovery({...result,deployFunctions:[]},{restoreDrillStatus:'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS',restoreDrillReceipt:scope.restoreDrill},ADMIN_PROFILE_MIGRATIONS),true);
 for(const mutate of [v=>v.scope.migrations[0]={...v.scope.migrations[0],sha256:'0'.repeat(64)},v=>v.pending.push(BETA_FEEDBACK_MIGRATIONS[0]),v=>v.pending.pop(),v=>v.deployFunctions.push('decision-v13'),v=>v.authDeploy=true,v=>v.retiredFunctions.push('weather-context'),v=>v.scope.restoreDrill={},v=>v.scope.executionAuthorized=true,v=>v.scope.baseSha='0'.repeat(40)]){
  const v=structuredClone(adminInput());mutate(v);assert.throws(()=>scopeBetaFeedbackMigrations(v),/delivery_scope_invalid/);
 }
 const output=mkdtempSync(join(tmpdir(),'admin-migration-install-'));
 prepareResearchMigrationWorkspace({...result,baseSha:input.baseSha,deployFunctions:[],authConfig:{deploy:false},retiredFunctions:[]},new URL('../..',import.meta.url).pathname,output);
 for(const migration of ADMIN_PROFILE_MIGRATIONS)assert.equal(createHash('sha256').update(readFileSync(join(output,migration.path))).digest('hex'),migration.sha256);
 for(const migration of DEFERRED_BOOKING_MIGRATIONS)assert.equal(existsSync(join(output,migration.path)),false);
});
test('Admin applied receipt is separate, exact and source-bound',()=>{
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url));
 assert.equal(adminProfileAppliedReceipt({},read,()=>true),null);
 const receipt={status:'APPLIED_AND_VERIFIED',migrations:ADMIN_PROFILE_MIGRATIONS,sourceSha:'a'.repeat(40),deploymentRunId:1,manifestHash:'b'.repeat(64)};
 assert.deepEqual(adminProfileAppliedReceipt({supabase:{adminProfileRelease:receipt}},read,()=>true),receipt);
 for(const mutate of [r=>r.migrations.pop(),r=>r.sourceSha='invalid',r=>r.deploymentRunId=0,r=>r.manifestHash='bad',r=>r.status='PENDING']){const copy=structuredClone(receipt);mutate(copy);assert.throws(()=>adminProfileAppliedReceipt({supabase:{adminProfileRelease:copy}},read,()=>true),/applied_receipt_invalid/);}
 assert.throws(()=>adminProfileAppliedReceipt({supabase:{adminProfileRelease:receipt}},read,()=>false),/applied_receipt_invalid/);
});

test('Admin community-content release binds exactly one DDL migration and forbids runtime or extra SQL',async()=>{
 const {COMMUNITY_CONTENT_SCOPE,COMMUNITY_CONTENT_MIGRATIONS,communityContentAppliedReceipt}=await import('./nuknuk-beta-feedback-release.mjs');
 const value=adminInput();value.scope.contractVersion=COMMUNITY_CONTENT_SCOPE;value.scope.migrations=structuredClone(COMMUNITY_CONTENT_MIGRATIONS);value.pending=[...DEFERRED_BOOKING_MIGRATIONS,...COMMUNITY_CONTENT_MIGRATIONS];
 const prepared=scopeBetaFeedbackMigrations(value);
 assert.deepEqual(prepared.pendingMigrations,COMMUNITY_CONTENT_MIGRATIONS);
 assert.equal(verifiedBetaFeedbackRecovery({...prepared,deployFunctions:[],authConfig:{deploy:false}},{restoreDrillStatus:'ISOLATED_DATABASE_AND_MEDIA_RESTORE_PASS',restoreDrillReceipt:value.scope.restoreDrill},COMMUNITY_CONTENT_MIGRATIONS),true);
 const output=mkdtempSync(join(tmpdir(),'community-migration-install-'));
 prepareResearchMigrationWorkspace({...prepared,baseSha:value.baseSha,deployFunctions:[],authConfig:{deploy:false},retiredFunctions:[]},new URL('../..',import.meta.url).pathname,output);
 for(const m of COMMUNITY_CONTENT_MIGRATIONS)assert.equal(createHash('sha256').update(readFileSync(join(output,m.path))).digest('hex'),m.sha256);
 for(const m of DEFERRED_BOOKING_MIGRATIONS)assert.equal(existsSync(join(output,m.path)),false);
 for(const mutate of [v=>v.pending.push(ADMIN_PROFILE_MIGRATIONS[0]),v=>v.scope.migrations[0].sha256='0'.repeat(64),v=>v.deployFunctions.push('decision-v13'),v=>v.authDeploy=true,v=>v.scope.backupRunId=0,v=>v.scope.restoreDrill={},v=>v.scope.executionAuthorized=true]){const bad=structuredClone(value);mutate(bad);assert.throws(()=>scopeBetaFeedbackMigrations(bad),/delivery_scope_invalid/);}
 const receipt={status:'APPLIED_AND_VERIFIED',migrations:COMMUNITY_CONTENT_MIGRATIONS,sourceSha:'a'.repeat(40),deploymentRunId:1,manifestHash:'b'.repeat(64)};
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url));
 assert.deepEqual(communityContentAppliedReceipt({supabase:{adminCommunityContentRelease:receipt}},read,()=>true),receipt);
 assert.throws(()=>communityContentAppliedReceipt({supabase:{adminCommunityContentRelease:receipt}},read,()=>false),/applied_receipt_invalid/);
 assert.throws(()=>communityContentAppliedReceipt({supabase:{adminCommunityContentRelease:receipt}},()=>Buffer.from('drift'),()=>true),/applied_receipt_invalid/);
});

test('active community release binds additive recovery to the identical migration set', async()=>{
 const {COMMUNITY_CONTENT_MIGRATIONS}=await import('./nuknuk-beta-feedback-release.mjs');
 const current=JSON.parse(readFileSync(new URL('../../delivery/product-authority-v1.json',import.meta.url)));
 const active=current.adminCommunityContentDeliveryScope;
 if(!active)return; // Completed releases retain historical evidence separately.
 const additive=current.additiveProductMigrationScope;
 assert.deepEqual(active.migrations,COMMUNITY_CONTENT_MIGRATIONS);
 assert.deepEqual(additive.migrations,active.migrations);
 assert.equal(verifiedBetaFeedbackRecovery({isolatedResearchScope:active,deployFunctions:[],authConfig:{deploy:false}},additive,additive.migrations),true);
 const stale=structuredClone(additive);stale.migrations=[{path:'supabase/migrations/previous.sql',sha256:'a'.repeat(64)}];
 assert.equal(verifiedBetaFeedbackRecovery({isolatedResearchScope:active,deployFunctions:[],authConfig:{deploy:false}},stale,stale.migrations),false);
});

test('Context v8 timeout scope ships only exact function configuration SQL and preserves all other scopes',async()=>{
 const {CONTEXT_V8_TIMEOUT_SCOPE,CONTEXT_V8_TIMEOUT_MIGRATIONS,contextV8TimeoutAppliedReceipt}=await import('./nuknuk-beta-feedback-release.mjs');
 const current=JSON.parse(readFileSync(new URL('../../delivery/product-authority-v1.json',import.meta.url)));
 const active=current.decisionContextV8TimeoutDeliveryScope;
 const value=adminInput();value.scope.contractVersion=CONTEXT_V8_TIMEOUT_SCOPE;value.scope.migrations=structuredClone(CONTEXT_V8_TIMEOUT_MIGRATIONS);value.pending=[...DEFERRED_BOOKING_MIGRATIONS,...CONTEXT_V8_TIMEOUT_MIGRATIONS];
 const result=scopeBetaFeedbackMigrations(value);
 assert.deepEqual(result.pendingMigrations,CONTEXT_V8_TIMEOUT_MIGRATIONS);
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url));
 const sql=read(CONTEXT_V8_TIMEOUT_MIGRATIONS[0].path).toString().replace(/^--.*$/gm,'').trim();
 assert.match(sql,/^alter function public\.backyrd_decision_vnext_product_context_v8\(uuid,text,text,text,text,text,text,bigint,boolean,boolean\)\s+set statement_timeout = '15s';\s+notify pgrst, 'reload schema';$/);
 const output=mkdtempSync(join(tmpdir(),'context-v8-timeout-install-'));
 prepareResearchMigrationWorkspace({...result,baseSha:value.baseSha,deployFunctions:[],authConfig:{deploy:false},retiredFunctions:[]},new URL('../..',import.meta.url).pathname,output);
 assert.equal(createHash('sha256').update(readFileSync(join(output,CONTEXT_V8_TIMEOUT_MIGRATIONS[0].path))).digest('hex'),CONTEXT_V8_TIMEOUT_MIGRATIONS[0].sha256);
 for(const m of DEFERRED_BOOKING_MIGRATIONS)assert.equal(existsSync(join(output,m.path)),false);
 for(const mutate of [v=>v.pending.push(ADMIN_PROFILE_MIGRATIONS[0]),v=>v.scope.migrations[0].sha256='0'.repeat(64),v=>v.deployFunctions.push('decision-v13'),v=>v.authDeploy=true,v=>v.scope.backupRunId=0,v=>v.scope.restoreDrill={},v=>v.scope.executionAuthorized=true]){const bad=structuredClone(value);mutate(bad);assert.throws(()=>scopeBetaFeedbackMigrations(bad),/delivery_scope_invalid/);}
 const receipt={status:'APPLIED_AND_VERIFIED',migrations:CONTEXT_V8_TIMEOUT_MIGRATIONS,sourceSha:'a'.repeat(40),deploymentRunId:1,manifestHash:'b'.repeat(64)};
 assert.deepEqual(contextV8TimeoutAppliedReceipt({supabase:{decisionContextV8TimeoutRelease:receipt}},read,()=>true),receipt);
 assert.throws(()=>contextV8TimeoutAppliedReceipt({supabase:{decisionContextV8TimeoutRelease:receipt}},read,()=>false),/applied_receipt_invalid/);
 assert.throws(()=>contextV8TimeoutAppliedReceipt({supabase:{decisionContextV8TimeoutRelease:receipt}},()=>Buffer.from('drift'),()=>true),/applied_receipt_invalid/);
 if(active){
  assert.deepEqual(current.additiveProductMigrationScope.migrations,active.migrations);
  assert.equal(verifiedBetaFeedbackRecovery({isolatedResearchScope:active,deployFunctions:[],authConfig:{deploy:false}},current.additiveProductMigrationScope,active.migrations),true);
  const stale={...current.additiveProductMigrationScope,migrations:ADMIN_PROFILE_MIGRATIONS};
  assert.equal(verifiedBetaFeedbackRecovery({isolatedResearchScope:active,deployFunctions:[],authConfig:{deploy:false}},stale,stale.migrations),false);
 }
});

test('moderation release is bounded to one SQL and exactly the three safety functions',async()=>{
 const {MODERATION_CHAIN_SCOPE,MODERATION_CHAIN_MIGRATIONS,MODERATION_CHAIN_FUNCTIONS,validateModerationFunctionBinding,moderationChainAppliedReceipt}=await import('./nuknuk-beta-feedback-release.mjs');
 const candidate={...structuredClone(scope),contractVersion:MODERATION_CHAIN_SCOPE,migrations:MODERATION_CHAIN_MIGRATIONS,functions:MODERATION_CHAIN_FUNCTIONS,
  functionSourceBindings:MODERATION_CHAIN_FUNCTIONS.map(slug=>({slug,sourceSetHash:'a'.repeat(64),verifyJwt:slug==='safety-evaluate'}))};
 const input=()=>({scope:structuredClone(candidate),baseSha:scope.baseSha,pending:[...DEFERRED_BOOKING_MIGRATIONS,...MODERATION_CHAIN_MIGRATIONS],deployFunctions:[...MODERATION_CHAIN_FUNCTIONS],authDeploy:false,retiredFunctions:[]});
 assert.deepEqual(scopeBetaFeedbackMigrations(input()).pendingMigrations,MODERATION_CHAIN_MIGRATIONS);
 const functions=()=>candidate.functionSourceBindings.map(f=>({...f,deploy:true}));
 validateModerationFunctionBinding(candidate,functions());
 for(const mutate of [v=>v.pending.push(BETA_FEEDBACK_MIGRATIONS[0]),v=>v.deployFunctions.push('decision-v13'),v=>v.authDeploy=true,v=>v.scope.restoreDrill={},v=>v.scope.migrations[0]={...v.scope.migrations[0],sha256:'0'.repeat(64)},v=>v.scope.executionAuthorized=true]){
  const value=input();mutate(value);assert.throws(()=>scopeBetaFeedbackMigrations(value),/delivery_scope_invalid/);
 }
 for(const mutate of [v=>v.functions[0].sourceSetHash='b'.repeat(64),v=>v.functions[0].verifyJwt=false,v=>v.functions[1].verifyJwt=true,v=>v.functions.pop(),v=>v.functions.push({slug:'decision-v13',deploy:true}),v=>v.scope.functionSourceBindings.pop()]){
  const value={scope:structuredClone(candidate),functions:functions()};mutate(value);assert.throws(()=>validateModerationFunctionBinding(value.scope,value.functions),/moderation_function_binding_invalid/);
 }
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url));
 const receipt={status:'APPLIED_AND_VERIFIED',migrations:MODERATION_CHAIN_MIGRATIONS,sourceSha:'c'.repeat(40),deploymentRunId:1,manifestHash:'d'.repeat(64)};
 assert.equal(moderationChainAppliedReceipt({},read,()=>true),null);
 assert.deepEqual(moderationChainAppliedReceipt({supabase:{moderationChainRelease:receipt}},read,()=>true),receipt);
 assert.throws(()=>moderationChainAppliedReceipt({supabase:{moderationChainRelease:receipt}},read,()=>false),/applied_receipt_invalid/);
});


test('media preparation is limited to its exact preparation migrations and source-bound public gateway',async()=>{
 const {MODERATION_MEDIA_SCOPE,MODERATION_MEDIA_MIGRATIONS,validateModerationFunctionBinding}=await import('./nuknuk-beta-feedback-release.mjs');
 const candidate={...structuredClone(scope),contractVersion:MODERATION_MEDIA_SCOPE,migrations:MODERATION_MEDIA_MIGRATIONS,functions:['content-media'],functionSourceBindings:[{slug:'content-media',sourceSetHash:'a'.repeat(64),verifyJwt:false}]};
 const input=()=>({scope:structuredClone(candidate),baseSha:scope.baseSha,pending:[...DEFERRED_BOOKING_MIGRATIONS,...MODERATION_MEDIA_MIGRATIONS],deployFunctions:['content-media'],authDeploy:false,retiredFunctions:[]});
 assert.deepEqual(scopeBetaFeedbackMigrations(input()).pendingMigrations,MODERATION_MEDIA_MIGRATIONS);
 const functions=[{slug:'content-media',sourceSetHash:'a'.repeat(64),verifyJwt:false,deploy:true}];
 validateModerationFunctionBinding(candidate,functions);
 for(const patch of [{verifyJwt:true},{sourceSetHash:'b'.repeat(64)},{slug:'another'}])assert.throws(()=>validateModerationFunctionBinding(candidate,[{...functions[0],...patch}]),/binding_invalid/);
 for(const mutate of [v=>v.pending.push(BETA_FEEDBACK_MIGRATIONS[0]),v=>v.deployFunctions.push('decision-v13'),v=>v.authDeploy=true,v=>v.scope.restoreDrill={},v=>v.scope.executionAuthorized=true]){const value=input();mutate(value);assert.throws(()=>scopeBetaFeedbackMigrations(value),/delivery_scope_invalid/);}
});

 test('applied media preparation receipts bind all immutable migrations and canonical lineage',async()=>{
  const {MODERATION_MEDIA_MIGRATIONS,moderationMediaAppliedReceipt}=await import('./nuknuk-beta-feedback-release.mjs');
  const read=path=>readFileSync(new URL('../../'+path,import.meta.url));
  const receipt={status:'APPLIED_AND_VERIFIED',migrations:MODERATION_MEDIA_MIGRATIONS,sourceSha:'c'.repeat(40),deploymentRunId:1,manifestHash:'d'.repeat(64)};
  const state=()=>({supabase:{moderationMediaPreparationRelease:structuredClone(receipt)}});
  assert.equal(moderationMediaAppliedReceipt({},read,()=>true),null);
  assert.deepEqual(moderationMediaAppliedReceipt(state(),read,()=>true),receipt);
  for(const mutate of [r=>r.migrations.pop(),r=>r.migrations[0].sha256='0'.repeat(64),r=>r.status='PENDING',r=>r.sourceSha='bad',r=>r.deploymentRunId=0,r=>r.manifestHash='bad']){
   const value=state();mutate(value.supabase.moderationMediaPreparationRelease);assert.throws(()=>moderationMediaAppliedReceipt(value,read,()=>true),/applied_receipt_invalid/);
  }
  assert.throws(()=>moderationMediaAppliedReceipt(state(),read,()=>false),/applied_receipt_invalid/);
  assert.throws(()=>moderationMediaAppliedReceipt(state(),()=>Buffer.from('changed bytes'),()=>true),/applied_receipt_invalid/);
 });

test('media cutover permits exactly one migration and its two measured safety functions',async()=>{
 const {MODERATION_MEDIA_CUTOVER_SCOPE,MODERATION_MEDIA_CUTOVER_MIGRATIONS,MODERATION_MEDIA_CUTOVER_FUNCTIONS,validateModerationFunctionBinding,moderationMediaCutoverAppliedReceipt}=await import('./nuknuk-beta-feedback-release.mjs');
 const candidate={...structuredClone(scope),contractVersion:MODERATION_MEDIA_CUTOVER_SCOPE,migrations:MODERATION_MEDIA_CUTOVER_MIGRATIONS,functions:MODERATION_MEDIA_CUTOVER_FUNCTIONS,functionSourceBindings:MODERATION_MEDIA_CUTOVER_FUNCTIONS.map(slug=>({slug,sourceSetHash:'a'.repeat(64),verifyJwt:slug==='safety-evaluate'}))};
 const input=()=>({scope:structuredClone(candidate),baseSha:scope.baseSha,pending:[...DEFERRED_BOOKING_MIGRATIONS,...MODERATION_MEDIA_CUTOVER_MIGRATIONS],deployFunctions:[...MODERATION_MEDIA_CUTOVER_FUNCTIONS],authDeploy:false,retiredFunctions:[]});
 assert.deepEqual(scopeBetaFeedbackMigrations(input()).pendingMigrations,MODERATION_MEDIA_CUTOVER_MIGRATIONS);
 const functions=()=>candidate.functionSourceBindings.map(f=>({...f,deploy:true}));validateModerationFunctionBinding(candidate,functions());
 for(const mutate of [v=>v.pending.push(BETA_FEEDBACK_MIGRATIONS[0]),v=>v.deployFunctions.push('safety-text-worker'),v=>v.authDeploy=true,v=>v.scope.restoreDrill={},v=>v.scope.executionAuthorized=true,v=>v.scope.migrations[0]={...v.scope.migrations[0],sha256:'0'.repeat(64)}]){const value=input();mutate(value);assert.throws(()=>scopeBetaFeedbackMigrations(value),/delivery_scope_invalid/);}
 for(const mutate of [v=>v.functions[0].sourceSetHash='b'.repeat(64),v=>v.functions[0].verifyJwt=false,v=>v.functions[1].verifyJwt=true,v=>v.functions.pop(),v=>v.scope.functionSourceBindings.pop(),v=>v.functions.push({slug:'content-media',deploy:true})]){const value={scope:structuredClone(candidate),functions:functions()};mutate(value);assert.throws(()=>validateModerationFunctionBinding(value.scope,value.functions),/binding_invalid/);}
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url));const receipt={status:'APPLIED_AND_VERIFIED',migrations:MODERATION_MEDIA_CUTOVER_MIGRATIONS,sourceSha:'c'.repeat(40),deploymentRunId:1,manifestHash:'d'.repeat(64)};
 assert.equal(moderationMediaCutoverAppliedReceipt({},read,()=>true),null);assert.deepEqual(moderationMediaCutoverAppliedReceipt({supabase:{moderationMediaCutoverRelease:receipt}},read,()=>true),receipt);
 assert.throws(()=>moderationMediaCutoverAppliedReceipt({supabase:{moderationMediaCutoverRelease:receipt}},read,()=>false),/receipt_invalid/);
 assert.throws(()=>moderationMediaCutoverAppliedReceipt({supabase:{moderationMediaCutoverRelease:receipt}},()=>Buffer.from('changed'),()=>true),/receipt_invalid/);
});


test('snapshot preparation applies only forward DDL, physically deferring immutable cutover and Booking',async()=>{
 const {MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE:SCOPE,MODERATION_MEDIA_SNAPSHOT_PREPARATION_MIGRATIONS:SQL,MODERATION_MEDIA_CUTOVER_MIGRATIONS:CUTOVER,moderationMediaSnapshotPreparationAppliedReceipt:applied}=await import('./nuknuk-beta-feedback-release.mjs');
 const deferred=[...DEFERRED_BOOKING_MIGRATIONS,...CUTOVER];
 const candidate={...structuredClone(scope),contractVersion:SCOPE,migrations:SQL,functions:[],deferredMigrations:deferred};
 const input=()=>({scope:structuredClone(candidate),baseSha:scope.baseSha,pending:[...deferred,...SQL],deployFunctions:[],authDeploy:false,retiredFunctions:[]});
 const selected=scopeBetaFeedbackMigrations(input());
 assert.deepEqual(selected.pendingMigrations,SQL);assert.deepEqual(selected.deferredMigrations,deferred);
 const output=mkdtempSync(join(tmpdir(),'media-snapshot-preparation-'));
 prepareResearchMigrationWorkspace({...selected,baseSha:scope.baseSha,deployFunctions:[],authConfig:{deploy:false}},new URL('../..',import.meta.url).pathname,output);
 for(const m of deferred)assert.equal(existsSync(join(output,m.path)),false);
 for(const m of SQL)assert.equal(createHash('sha256').update(readFileSync(join(output,m.path))).digest('hex'),m.sha256);
 for(const mutate of [v=>v.scope.deferredMigrations.pop(),v=>v.pending.pop(),v=>v.pending[4]={...v.pending[4],sha256:'0'.repeat(64)},v=>v.pending.push(ADMIN_PROFILE_MIGRATIONS[0]),v=>v.scope.migrations[0]={...v.scope.migrations[0],sha256:'0'.repeat(64)},v=>v.deployFunctions.push('safety-evaluate'),v=>v.authDeploy=true,v=>v.retiredFunctions.push('content-media')]){
  const bad=input();mutate(bad);assert.throws(()=>scopeBetaFeedbackMigrations(bad),/delivery_scope_invalid/);
 }
 const receipt={status:'APPLIED_AND_VERIFIED',migrations:SQL,sourceSha:'c'.repeat(40),deploymentRunId:1,manifestHash:'d'.repeat(64)};
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url));
 assert.equal(applied({},read,()=>true),null);assert.deepEqual(applied({supabase:{moderationMediaSnapshotPreparationRelease:receipt}},read,()=>true),receipt);
 assert.throws(()=>applied({supabase:{moderationMediaSnapshotPreparationRelease:receipt}},read,()=>false),/receipt_invalid/);
 assert.throws(()=>applied({supabase:{moderationMediaSnapshotPreparationRelease:receipt}},()=>Buffer.from('drift'),()=>true),/receipt_invalid/);
 const active=authority.moderationMediaSnapshotPreparationDeliveryScope;
 if(active){assert.deepEqual(active.migrations,SQL);assert.deepEqual(authority.additiveProductMigrationScope.migrations,SQL);assert.equal(verifiedBetaFeedbackRecovery({...selected,deployFunctions:[]},authority.additiveProductMigrationScope,SQL),true);}
});


test('preserved intermediate safety build requires the actual applied core identity and exact deferred candidate',async()=>{
 const {hasPreservedModerationCandidateProof:proof,MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE:SCOPE}=await import('./nuknuk-beta-feedback-release.mjs');
 const s={contractVersion:SCOPE};const bound={slug:'safety-image-worker',version:142,verifyJwt:false,bundleHash:'a'.repeat(64),sourceSetHash:'b'.repeat(64),deferredCandidateSourceSetHash:'c'.repeat(64)};
 const receipt={sourceSha:'d'.repeat(40),deploymentRunId:42};const candidate={sourceSetHash:'c'.repeat(64)};const core={...receipt,functions:[{...bound}]};
 const input=()=>structuredClone([s,receipt,bound,candidate,core]);
 assert.equal(proof(...input()),true);
 for(const mutate of [v=>v[0].contractVersion='other',v=>v[1].sourceSha='e'.repeat(40),v=>v[1].deploymentRunId++,v=>v[2].slug='decision-v13',v=>v[2].verifyJwt=true,v=>v[2].version++,v=>v[2].bundleHash='f'.repeat(64),v=>v[2].sourceSetHash='f'.repeat(64),v=>v[2].deferredCandidateSourceSetHash=null,v=>v[3].sourceSetHash='f'.repeat(64),v=>v[4]=null]){const i=input();mutate(i);assert.equal(proof(...i),false);}
});

test('older media cutover insert is disabled until the exact newer preparation is applied',async()=>{
 const {mediaCutoverNeedsOlderMigrationInsert:needed,MODERATION_MEDIA_SNAPSHOT_PREPARATION_MIGRATIONS:PREPARATION,MODERATION_MEDIA_CUTOVER_SCOPE:SCOPE,MODERATION_MEDIA_CUTOVER_MIGRATIONS:SQL}=await import('./nuknuk-beta-feedback-release.mjs');
 const scope={contractVersion:SCOPE};const applied={status:'APPLIED_AND_VERIFIED',migrations:PREPARATION}; // validated applied-receipt output, never a proposed scope
 assert.equal(needed(scope,SQL,applied),true);
 assert.equal(needed(scope,SQL,null),false);assert.equal(needed(scope,SQL,{...applied,status:'PENDING'}),false);assert.equal(needed(scope,SQL,{...applied,migrations:SQL}),false);assert.equal(needed({contractVersion:'other'},SQL,applied),false);
 assert.equal(needed(scope,[...SQL,...DEFERRED_BOOKING_MIGRATIONS],applied),false);
 assert.equal(needed(scope,[{...SQL[0],sha256:'0'.repeat(64)}],applied),false);
});


test('completed-result delivery scope selects one exact read RPC and only Decision2',async()=>{
 const {DECISION_RESULT_READ_FUNCTIONS,DECISION_RESULT_READ_SCOPE,DECISION_RESULT_READ_MIGRATIONS,decisionResultReadAppliedReceipt}=await import('./nuknuk-beta-feedback-release.mjs');
 const value=input();value.scope.functions=[...DECISION_RESULT_READ_FUNCTIONS];value.deployFunctions=[...DECISION_RESULT_READ_FUNCTIONS];value.scope.contractVersion=DECISION_RESULT_READ_SCOPE;value.scope.migrations=structuredClone(DECISION_RESULT_READ_MIGRATIONS);value.pending=[...DEFERRED_BOOKING_MIGRATIONS,...DECISION_RESULT_READ_MIGRATIONS];
 const selected=scopeBetaFeedbackMigrations(value);assert.deepEqual(selected.pendingMigrations,DECISION_RESULT_READ_MIGRATIONS);
 const output=mkdtempSync(join(tmpdir(),'decision-result-install-'));
 prepareResearchMigrationWorkspace({...selected,baseSha:value.baseSha,deployFunctions:value.deployFunctions,authConfig:{deploy:false},retiredFunctions:[]},new URL('../..',import.meta.url).pathname,output);
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url));
 assert.equal(createHash('sha256').update(readFileSync(join(output,DECISION_RESULT_READ_MIGRATIONS[0].path))).digest('hex'),DECISION_RESULT_READ_MIGRATIONS[0].sha256);
 for(const m of DEFERRED_BOOKING_MIGRATIONS)assert.equal(existsSync(join(output,m.path)),false);
 assert.deepEqual(value.deployFunctions,['decision-admin-diagnostic','decision-v13']);
 for(const mutate of [v=>{v.scope.functions.push('generate-data-export');v.deployFunctions.push('generate-data-export');},v=>v.deployFunctions.push('safety-evaluate'),v=>v.scope.functions.pop(),v=>v.pending.push(ADMIN_PROFILE_MIGRATIONS[0]),v=>v.scope.migrations[0].sha256='0'.repeat(64),v=>v.authDeploy=true,v=>v.scope.backupRunId=0,v=>v.scope.restoreDrill={},v=>v.scope.executionAuthorized=true]){const bad=structuredClone(value);mutate(bad);assert.throws(()=>scopeBetaFeedbackMigrations(bad),/delivery_scope_invalid/);}
 const receipt={status:'APPLIED_AND_VERIFIED',migrations:DECISION_RESULT_READ_MIGRATIONS,sourceSha:'a'.repeat(40),deploymentRunId:1,manifestHash:'b'.repeat(64)};
 assert.deepEqual(decisionResultReadAppliedReceipt({supabase:{decisionCompletedResultRelease:receipt}},read,()=>true),receipt);
 assert.throws(()=>decisionResultReadAppliedReceipt({supabase:{decisionCompletedResultRelease:receipt}},read,()=>false),/applied_receipt_invalid/);
 assert.throws(()=>decisionResultReadAppliedReceipt({supabase:{decisionCompletedResultRelease:receipt}},()=>Buffer.from('drift'),()=>true),/applied_receipt_invalid/);
});

test('Review abuse release applies one immutable SQL, preserves other domains and requires actual applied evidence',async()=>{
 const {REVIEW_ABUSE_HOLD_SCOPE:SCOPE,REVIEW_ABUSE_HOLD_MIGRATIONS:SQL,reviewAbuseHoldAppliedReceipt:applied}=await import('./nuknuk-beta-feedback-release.mjs');
 const candidate={...structuredClone(scope),contractVersion:SCOPE,migrations:SQL,functions:[]};
 const input=()=>({scope:structuredClone(candidate),baseSha:scope.baseSha,pending:[...DEFERRED_BOOKING_MIGRATIONS,...SQL],deployFunctions:[],authDeploy:false});
 const result=scopeBetaFeedbackMigrations(input());assert.deepEqual(result.pendingMigrations,SQL);assert.deepEqual(result.deferredMigrations,DEFERRED_BOOKING_MIGRATIONS);
 for(const mutate of [v=>v.scope.migrations[0]={...v.scope.migrations[0],sha256:'0'.repeat(64)},v=>v.pending.push(BETA_FEEDBACK_MIGRATIONS[0]),v=>v.deployFunctions.push('safety-evaluate'),v=>v.authDeploy=true,v=>v.scope.restoreDrill={}]){const i=input();mutate(i);assert.throws(()=>scopeBetaFeedbackMigrations(i),/delivery_scope_invalid/);}
 const read=p=>readFileSync(new URL('../../'+p,import.meta.url));const receipt={status:'APPLIED_AND_VERIFIED',sourceSha:'c'.repeat(40),deploymentRunId:1,manifestHash:'d'.repeat(64),migrations:SQL};
 assert.equal(applied({},read,()=>true),null);assert.deepEqual(applied({supabase:{reviewAbusePrepublicationRelease:receipt}},read,()=>true),receipt);
 assert.throws(()=>applied({supabase:{reviewAbusePrepublicationRelease:receipt}},read,()=>false),/receipt_invalid/);assert.throws(()=>applied({supabase:{reviewAbusePrepublicationRelease:receipt}},()=>Buffer.from('changed'),()=>true),/receipt_invalid/);
 const active=authority.reviewAbusePrepublicationDeliveryScope;if(active){assert.deepEqual(active.migrations,SQL);assert.deepEqual(authority.additiveProductMigrationScope.migrations,SQL);}
});

test('moderation inbox release binds one read migration and prohibits runtime/Auth or extra SQL',async()=>{
 const {MODERATION_INBOX_SCOPE,MODERATION_INBOX_MIGRATIONS:SQL,moderationInboxAppliedReceipt}=await import('./nuknuk-beta-feedback-release.mjs');
 const input=()=>({scope:{...structuredClone(scope),contractVersion:MODERATION_INBOX_SCOPE,migrations:SQL,functions:[]},baseSha:scope.baseSha,pending:[...DEFERRED_BOOKING_MIGRATIONS,...SQL],deployFunctions:[],authDeploy:false,retiredFunctions:[]});
 assert.deepEqual(scopeBetaFeedbackMigrations(input()).pendingMigrations,SQL);
 for(const change of [v=>v.deployFunctions.push('decision-v13'),v=>v.authDeploy=true,v=>v.pending.push(BETA_FEEDBACK_MIGRATIONS[0]),v=>v.pending.pop(),v=>v.scope.migrations=[{...SQL[0],sha256:'0'.repeat(64)}]]){const v=input();change(v);assert.throws(()=>scopeBetaFeedbackMigrations(v),/delivery_scope_invalid/);}
 const read=path=>readFileSync(new URL('../../'+path,import.meta.url));
 const receipt={status:'APPLIED_AND_VERIFIED',migrations:SQL,sourceSha:'a'.repeat(40),deploymentRunId:1,manifestHash:'b'.repeat(64)};
 assert.equal(moderationInboxAppliedReceipt({},read,()=>true),null);
 assert.deepEqual(moderationInboxAppliedReceipt({supabase:{adminModerationInboxRelease:receipt}},read,()=>true),receipt);
 assert.throws(()=>moderationInboxAppliedReceipt({supabase:{adminModerationInboxRelease:receipt}},read,()=>false),/applied_receipt_invalid/);
 assert.throws(()=>moderationInboxAppliedReceipt({supabase:{adminModerationInboxRelease:receipt}},()=>Buffer.from('changed'),()=>true),/applied_receipt_invalid/);
});
