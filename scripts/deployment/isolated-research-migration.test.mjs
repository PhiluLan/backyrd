import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {RESEARCH_MIGRATION as target,VOLTA_MIGRATIONS as volta,DEFERRED_BOOKING_MIGRATIONS as deferred,scopeResearchMigrations,scopeVoltaMigrations,researchAppliedReceipt,voltaAppliedReceipt,prepareResearchMigrationWorkspace} from './isolated-research-migration.mjs';
const base='a'.repeat(40);
const scope={contractVersion:'backyrd.isolated-research-migration-scope@1.0',baseSha:base,migrations:[target],deferredMigrations:deferred,backupRunId:1,executionAuthorized:false};
const input=()=>({pending:[...deferred,target],scope:structuredClone(scope),baseSha:base,deployFunctions:[],authDeploy:false,applied:null});
test('Spot Knowledge release binds one validator, two functions, recovery and unchanged Booking exclusions', async()=>{
 const {SPOT_KNOWLEDGE_SCOPE,SPOT_KNOWLEDGE_MIGRATION,scopeNuknukActivityMigrations}=await import('./isolated-research-migration.mjs');
 const functions=['decision-admin-diagnostic','decision-v13'];
 const proof={runId:2,artifactId:3,artifactDigest:'sha256:'+'a'.repeat(64)};
 const request={pending:[...deferred,SPOT_KNOWLEDGE_MIGRATION],baseSha:base,deployFunctions:functions,authDeploy:false,retiredFunctions:[],appliedAdminFeedbackInbox:{verified:true},scope:{contractVersion:SPOT_KNOWLEDGE_SCOPE,executionAuthorized:false,baseSha:base,migrations:[SPOT_KNOWLEDGE_MIGRATION],deferredMigrations:deferred,functions,backupRunId:1,restoreDrill:proof}};
 assert.deepEqual(scopeNuknukActivityMigrations(request).pendingMigrations,[SPOT_KNOWLEDGE_MIGRATION]);
 assert.deepEqual(scopeNuknukActivityMigrations({...request,pending:deferred,appliedSpotKnowledge:{verified:true}}).pendingMigrations,[]);
 for(const patch of [{pending:[...request.pending,target]},{pending:[...deferred,{...SPOT_KNOWLEDGE_MIGRATION,sha256:'b'.repeat(64)}]},{authDeploy:true},{retiredFunctions:['old']},{deployFunctions:[...functions,'weather-context']},{appliedAdminFeedbackInbox:null},{scope:{...request.scope,restoreDrill:null}},{scope:{...request.scope,executionAuthorized:true}},{scope:{...request.scope,deferredMigrations:[]}}])assert.throws(()=>scopeNuknukActivityMigrations({...request,...patch}));
});
test('safety correction uses the exact approved SQL and its own receipt without losing research history', async()=>{
 const {RESEARCH_SAFETY_MIGRATION:safety,RESEARCH_SAFETY_DEFERRED_FUNCTION_CHANGES:bindings,SAFETY_DEFERRED_MIGRATIONS:safetyDeferred}=await import('./isolated-research-migration.mjs');
 const request={...input(),scope:{...scope,migrations:[safety],deferredMigrations:safetyDeferred},pending:[...safetyDeferred,safety],applied:{migration:target},appliedSafety:null};
 assert.deepEqual(scopeResearchMigrations(request).pendingMigrations,[safety]);
 assert.deepEqual(scopeResearchMigrations({...request,scope:{...request.scope,deferredFunctionChanges:bindings}}).pendingMigrations,[safety]);
 assert.throws(()=>scopeResearchMigrations({...request,scope:{...request.scope,deferredFunctionChanges:[{...bindings[0],sourceSetHash:'a'.repeat(64)}]}}),/binding_invalid/);
 assert.deepEqual(scopeResearchMigrations({...request,pending:safetyDeferred,appliedSafety:{migration:safety}}).pendingMigrations,[]);
 for(const patch of [{applied:null},{pending:[safety]},{pending:[...deferred,{...safety,sha256:'b'.repeat(64)}]},{deployFunctions:['decision-v13']},{authDeploy:true}])
  assert.throws(()=>scopeResearchMigrations({...request,...patch}),/isolated_research/);
 const receipt={status:'APPLIED_AND_VERIFIED',migration:safety,sourceSha:'b'.repeat(40),deploymentRunId:3,manifestHash:'c'.repeat(64)};
 const root=new URL('../..',import.meta.url).pathname;
 const read=path=>readFileSync(join(root,path));
 assert.equal(researchAppliedReceipt({supabase:{isolatedResearchSafetyRelease:receipt}},read,()=>true,true),receipt);
 assert.equal(researchAppliedReceipt({supabase:{isolatedResearchSafetyRelease:receipt}},read,()=>true),null);
 assert.throws(()=>researchAppliedReceipt({supabase:{isolatedResearchSafetyRelease:{...receipt,migration:target}}},read,()=>true,true),/receipt_invalid/);
 const output=mkdtempSync(join(tmpdir(),'backyrd-isolated-research-safety-'));
 const plan={...scopeResearchMigrations(request),baseSha:base,deployFunctions:[],authConfig:null,appliedResearch:request.applied,appliedResearchSafety:null};
 prepareResearchMigrationWorkspace(plan,root,output);
 assert.equal(readFileSync(join(output,safety.path),'utf8'),readFileSync(join(root,safety.path),'utf8'));
 for(const item of safetyDeferred)assert.equal(existsSync(join(output,item.path)),false);
});
test('a SQL-only deployment audit rejects an unplanned bundle change even at the same version',()=>{
 const dir=mkdtempSync(join(tmpdir(),'backyrd-isolated-function-audit-'));
 const plan={canonicalMainSha:base,planHash:'c'.repeat(64),deployFunctions:[],functions:[{slug:'decision-v13',verifyJwt:true,sourceSetHash:'b'.repeat(64)}],migrations:[],pendingMigrations:[],authConfig:null};
 const before=[{slug:'decision-v13',version:1,verify_jwt:true,ezbr_sha256:'a'.repeat(64)}];
 for(const [name,value] of Object.entries({plan,before,after:[{...before[0],ezbr_sha256:'b'.repeat(64)}]}))writeFileSync(join(dir,name+'.json'),JSON.stringify(value));
 assert.throws(()=>execFileSync(process.execPath,[new URL('./verify-supabase-production-audit.mjs',import.meta.url).pathname,'--plan',join(dir,'plan.json'),'--before',join(dir,'before.json'),'--after',join(dir,'after.json'),'--output',join(dir,'audit.json')],{stdio:'pipe'}),/unplanned_function_bundle_changed/);
});
test('the isolated scope selects exactly research and keeps every Booking migration explicitly deferred',()=>{
 const selected=scopeResearchMigrations(input());
 assert.deepEqual(selected.pendingMigrations,[target]);assert.deepEqual(selected.deferredMigrations,deferred);
 assert.deepEqual(scopeResearchMigrations({...input(),scope:null}).pendingMigrations,[...deferred,target]);
});
test('extra, changed or missing migration bytes and unrelated runtime changes fail closed',()=>{
 for(const patch of [
  {pending:[...deferred,{...target,sha256:'b'.repeat(64)}]},
  {pending:[...deferred,target,{path:'supabase/migrations/20261025000000_other.sql',sha256:'c'.repeat(64)}]},
  {pending:[target]}, {deployFunctions:['decision-v13']},{authDeploy:true},{baseSha:'b'.repeat(40)},
  {scope:{...scope,executionAuthorized:true}},{scope:{...scope,deferredMigrations:[]}},
 ])assert.throws(()=>scopeResearchMigrations({...input(),...patch}),/isolated_research/);
});
test('a verified isolated receipt removes only research, never hides deferred Booking migrations',()=>{
 const selected=scopeResearchMigrations({...input(),pending:deferred,applied:{migration:target}});
 assert.deepEqual(selected.pendingMigrations,[]);assert.deepEqual(selected.deferredMigrations,deferred);
 assert.throws(()=>scopeResearchMigrations({...input(),applied:{migration:target}}),/scope_changed/);
});
test('forged receipts, source lineage and changed canonical bytes cannot suppress a migration',()=>{
 const receipt={status:'APPLIED_AND_VERIFIED',migration:target,sourceSha:'b'.repeat(40),deploymentRunId:1,manifestHash:'c'.repeat(64)};
 for(const patch of [{status:'PENDING'},{migration:{...target,sha256:'c'.repeat(64)}},{deploymentRunId:0},{sourceSha:'unknown'},{manifestHash:'missing'}])
  assert.throws(()=>researchAppliedReceipt({supabase:{isolatedResearchRelease:{...receipt,...patch}}},()=>'',()=>true),/receipt_invalid/);
 assert.throws(()=>researchAppliedReceipt({supabase:{isolatedResearchRelease:receipt}},()=>'',()=>false),/receipt_invalid/);
 assert.throws(()=>researchAppliedReceipt({supabase:{isolatedResearchRelease:receipt}},()=>'',()=>true),/receipt_invalid/);
 assert.equal(researchAppliedReceipt({},()=>'',()=>true),null);
});
test('workspace refuses tampered plan before copying or removing any checkout files',()=>{
 const dir=mkdtempSync(join(tmpdir(),'backyrd-isolated-deny-'));
 mkdirSync(join(dir,'supabase/migrations'),{recursive:true});
 writeFileSync(join(dir,'supabase/config.toml'),'project_id="fixture"');
 const plan={...scopeResearchMigrations(input()),baseSha:base,deployFunctions:[],authConfig:null};
 assert.throws(()=>prepareResearchMigrationWorkspace({...plan,pendingMigrations:[]},dir,join(dir,'output')),/workspace_plan_invalid|scope_changed/);
 assert.equal(existsSync(join(dir,'output')),false);
});

test('the real isolated workspace retains exact SQL and leaves all four Booking files untouched in source',()=>{
 const root=new URL('../..',import.meta.url).pathname;
 const output=mkdtempSync(join(tmpdir(),'backyrd-isolated-workspace-'));
 const plan={...scopeResearchMigrations(input()),baseSha:base,deployFunctions:[],authConfig:null,appliedResearch:null};
 prepareResearchMigrationWorkspace(plan,root,output);
 assert.equal(readFileSync(join(output,target.path),'utf8'),readFileSync(join(root,target.path),'utf8'));
 for(const item of deferred){assert.equal(existsSync(join(output,item.path)),false);assert.equal(existsSync(join(root,item.path)),true);}
 assert.throws(()=>prepareResearchMigrationWorkspace({...plan,pendingMigrations:[{...target,sha256:'b'.repeat(64)}]},root,join(output,'bad')),/isolated_research/);
});

test('deployment audit names applied research separately from the four deferred Booking migrations',()=>{
 const dir=mkdtempSync(join(tmpdir(),'backyrd-isolated-audit-'));
 const plan={canonicalMainSha:base,planHash:'c'.repeat(64),deployFunctions:[],functions:[],migrations:[...deferred,target],pendingMigrations:[target],deferredMigrations:deferred,authConfig:null};
 for(const [name,value] of Object.entries({plan,before:[],after:[]}))writeFileSync(join(dir,name+'.json'),JSON.stringify(value));
 execFileSync(process.execPath,[new URL('./verify-supabase-production-audit.mjs',import.meta.url).pathname,'--plan',join(dir,'plan.json'),'--before',join(dir,'before.json'),'--after',join(dir,'after.json'),'--output',join(dir,'audit.json')]);
 const result=JSON.parse(readFileSync(join(dir,'audit.json'),'utf8'));
 assert.deepEqual(result.appliedMigrations,[target]);assert.deepEqual(result.deferredMigrations,deferred);assert.equal(result.result,'PASS');
});

const voltaScope={contractVersion:'backyrd.isolated-volta-migration-scope@1.0',baseSha:base,migrations:volta,deferredMigrations:deferred,backupRunId:2,executionAuthorized:false};
const voltaInput=()=>({pending:[...deferred,...volta],scope:structuredClone(voltaScope),baseSha:base,deployFunctions:[],authDeploy:false,appliedResearch:{migration:target},appliedVolta:null});
test('the Volta release selects only the two data corrections after the verified research release',()=>{
 const selected=scopeVoltaMigrations(voltaInput());
 assert.deepEqual(selected.pendingMigrations,volta);
 assert.deepEqual(selected.deferredMigrations,deferred);
 for(const patch of [
  {pending:[...deferred,volta[0]]},
  {pending:[...deferred,...volta,{path:'supabase/migrations/20261025000000_other.sql',sha256:'c'.repeat(64)}]},
  {pending:[...deferred,{...volta[0],sha256:'b'.repeat(64)},volta[1]]},
  {appliedResearch:null},{deployFunctions:['decision-v13']},{authDeploy:true},{baseSha:'b'.repeat(40)},
  {scope:{...voltaScope,executionAuthorized:true}},
 ])assert.throws(()=>scopeVoltaMigrations({...voltaInput(),...patch}),/isolated_volta/);
});
test('an applied Volta receipt excludes both map migrations but not Booking',()=>{
 const selected=scopeVoltaMigrations({...voltaInput(),pending:deferred,appliedVolta:{migrations:volta}});
 assert.deepEqual(selected.pendingMigrations,[]);
 assert.deepEqual(selected.deferredMigrations,deferred);
 const receipt={status:'APPLIED_AND_VERIFIED',migrations:volta,sourceSha:'b'.repeat(40),deploymentRunId:3,manifestHash:'c'.repeat(64)};
 assert.equal(voltaAppliedReceipt({},()=>'',()=>true),null);
 assert.throws(()=>voltaAppliedReceipt({supabase:{isolatedVoltaRelease:receipt}},()=>'',()=>true),/receipt_invalid/);
 assert.throws(()=>voltaAppliedReceipt({supabase:{isolatedVoltaRelease:{...receipt,migrations:[volta[0]]}}},()=>'',()=>true),/receipt_invalid/);
});
test('the isolated Volta workspace includes both map migrations and excludes Booking',()=>{
 const root=new URL('../..',import.meta.url).pathname;
 const output=mkdtempSync(join(tmpdir(),'backyrd-isolated-volta-'));
 const plan={...scopeVoltaMigrations(voltaInput()),baseSha:base,deployFunctions:[],authConfig:null,appliedResearch:{migration:target},appliedVolta:null};
 prepareResearchMigrationWorkspace(plan,root,output);
 for(const item of volta)assert.equal(readFileSync(join(output,item.path),'utf8'),readFileSync(join(root,item.path),'utf8'));
 for(const item of deferred)assert.equal(existsSync(join(output,item.path)),false);
});

test('Rhassoul release requires both historical receipts and selects only its exact migration',async()=>{
 const {RESEARCH_RHASSOUL_MIGRATION:rhassoul,RESEARCH_SAFETY_MIGRATION:safety,SAFETY_DEFERRED_MIGRATIONS:remaining,RESEARCH_SAFETY_DEFERRED_FUNCTION_CHANGES:bindings,researchRhassoulAppliedReceipt}=await import('./isolated-research-migration.mjs');
 const request={...input(),scope:{...scope,migrations:[rhassoul],deferredMigrations:remaining,deferredFunctionChanges:bindings},pending:[...remaining,rhassoul],applied:{migration:target},appliedSafety:{migration:safety},appliedRhassoul:null};
 assert.deepEqual(scopeResearchMigrations(request).pendingMigrations,[rhassoul]);
 for(const patch of [{applied:null},{appliedSafety:null},{pending:[rhassoul]},{pending:[...remaining,rhassoul,safety]},{deployFunctions:['decision-v13']},{authDeploy:true},{scope:{...request.scope,migrations:[{...rhassoul,sha256:'0'.repeat(64)}]}}])
  assert.throws(()=>scopeResearchMigrations({...request,...patch}),/isolated_research/);
 const receipt={status:'APPLIED_AND_VERIFIED',migration:rhassoul,sourceSha:'b'.repeat(40),deploymentRunId:5,manifestHash:'c'.repeat(64)};
 const root=new URL('../..',import.meta.url).pathname,read=path=>readFileSync(join(root,path));
 const state={supabase:{isolatedResearchSafetyRelease:{...receipt,migration:safety},isolatedResearchRhassoulRelease:receipt}};
 assert.equal(researchRhassoulAppliedReceipt(state,read,()=>true),receipt);
 assert.equal(researchAppliedReceipt(state,read,()=>true,true),state.supabase.isolatedResearchSafetyRelease);
 assert.throws(()=>researchRhassoulAppliedReceipt({...state,supabase:{...state.supabase,isolatedResearchRhassoulRelease:{...receipt,migration:safety}}},read,()=>true),/receipt_invalid/);
 assert.throws(()=>researchRhassoulAppliedReceipt(state,read,()=>false),/receipt_invalid/);
 const selected=scopeResearchMigrations({...request,pending:remaining,appliedRhassoul:receipt});
 assert.deepEqual(selected.pendingMigrations,[]);assert.deepEqual(selected.deferredMigrations,remaining);
 const output=mkdtempSync(join(tmpdir(),'backyrd-rhassoul-release-'));
 prepareResearchMigrationWorkspace({...scopeResearchMigrations(request),baseSha:base,deployFunctions:[],authConfig:null,appliedResearch:request.applied,appliedResearchSafety:request.appliedSafety,appliedResearchRhassoul:null},root,output);
 assert.equal(readFileSync(join(output,rhassoul.path),'utf8'),readFileSync(join(root,rhassoul.path),'utf8'));
 for(const item of remaining)assert.equal(existsSync(join(output,item.path)),false);
});

test('Admin category release requires historical receipts and selects only its exact read migration',async()=>{
 const {ADMIN_CATEGORY_MIGRATION:category,RESEARCH_RHASSOUL_MIGRATION:rhassoul,RESEARCH_SAFETY_MIGRATION:safety,SAFETY_DEFERRED_MIGRATIONS:remaining,RESEARCH_SAFETY_DEFERRED_FUNCTION_CHANGES:bindings,adminCategoryAppliedReceipt}=await import('./isolated-research-migration.mjs');
 const request={...input(),scope:{...scope,migrations:[category],deferredMigrations:remaining,deferredFunctionChanges:bindings},pending:[...remaining,category],applied:{migration:target},appliedSafety:{migration:safety},appliedRhassoul:{migration:rhassoul},appliedAdminCategory:null};
 assert.deepEqual(scopeResearchMigrations(request).pendingMigrations,[category]);
 for(const patch of [{applied:null},{appliedSafety:null},{appliedRhassoul:null},{pending:[category]},{pending:[...remaining,category,safety]},{deployFunctions:['decision-v13']},{authDeploy:true},{scope:{...request.scope,migrations:[{...category,sha256:'0'.repeat(64)}]}}])
  assert.throws(()=>scopeResearchMigrations({...request,...patch}),/isolated_research/);
 const receipt={status:'APPLIED_AND_VERIFIED',migration:category,sourceSha:'b'.repeat(40),deploymentRunId:5,manifestHash:'c'.repeat(64)};
 const root=new URL('../..',import.meta.url).pathname,read=path=>readFileSync(join(root,path));
 const state={supabase:{isolatedResearchSafetyRelease:{...receipt,migration:safety},isolatedAdminCategoryRelease:receipt}};
 assert.equal(adminCategoryAppliedReceipt(state,read,()=>true),receipt);
 assert.equal(researchAppliedReceipt(state,read,()=>true,true),state.supabase.isolatedResearchSafetyRelease);
 assert.throws(()=>adminCategoryAppliedReceipt({...state,supabase:{...state.supabase,isolatedAdminCategoryRelease:{...receipt,migration:safety}}},read,()=>true),/receipt_invalid/);
 assert.throws(()=>adminCategoryAppliedReceipt(state,read,()=>false),/receipt_invalid/);
 const selected=scopeResearchMigrations({...request,pending:remaining,appliedAdminCategory:receipt});
 assert.deepEqual(selected.pendingMigrations,[]);assert.deepEqual(selected.deferredMigrations,remaining);
 const output=mkdtempSync(join(tmpdir(),'backyrd-category-release-'));
 prepareResearchMigrationWorkspace({...scopeResearchMigrations(request),baseSha:base,deployFunctions:[],authConfig:null,appliedResearch:request.applied,appliedResearchSafety:request.appliedSafety,appliedResearchRhassoul:request.appliedRhassoul,appliedAdminCategory:null},root,output);
 assert.equal(readFileSync(join(output,category.path),'utf8'),readFileSync(join(root,category.path),'utf8'));
 for(const item of remaining)assert.equal(existsSync(join(output,item.path)),false);
});

test('area reservation repair selects only its exact migration and retains the four booking exclusions',async()=>{
 const {AREA_RESERVATION_MIGRATION:area,areaReservationAppliedReceipt,ADMIN_CATEGORY_MIGRATION:category}=await import('./isolated-research-migration.mjs');
 const request={...input(),scope:{...scope,migrations:[area],deferredMigrations:deferred},pending:[...deferred,area],applied:{migration:target},appliedSafety:{},appliedRhassoul:{},appliedAdminCategory:{migration:category},appliedAreaReservation:null};
 assert.deepEqual(scopeResearchMigrations(request).pendingMigrations,[area]);
 assert.deepEqual(scopeResearchMigrations(request).deferredMigrations,deferred);
 for(const patch of [{appliedAdminCategory:null},{appliedRhassoul:null},{pending:[area]},{deployFunctions:['decision-v13']},{authDeploy:true},{scope:{...request.scope,migrations:[{...area,sha256:'f'.repeat(64)}]}}])assert.throws(()=>scopeResearchMigrations({...request,...patch}),/isolated_research/);
 const receipt={status:'APPLIED_AND_VERIFIED',migration:area,sourceSha:'b'.repeat(40),deploymentRunId:3,manifestHash:'c'.repeat(64)};
 const root=new URL('../..',import.meta.url).pathname,read=path=>readFileSync(join(root,path));
 assert.equal(areaReservationAppliedReceipt({supabase:{isolatedAreaReservationRelease:receipt}},read,()=>true),receipt);
 assert.throws(()=>areaReservationAppliedReceipt({supabase:{isolatedAreaReservationRelease:{...receipt,migration:category}}},read,()=>true),/receipt_invalid/);
 assert.deepEqual(scopeResearchMigrations({...request,pending:deferred,appliedAreaReservation:receipt}).pendingMigrations,[]);
 const output=mkdtempSync(join(tmpdir(),'backyrd-area-reservation-'));
 prepareResearchMigrationWorkspace({...scopeResearchMigrations(request),baseSha:base,deployFunctions:[],authConfig:null,appliedResearch:request.applied,appliedResearchSafety:{},appliedResearchRhassoul:{},appliedAdminCategory:request.appliedAdminCategory,appliedAreaReservation:null},root,output);
 assert.equal(readFileSync(join(output,area.path),'utf8'),read(area.path).toString());for(const entry of deferred)assert.equal(existsSync(join(output,entry.path)),false);
});

test('regional Decision delivery binds one migration, two authenticated runtimes and four deferred Booking migrations',async()=>{
 const {REGIONAL_DECISION_MIGRATION:regional,scopeRegionalDecisionMigrations:select,regionalDecisionAppliedReceipt:receiptFor}=await import('./isolated-research-migration.mjs');
 const regionalScope={contractVersion:'backyrd.regional-decision-delivery-scope@1.0',baseSha:base,migrations:[regional],deferredMigrations:deferred,
   functions:['decision-v13','decision-admin-diagnostic'],backupRunId:1,executionAuthorized:false};
 const request={pending:[...deferred,regional],scope:regionalScope,baseSha:base,deployFunctions:['decision-v13','decision-admin-diagnostic'],authDeploy:false};
 assert.deepEqual(select(request).pendingMigrations,[regional]);
 for(const patch of [{authDeploy:true},{deployFunctions:['other']},{deployFunctions:['decision-v13','decision-v13']},
   {pending:[regional]},{pending:[...deferred,{...regional,sha256:'f'.repeat(64)}]},
   {scope:{...regionalScope,functions:['decision-v13']}},{scope:{...regionalScope,executionAuthorized:true}},
   {scope:{...regionalScope,backupRunId:0}},{baseSha:'b'.repeat(40)}])
   assert.throws(()=>select({...request,...patch}),/regional_decision/);
 const root=new URL('../..',import.meta.url).pathname;
 const receipt={status:'APPLIED_AND_VERIFIED',migration:regional,sourceSha:'b'.repeat(40),deploymentRunId:3,manifestHash:'c'.repeat(64)};
 assert.equal(receiptFor({supabase:{regionalDecisionRelease:receipt}},path=>readFileSync(join(root,path)),()=>true),receipt);
 assert.throws(()=>receiptFor({supabase:{regionalDecisionRelease:receipt}},path=>readFileSync(join(root,path)),()=>false),/receipt_invalid/);
 assert.deepEqual(select({...request,pending:deferred,appliedRegionalDecision:receipt}).pendingMigrations,[]);
 const output=mkdtempSync(join(tmpdir(),'backyrd-regional-decision-'));
 prepareResearchMigrationWorkspace({...select(request),baseSha:base,deployFunctions:request.deployFunctions,authConfig:null},root,output);
 assert.equal(readFileSync(join(output,regional.path),'utf8'),readFileSync(join(root,regional.path),'utf8'));
 for(const item of deferred)assert.equal(existsSync(join(output,item.path)),false);
 assert.throws(()=>prepareResearchMigrationWorkspace({...select(request),baseSha:base,deployFunctions:['other'],authConfig:null},root,mkdtempSync(join(tmpdir(),'backyrd-regional-denied-'))),/scope_invalid/);
});


test('Social release applies only pinned SQL and two JWT-protected function names',async()=>{
 const {BETA_SOCIAL_MIGRATION:sql,BETA_SOCIAL_FUNCTIONS:slugs,scopeBetaSocialMigrations:check}=await import('./isolated-research-migration.mjs');
 const request={pending:[...deferred,sql],scope:{contractVersion:'backyrd.beta-social-delivery-scope@1.0',executionAuthorized:false,baseSha:base,migrations:[sql],deferredMigrations:deferred,backupRunId:1},baseSha:base,deployFunctions:[...slugs],authDeploy:false};
 const accepted=check(request);assert.deepEqual(accepted.pendingMigrations,[sql]);assert.deepEqual(accepted.deferredMigrations,deferred);
 for(const patch of [{pending:[sql]},{pending:[...deferred,{...sql,sha256:'0'.repeat(64)}]},{pending:[...request.pending,{path:'extra.sql',sha256:'a'.repeat(64)}]},{authDeploy:true},{deployFunctions:[...slugs,'decision-v13']},{deployFunctions:[slugs[0]]},{scope:{...request.scope,executionAuthorized:true}},{scope:{...request.scope,backupRunId:0}},{scope:{...request.scope,migrations:[...deferred,sql]}}])assert.throws(()=>check({...request,...patch}),/beta_social/);
 const applied={...request,pending:[...deferred],deployFunctions:[],appliedBetaSocial:{status:'APPLIED_AND_VERIFIED'}};
 assert.deepEqual(check(applied).pendingMigrations,[]);
 assert.throws(()=>check({...applied,pending:request.pending}),/beta_social_pending_scope_changed/);
 assert.throws(()=>check({...applied,deployFunctions:[...slugs]}),/beta_social_scope_invalid/);
 const root=new URL('../..',import.meta.url).pathname,output=mkdtempSync(join(tmpdir(),'backyrd-social-workspace-'));
 prepareResearchMigrationWorkspace({...accepted,baseSha:base,deployFunctions:[...slugs],authConfig:null},root,output);
 assert.equal(readFileSync(join(output,sql.path),'utf8'),readFileSync(join(root,sql.path),'utf8'));
 for(const item of deferred)assert.equal(existsSync(join(output,item.path)),false);
});

test('NukNuk activity delivery permits exactly its migration and both Decision functions', async () => {
  const { NUKNUK_ACTIVITY_MIGRATION: migration, scopeNuknukActivityMigrations } = await import('./isolated-research-migration.mjs');
  const functions = ['decision-admin-diagnostic', 'decision-v13'];
  const request = {
    pending: [...deferred, migration], baseSha: base, deployFunctions: functions, authDeploy: false,
    scope: { contractVersion: 'backyrd.nuknuk-activity-delivery-scope@1.0', baseSha: base,
      migrations: [migration], deferredMigrations: deferred, backupRunId: 1, executionAuthorized: false, functions },
  };
  assert.deepEqual(scopeNuknukActivityMigrations(request).pendingMigrations, [migration]);
  assert.throws(() => scopeNuknukActivityMigrations({ ...request, pending: [...request.pending, target] }), /pending_scope_changed/);
  assert.throws(() => scopeNuknukActivityMigrations({ ...request, authDeploy: true }), /scope_invalid/);
  assert.throws(() => scopeNuknukActivityMigrations({ ...request, deployFunctions: [...functions, 'weather-context'] }), /scope_invalid/);
});

test('NukNuk activity recovery rejects incomplete artifact identities, non-isolated runs and production writes', async () => {
  const { verifyNuknukActivityRestore } = await import('./isolated-research-migration.mjs');
  const report = {
    version: 'backyrd-backup-restore-drill-v1', status: 'PASS', foreignKeysValidated: true,
    sourceType: 'VERIFIED_AWS_ARCHIVE', sourceArchiveSha256: 'a'.repeat(64), sourceMainSha: base,
    sourceCreatedAt: '2026-11-16T09:37:47Z', productionWrites: 0, productionCutoverTested: false,
    sourceSchemaAndRowsComparedBeforeAnyRepair: true, schemaAndAclMatch: true, allCopiedRowsMatch: true,
    sequencesMatch: true, allMediaBytesMatch: true, bucketControlsRestored: true, databaseServicesStopped: true,
    outboundNetworkDisabled: true, independentDatabaseAndMediaTargets: true, disposableTargetsRemoved: true,
  };
  const receipt = { runId: 1, artifactId: 2, artifactDigest: 'sha256:' + 'a'.repeat(64) };
  const asBytes = value => Buffer.from(JSON.stringify(value));
  assert.doesNotThrow(() => verifyNuknukActivityRestore(receipt, asBytes(report)));
  assert.throws(() => verifyNuknukActivityRestore(receipt, asBytes({ ...report, productionWrites: 1 })), /restore_evidence_invalid/);
  assert.throws(() => verifyNuknukActivityRestore(receipt, asBytes({ ...report, outboundNetworkDisabled: false })), /restore_evidence_invalid/);
  assert.throws(() => verifyNuknukActivityRestore({ ...receipt, artifactDigest: 'invalid' }, asBytes(report)), /restore_receipt_invalid/);
});

test('Analytics delivery permits only its exact migration and preserves deferred Booking SQL', async () => {
  const {
    ANALYTICS_PAGEVIEWS_SCOPE, ANALYTICS_PAGEVIEWS_MIGRATION: migration, scopeAnalyticsPageviewsMigrations,
  } = await import('./isolated-research-migration.mjs');
  const request = {
    pending: [...deferred, migration], baseSha: base, deployFunctions: [], retiredFunctions: [], authDeploy: false,
    scope: {
      contractVersion: ANALYTICS_PAGEVIEWS_SCOPE, baseSha: base, migrations: [migration],
      deferredMigrations: deferred, backupRunId: 1, executionAuthorized: false, functions: [],
      restoreDrill: { runId: 1, artifactId: 2, artifactDigest: 'sha256:' + 'a'.repeat(64) },
    },
  };
  const plan = scopeAnalyticsPageviewsMigrations(request);
  assert.deepEqual(plan.pendingMigrations, [migration]);
  assert.deepEqual(plan.deferredMigrations, deferred);
  assert.throws(() => scopeAnalyticsPageviewsMigrations({ ...request, pending: [...request.pending, target] }), /pending_scope_changed/);
  for (const patch of [{ authDeploy: true }, { deployFunctions: ['decision-v13'] }, { retiredFunctions: ['decision-v13'] }]) {
    assert.throws(() => scopeAnalyticsPageviewsMigrations({ ...request, ...patch }), /scope_invalid/);
  }
  const applied = { ...request, pending: deferred, appliedAnalyticsPageviews: { migration } };
  assert.deepEqual(scopeAnalyticsPageviewsMigrations(applied).pendingMigrations, []);
});

test('Spot search release selects only its migration after verified Analytics deployment', async () => {
  const {
    SPOT_SEARCH_FRESHNESS_SCOPE, SPOT_SEARCH_FRESHNESS_MIGRATION: migration,
    ANALYTICS_PAGEVIEWS_MIGRATION, scopeAnalyticsPageviewsMigrations,
  } = await import('./isolated-research-migration.mjs');
  const request = {
    pending: [...deferred, migration], baseSha: base, deployFunctions: [], retiredFunctions: [],
    authDeploy: false, appliedAnalyticsPageviews: { migration: ANALYTICS_PAGEVIEWS_MIGRATION },
    scope: {
      contractVersion: SPOT_SEARCH_FRESHNESS_SCOPE, baseSha: base, migrations: [migration],
      deferredMigrations: deferred, backupRunId: 1, executionAuthorized: false, functions: [],
      restoreDrill: { runId: 1, artifactId: 2, artifactDigest: 'sha256:' + 'a'.repeat(64) },
    },
  };
  assert.deepEqual(scopeAnalyticsPageviewsMigrations(request).pendingMigrations, [migration]);
  assert.throws(() => scopeAnalyticsPageviewsMigrations({ ...request, appliedAnalyticsPageviews: null }), /scope_invalid/);
  assert.throws(() => scopeAnalyticsPageviewsMigrations({ ...request, pending: [...request.pending, ANALYTICS_PAGEVIEWS_MIGRATION] }), /pending_scope_changed/);
  assert.deepEqual(scopeAnalyticsPageviewsMigrations({ ...request, pending: deferred, appliedSpotSearchFreshness: { migration } }).pendingMigrations, []);
});

test('Basel place sources require the verified spot search release and exact migration bytes', async () => {
  const {
    BASEL_PLACE_SOURCES_SCOPE, BASEL_PLACE_SOURCES_MIGRATION: migration, SPOT_SEARCH_FRESHNESS_MIGRATION,
    ANALYTICS_PAGEVIEWS_MIGRATION, scopeAnalyticsPageviewsMigrations,
  } = await import('./isolated-research-migration.mjs');
  const request = {
    pending: [...deferred, migration], baseSha: base, deployFunctions: [], retiredFunctions: [],
    authDeploy: false, appliedAnalyticsPageviews: { migration: ANALYTICS_PAGEVIEWS_MIGRATION },
    appliedSpotSearchFreshness: { migration: SPOT_SEARCH_FRESHNESS_MIGRATION },
    scope: {
      contractVersion: BASEL_PLACE_SOURCES_SCOPE, baseSha: base, migrations: [migration],
      deferredMigrations: deferred, backupRunId: 1, executionAuthorized: false, functions: [],
      restoreDrill: { runId: 1, artifactId: 2, artifactDigest: 'sha256:' + 'a'.repeat(64) },
    },
  };
  assert.deepEqual(scopeAnalyticsPageviewsMigrations(request).pendingMigrations, [migration]);
  assert.throws(() => scopeAnalyticsPageviewsMigrations({ ...request, appliedSpotSearchFreshness: null }), /scope_invalid/);
  assert.throws(() => scopeAnalyticsPageviewsMigrations({ ...request, deployFunctions: ['decision-v13'] }), /scope_invalid/);
  assert.throws(() => scopeAnalyticsPageviewsMigrations({
    ...request, pending: [...deferred, { ...migration, sha256: '0'.repeat(64) }],
  }), /pending_scope_changed/);
  assert.deepEqual(scopeAnalyticsPageviewsMigrations({ ...request, pending: deferred, appliedBaselPlaceSources: { migration } }).pendingMigrations, []);
});

test('crawler visit workspace retains its prerequisite receipts through the deployment plan', async () => {
 const {buildProductionPlan}=await import('./supabase-production-plan.mjs');
 const {execFileSync}=await import('node:child_process');
 const repo=new URL('../..',import.meta.url).pathname;
 const head=execFileSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim();
 const authority=JSON.parse(readFileSync(join(repo,'delivery/product-authority-v1.json'),'utf8'));
 if(authority.analyticsPageviewsDeliveryScope?.contractVersion!=='backyrd.crawler-verified-visit-facts-delivery-scope@1.0')return;
 const plan=buildProductionPlan({repo,baseSha:authority.analyticsPageviewsDeliveryScope.baseSha,headSha:head});
 assert.equal(plan.appliedCrawlerShortlist?.status,'APPLIED_AND_VERIFIED');
 const output=mkdtempSync(join(tmpdir(),'backyrd-crawler-visit-workspace-'));
 prepareResearchMigrationWorkspace(plan,repo,output);
 const visitMigration = plan.pendingMigrations[0] ?? plan.appliedCrawlerVisit?.migration;
 assert.ok(visitMigration, "pending or independently verified crawler visit migration is required");
 assert.ok(existsSync(join(output,visitMigration.path)));
 if (plan.appliedCrawlerVisit) assert.deepEqual(plan.pendingMigrations, [], "verified SQL must not run twice");
 assert.throws(()=>prepareResearchMigrationWorkspace({...plan,appliedCrawlerShortlist:null},repo,mkdtempSync(join(tmpdir(),'backyrd-crawler-visit-denied-'))),/scope_invalid/);
});

test('Decision context timeout release permits exactly the bounded SQL and no runtime or Auth deployment', async () => {
 const {DECISION_CONTEXT_TIMEOUT_SCOPE:contractVersion,DECISION_CONTEXT_TIMEOUT_MIGRATION:migration,scopeAnalyticsPageviewsMigrations}=await import('./isolated-research-migration.mjs');
 const request={pending:[...deferred,migration],scope:{contractVersion,executionAuthorized:false,baseSha:base,migrations:[migration],deferredMigrations:deferred,functions:[],backupRunId:1,restoreDrill:{runId:1,artifactId:2,artifactDigest:'sha256:'+'a'.repeat(64)}},baseSha:base,deployFunctions:[],authDeploy:false,retiredFunctions:[],appliedCrawlerVisit:{status:'APPLIED_AND_VERIFIED'}};
 assert.deepEqual(scopeAnalyticsPageviewsMigrations(request).pendingMigrations,[migration]);
 for(const patch of [{appliedCrawlerVisit:null},{authDeploy:true},{deployFunctions:['decision-v13']},{pending:[...request.pending,target]},{scope:{...request.scope,migrations:[{...migration,sha256:'f'.repeat(64)}]}}])assert.throws(()=>scopeAnalyticsPageviewsMigrations({...request,...patch}));
 const root=new URL('../..',import.meta.url).pathname;
 const sql=readFileSync(join(root,migration.path),'utf8').replace(/--[^\n]*/g,'').trim();
 assert.match(sql,/^alter function public\.backyrd_decision_vnext_product_context_v7\(uuid,text,text,text,text,text,text,bigint\)\s+set statement_timeout = '15s';\s+notify pgrst, 'reload schema';$/);
});

test('Admin feedback inbox binds exact SQL, prerequisite and isolated workspace without runtime deployment', async () => {
 const {ADMIN_FEEDBACK_INBOX_SCOPE:contractVersion,ADMIN_FEEDBACK_INBOX_MIGRATION:migration,scopeAnalyticsPageviewsMigrations}=await import('./isolated-research-migration.mjs');
 const request={pending:[...deferred,migration],scope:{contractVersion,executionAuthorized:false,baseSha:base,migrations:[migration],deferredMigrations:deferred,functions:[],backupRunId:1,restoreDrill:{runId:1,artifactId:2,artifactDigest:'sha256:'+'a'.repeat(64)}},baseSha:base,deployFunctions:[],authDeploy:false,retiredFunctions:[],appliedDecisionFeedbackIdentity:{status:'APPLIED_AND_VERIFIED'}};
 assert.deepEqual(scopeAnalyticsPageviewsMigrations(request).pendingMigrations,[migration]);
 for(const patch of [{appliedDecisionFeedbackIdentity:null},{authDeploy:true},{deployFunctions:['decision-v13']},{pending:[...request.pending,target]},{scope:{...request.scope,migrations:[{...migration,sha256:'f'.repeat(64)}]}}])assert.throws(()=>scopeAnalyticsPageviewsMigrations({...request,...patch}));
 const root=new URL('../..',import.meta.url).pathname;
 const plan={...request,pendingMigrations:[migration],deferredMigrations:deferred,isolatedResearchScope:request.scope,authConfig:{deploy:false}};
 const output=mkdtempSync(join(tmpdir(),'backyrd-admin-feedback-workspace-'));
 prepareResearchMigrationWorkspace(plan,root,output);
 assert.ok(existsSync(join(output,migration.path)));
 for(const row of deferred)assert.equal(existsSync(join(output,row.path)),false);
});

test('Decision feedback identity repair permits only its exact migration after the original feedback release', async () => {
 const {DECISION_FEEDBACK_IDENTITY_SCOPE:contractVersion,DECISION_FEEDBACK_IDENTITY_MIGRATION:migration,scopeAnalyticsPageviewsMigrations}=await import('./isolated-research-migration.mjs');
 const request={pending:[...deferred,migration],scope:{contractVersion,executionAuthorized:false,baseSha:base,migrations:[migration],deferredMigrations:deferred,functions:[],backupRunId:1,restoreDrill:{runId:1,artifactId:2,artifactDigest:'sha256:'+'a'.repeat(64)}},baseSha:base,deployFunctions:[],authDeploy:false,retiredFunctions:[],appliedDecisionProductFeedback:{status:'APPLIED_AND_VERIFIED'}};
 assert.deepEqual(scopeAnalyticsPageviewsMigrations(request).pendingMigrations,[migration]);
 for(const patch of [{appliedDecisionProductFeedback:null},{authDeploy:true},{deployFunctions:['decision-v13']},{pending:[...request.pending,target]},{scope:{...request.scope,migrations:[{...migration,sha256:'f'.repeat(64)}]}}])assert.throws(()=>scopeAnalyticsPageviewsMigrations({...request,...patch}));
 const root=new URL('../..',import.meta.url).pathname;
 const plan={...request,pendingMigrations:[migration],deferredMigrations:deferred,isolatedResearchScope:request.scope,authConfig:{deploy:false}};
 const output=mkdtempSync(join(tmpdir(),'backyrd-feedback-identity-workspace-'));
 prepareResearchMigrationWorkspace(plan,root,output);
 assert.ok(existsSync(join(output,migration.path)));
 for(const row of deferred)assert.equal(existsSync(join(output,row.path)),false);
 assert.throws(()=>prepareResearchMigrationWorkspace({...plan,appliedDecisionProductFeedback:null},root,mkdtempSync(join(tmpdir(),'backyrd-feedback-identity-denied-'))),/scope_invalid/);
});

test('Decision product feedback release permits exactly the bounded SQL after the context timeout receipt', async () => {
 const {DECISION_PRODUCT_FEEDBACK_SCOPE:contractVersion,DECISION_PRODUCT_FEEDBACK_MIGRATION:migration,scopeAnalyticsPageviewsMigrations}=await import('./isolated-research-migration.mjs');
 const request={pending:[...deferred,migration],scope:{contractVersion,executionAuthorized:false,baseSha:base,migrations:[migration],deferredMigrations:deferred,functions:[],backupRunId:1,restoreDrill:{runId:1,artifactId:2,artifactDigest:'sha256:'+'a'.repeat(64)}},baseSha:base,deployFunctions:[],authDeploy:false,retiredFunctions:[],appliedDecisionContextTimeout:{status:'APPLIED_AND_VERIFIED'}};
 assert.deepEqual(scopeAnalyticsPageviewsMigrations(request).pendingMigrations,[migration]);
 for(const patch of [{appliedDecisionContextTimeout:null},{authDeploy:true},{deployFunctions:['decision-v13']},{pending:[...request.pending,target]},{scope:{...request.scope,migrations:[{...migration,sha256:'f'.repeat(64)}]}}])assert.throws(()=>scopeAnalyticsPageviewsMigrations({...request,...patch}));
});

test('failure diagnosis release binds exact SQL, prior activity, restore and both runtimes; excludes Booking', async () => {
 const {NUKNUK_FAILURE_SCOPE,NUKNUK_FAILURE_MIGRATION:migration,scopeNuknukActivityMigrations,nuknukFailureAppliedReceipt}=await import('./isolated-research-migration.mjs');
 const functions=['decision-admin-diagnostic','decision-v13'];
 const restoreDrill={runId:2,artifactId:3,artifactDigest:'sha256:'+'a'.repeat(64)};
 const scope={contractVersion:NUKNUK_FAILURE_SCOPE,executionAuthorized:false,baseSha:base,migrations:[migration],deferredMigrations:deferred,functions,backupRunId:1,restoreDrill};
 const request={pending:[...deferred,migration],scope,baseSha:base,deployFunctions:functions,authDeploy:false,retiredFunctions:[],appliedNuknukActivity:{verified:true}};
 assert.deepEqual(scopeNuknukActivityMigrations(request).pendingMigrations,[migration]);
 for(const patch of [{pending:[...request.pending,target]},{pending:[...deferred,{...migration,sha256:'b'.repeat(64)}]},{pending:[migration]},{authDeploy:true},{retiredFunctions:['old']},{deployFunctions:[...functions,'weather-context']},{deployFunctions:[]},{appliedNuknukActivity:null},{scope:{...scope,restoreDrill:null}},{scope:{...scope,executionAuthorized:true}},{scope:{...scope,baseSha:'b'.repeat(40)}},{scope:{...scope,deferredMigrations:[]}}])assert.throws(()=>scopeNuknukActivityMigrations({...request,...patch}));
 const root=new URL('../..',import.meta.url).pathname;
 const output=mkdtempSync(join(tmpdir(),'backyrd-failure-release-'));
 prepareResearchMigrationWorkspace({...scopeNuknukActivityMigrations(request),baseSha:base,deployFunctions:functions,authConfig:null,appliedNuknukActivity:request.appliedNuknukActivity},root,output);
 assert.equal(readFileSync(join(output,migration.path),'utf8'),readFileSync(join(root,migration.path),'utf8'));
 for(const item of deferred)assert.equal(existsSync(join(output,item.path)),false);
 const receipt={status:'APPLIED_AND_VERIFIED',migration,sourceSha:'b'.repeat(40),deploymentRunId:1,manifestHash:'c'.repeat(64)};
 const state={supabase:{nuknukFailureDiagnosticsRelease:receipt}};
 assert.equal(nuknukFailureAppliedReceipt(state,p=>readFileSync(join(root,p)),()=>true),receipt);
 assert.throws(()=>nuknukFailureAppliedReceipt(state,p=>readFileSync(join(root,p)),()=>false));
 assert.deepEqual(scopeNuknukActivityMigrations({...request,pending:deferred,appliedNuknukFailure:receipt}).pendingMigrations,[]);
});

test('Mood learning release binds only its SQL, verified prior release, restore and two authenticated runtimes',async()=>{
 const {MOOD_LEARNING_SCOPE,MOOD_LEARNING_MIGRATION:migration,scopeNuknukActivityMigrations,moodLearningAppliedReceipt}=await import('./isolated-research-migration.mjs');
 const functions=['decision-admin-diagnostic','decision-v13'];
 const proof={runId:2,artifactId:3,artifactDigest:'sha256:'+'a'.repeat(64)};
 const scope={contractVersion:MOOD_LEARNING_SCOPE,executionAuthorized:false,baseSha:base,migrations:[migration],deferredMigrations:deferred,functions,backupRunId:1,restoreDrill:proof};
 const request={pending:[...deferred,migration],scope,baseSha:base,deployFunctions:functions,authDeploy:false,retiredFunctions:[],appliedNuknukFailure:{verified:true}};
 assert.deepEqual(scopeNuknukActivityMigrations(request).pendingMigrations,[migration]);
 for(const patch of [{pending:[migration]},{pending:[...request.pending,target]},{pending:[...deferred,{...migration,sha256:'b'.repeat(64)}]},{authDeploy:true},{retiredFunctions:['old']},{deployFunctions:[...functions,'generate-data-export']},{deployFunctions:[]},{appliedNuknukFailure:null},{scope:{...scope,restoreDrill:null}},{scope:{...scope,executionAuthorized:true}}])assert.throws(()=>scopeNuknukActivityMigrations({...request,...patch}));
 const root=new URL('../..',import.meta.url).pathname;
 const receipt={status:'APPLIED_AND_VERIFIED',migration,sourceSha:'b'.repeat(40),deploymentRunId:1,manifestHash:'c'.repeat(64)};
 assert.equal(moodLearningAppliedReceipt({supabase:{moodUserLearningRelease:receipt}},p=>readFileSync(join(root,p)),()=>true),receipt);
 assert.throws(()=>moodLearningAppliedReceipt({supabase:{moodUserLearningRelease:receipt}},p=>readFileSync(join(root,p)),()=>false));
 assert.deepEqual(scopeNuknukActivityMigrations({...request,pending:deferred,appliedMoodLearning:receipt}).pendingMigrations,[]);
 const output=mkdtempSync(join(tmpdir(),'backyrd-mood-release-'));
 prepareResearchMigrationWorkspace({...scopeNuknukActivityMigrations(request),baseSha:base,deployFunctions:functions,authConfig:null,appliedNuknukFailure:request.appliedNuknukFailure},root,output);
 assert.equal(readFileSync(join(output,migration.path),'utf8'),readFileSync(join(root,migration.path),'utf8'));
 for(const item of deferred)assert.equal(existsSync(join(output,item.path)),false);
});

test('Mood learning release uses the existing protected backup and restore workflow branch',()=>{
 const source=readFileSync(new URL('../../.github/workflows/supabase-production.yml',import.meta.url),'utf8');
 const archiveCondition=source.split('\n').find(line=>line.includes('.isolatedResearchScope.contractVersion | IN('));
 assert.ok(archiveCondition?.includes('"backyrd.mood-user-learning-delivery-scope@1.0"'));
 assert.match(source,/verifyNuknukActivityRestore/);
});
