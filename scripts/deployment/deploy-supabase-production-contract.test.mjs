import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Production migration deployment links the bound project and reuses exact scope verification", async () => {
  const script = await readFile(
    new URL("./deploy-supabase-production.sh", import.meta.url),
    "utf8",
  );
  const link = script.indexOf("supabase link --project-ref hjgcrrzfjchzqoegcywn");
  const dryRun = script.indexOf('"${migration_cli[@]}" db push --dry-run');
  const verify = script.indexOf("verify-supabase-migration-dry-run.mjs");
  const apply = script.indexOf('"${migration_cli[@]}" db push --yes');

  assert.ok(link >= 0);
  assert.ok(link < dryRun);
  assert.ok(dryRun < verify);
  assert.ok(verify < apply);
  assert.match(script, /isolated-research-migration\.mjs/);
  assert.match(script, /\.pendingMigrations \/\/ \.migrations/);
});

test("Production deployment remains explicit-manual and canonical-main-only", async () => {
  const workflow = await readFile(
    new URL("../../.github/workflows/supabase-production.yml", import.meta.url),
    "utf8",
  );
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /canonical_main_sha:/);
  assert.match(workflow, /release_confirmation:/);
  assert.match(workflow, /github\.event_name == 'workflow_dispatch' && inputs\.release_confirmation == 'DEPLOY_SUPABASE_PRODUCTION'/);
  assert.doesNotMatch(workflow, /github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /verify-manual-production-release\.mjs/);
  assert.match(workflow, /AWAITING_EXPLICIT_RELEASE/);
  assert.match(workflow, /release-authority\.json/);
  assert.match(workflow, /--assert-canonical-main/);
  assert.equal((workflow.match(/BACKYRD_CANONICAL_MAIN_SHA: \$\{\{ inputs\.canonical_main_sha \}\}/g) ?? []).length, 2);
  assert.doesNotMatch(workflow, /\n\s+GITHUB_SHA: \$\{\{ inputs\.canonical_main_sha \}\}/);
  const planner = await readFile(new URL("./supabase-production-plan.mjs", import.meta.url), "utf8");
  const deploy = await readFile(new URL("./deploy-supabase-production.sh", import.meta.url), "utf8");
  assert.match(planner, /BACKYRD_CANONICAL_MAIN_SHA \?\? process\.env\.GITHUB_SHA/);
  assert.match(deploy, /BACKYRD_CANONICAL_MAIN_SHA:-\$\{GITHUB_SHA:-\}/);
});

test("Production workflow is manual-only and retains the source-aware plan", async () => {
  const workflow = await readFile(
    new URL("../../.github/workflows/supabase-production.yml", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(workflow, /push:\n\s+branches: \[main\]/);
  assert.match(workflow, /Build auditable deployment plan/);
  assert.match(workflow, /Retain deployment plan and gate audit/);
  assert.equal((workflow.match(/run: bash scripts\/deployment\/deploy-supabase-production\.sh/g) ?? []).length, 1);
});

 test("Older approved SQL uses the same sealed push flags in dry-run and apply", async () => {
  const deploy=await readFile(new URL("./deploy-supabase-production.sh",import.meta.url),"utf8");
  const workflow=await readFile(new URL("../../.github/workflows/supabase-production.yml",import.meta.url),"utf8");
  assert.match(deploy,/db push --dry-run "\$\{migration_push_flags\[@\]\}"/);
  assert.match(deploy,/db push --yes "\$\{migration_push_flags\[@\]\}"/);
  assert.match(workflow,/db push --dry-run "\$\{migration_push_flags\[@\]\}"/);
  for(const text of [deploy,workflow]) {
    assert.match(text,/\.migrationPushFlags\[\]\?/);
    assert.match(text,/verify-supabase-migration-dry-run\.mjs/);
    assert.doesNotMatch(text,/db push[^\n]*--include-all/);
  }
 });

test('every registered archive-backed SQL scope receives the actual archive integrity check in Production', async()=>{
 const scopes=await import('./isolated-research-migration.mjs');
 const {MODERATION_INBOX_SCOPE,DECISION_RESULT_READ_SCOPE,REVIEW_ABUSE_HOLD_SCOPE,MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE,MODERATION_MEDIA_CUTOVER_SCOPE,MODERATION_CHAIN_SCOPE,MODERATION_MEDIA_SCOPE}=await import('./nuknuk-beta-feedback-release.mjs');
 const workflow=await readFile(new URL('../../.github/workflows/supabase-production.yml',import.meta.url),'utf8');
 const line=workflow.split('\n').find(line=>line.includes('.isolatedResearchScope.contractVersion | IN('));
 assert.ok(line,'archive-backed scope condition missing');
 for(const scope of [MODERATION_INBOX_SCOPE,DECISION_RESULT_READ_SCOPE,REVIEW_ABUSE_HOLD_SCOPE,MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE,MODERATION_MEDIA_CUTOVER_SCOPE,MODERATION_CHAIN_SCOPE,MODERATION_MEDIA_SCOPE]) assert.ok(line.includes(JSON.stringify(scope)), `${scope} must verify the actual restore archive`);
 for(const [name,scope] of Object.entries(scopes).filter(([name])=>name.endsWith('_SCOPE')))
  assert.ok(line.includes(JSON.stringify(scope)),`${name} must not skip archive verification`);
 const block=workflow.slice(workflow.indexOf(line),workflow.indexOf('supabase functions list',workflow.indexOf(line)));
 assert.match(block,/verifyNuknukActivityRestore/);
 assert.match(block,/artifact_digest/);
 assert.match(workflow,/age>24\*60\*60\*1000/);
});


test('all three moderation handlers deploy the exact sealed artifact',async()=>{
 const {MODERATION_CHAIN_FUNCTIONS}=await import('./nuknuk-beta-feedback-release.mjs');
 const script=await readFile(new URL('./deploy-supabase-production.sh',import.meta.url),'utf8');
 const condition=script.split('\n').find(line=>line.trimStart().startsWith('if test "$slug" =') && line.includes('test "$slug" = "decision-v13"'));
 assert.ok(condition);
 for(const slug of ['content-media',...MODERATION_CHAIN_FUNCTIONS]) assert.ok(condition.includes(`test "$slug" = "${slug}"`),`${slug} must use the certified artifact`);
 const block=script.slice(script.indexOf(condition),script.indexOf('supabase "${args[@]}"',script.indexOf(condition)));
 assert.match(block,/exact Function artifact missing/);
 assert.ok(block.includes('args=(--workdir "$BACKYRD_PRODUCT_RELEASE_ARTIFACT_DIR/bundle" "${args[@]}")'));
});

 test('media preparation verifies the restore archive for exactly its three-migration scope', async()=>{
  const {spawnSync}=await import('node:child_process');
  const {MODERATION_INBOX_SCOPE,DECISION_RESULT_READ_SCOPE,REVIEW_ABUSE_HOLD_SCOPE,MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE,MODERATION_MEDIA_CUTOVER_SCOPE,MODERATION_MEDIA_SCOPE,MODERATION_CHAIN_SCOPE}=await import('./nuknuk-beta-feedback-release.mjs');
  const workflow=await readFile(new URL('../../.github/workflows/supabase-production.yml',import.meta.url),'utf8');
  const line=workflow.split('\n').find(line=>line.includes('.isolatedResearchScope.contractVersion | IN('));
  const condition=line.match(/if jq -e '(.*)' supabase-production-plan\.json/)[1];
  for(const [scope,count,allowed] of [[MODERATION_INBOX_SCOPE,1,true],[MODERATION_INBOX_SCOPE,0,false],[MODERATION_INBOX_SCOPE,2,false],[DECISION_RESULT_READ_SCOPE,1,true],[DECISION_RESULT_READ_SCOPE,0,false],[DECISION_RESULT_READ_SCOPE,2,false],[REVIEW_ABUSE_HOLD_SCOPE,1,true],[REVIEW_ABUSE_HOLD_SCOPE,0,false],[REVIEW_ABUSE_HOLD_SCOPE,2,false],[MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE,1,true],[MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE,0,false],[MODERATION_MEDIA_SNAPSHOT_PREPARATION_SCOPE,2,false],[MODERATION_MEDIA_CUTOVER_SCOPE,1,true],[MODERATION_MEDIA_CUTOVER_SCOPE,0,false],[MODERATION_MEDIA_CUTOVER_SCOPE,2,false],[MODERATION_MEDIA_SCOPE,3,true],[MODERATION_MEDIA_SCOPE,1,false],[MODERATION_MEDIA_SCOPE,2,false],[MODERATION_MEDIA_SCOPE,4,false],[MODERATION_CHAIN_SCOPE,1,true],['unknown',3,false]]) {
   const result=spawnSync('jq',['-e',condition],{input:JSON.stringify({isolatedResearchScope:{contractVersion:scope},pendingMigrations:Array(count).fill({})}),encoding:'utf8'});
   assert.equal(result.status,allowed?0:1,`${scope}/${count}: ${result.stderr}`);
  }
 });


test('preserved Function guard binds canonical modes including the explicit media gateway mode',async()=>{
 const {spawnSync}=await import('node:child_process');const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const script=await readFile(new URL('./deploy-supabase-production.sh',import.meta.url),'utf8');
 const expression=script.match(/jq -e --slurpfile live deployment-audit\/functions-before\.json '([\s\S]*?)' "\$plan_path" >\/dev\/null/)[1];
 const folder=mkdtempSync(join(tmpdir(),'preserved-function-mode-')),file=join(folder,'live.json'),hash='a'.repeat(64);
 const fixture=(verifyJwt,explicit=true)=>({functions:[{slug:verifyJwt?'existing-private':'content-media',deploy:false,verifyJwt}],isolatedResearchScope:{preservedProductFunctionReceipt:{functions:[{slug:verifyJwt?'existing-private':'content-media',version:1,bundleHash:hash,...(explicit?{verifyJwt}: {})}]}}});
 const live=plan=>plan.functions.map(f=>({slug:f.slug,status:'ACTIVE',verify_jwt:f.verifyJwt,version:2,ezbr_sha256:hash}));
 const check=(plan,rows)=>{writeFileSync(file,JSON.stringify(rows));return spawnSync('jq',['-e','--slurpfile','live',file,expression],{input:JSON.stringify(plan),encoding:'utf8'});};
 try{
  for(const [mode,explicit]of [[true,true],[true,false],[false,true]]){const plan=fixture(mode,explicit);assert.equal(check(plan,live(plan)).status,0);}
  const undeclared=fixture(false,false);assert.notEqual(check(undeclared,live(undeclared)).status,0,'JWT-off requires an explicit preserved receipt');
  for(const mutate of [p=>p.functions[0].verifyJwt=true,p=>p.functions[0].deploy=true,p=>p.functions.pop(),p=>p.isolatedResearchScope.preservedProductFunctionReceipt.functions[0].verifyJwt=true,p=>p.isolatedResearchScope.preservedProductFunctionReceipt.functions[0].bundleHash='not-a-hash']){const plan=fixture(false),rows=live(plan);mutate(plan);assert.notEqual(check(plan,rows).status,0);}
  for(const mutate of [rows=>rows[0].verify_jwt=true,rows=>rows[0].status='INACTIVE',rows=>rows[0].ezbr_sha256='b'.repeat(64),rows=>rows[0].version=0,rows=>rows[0].version='2',rows=>rows.pop()]){const plan=fixture(false),rows=live(plan);mutate(rows);assert.notEqual(check(plan,rows).status,0);}
  const research=fixture(false);research.isolatedResearchScope.researchWorkerReceipt=research.isolatedResearchScope.preservedProductFunctionReceipt;delete research.isolatedResearchScope.preservedProductFunctionReceipt;
  assert.equal(check(research,live(research)).status,0);const wrong=live(research);wrong[0].verify_jwt=true;assert.notEqual(check(research,wrong).status,0);
  const codeOnly=fixture(false);codeOnly.codeOnlyDeliveryScope=codeOnly.isolatedResearchScope;delete codeOnly.isolatedResearchScope;assert.equal(check(codeOnly,live(codeOnly)).status,0);
 }finally{rmSync(folder,{recursive:true,force:true});}
});
