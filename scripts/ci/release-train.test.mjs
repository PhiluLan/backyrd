import test from 'node:test';
import assert from 'node:assert/strict';
import { runReleaseTrain, waitForWorkflow, dispatchedRun } from './release-train.mjs';
import { webDeploymentRequest, verifyWebDeployment, publishWeb } from './release-web.mjs';
import { readFileSync } from 'node:fs';
const sourceSha='a'.repeat(40),config=JSON.parse(readFileSync(new URL('../../delivery/web-release-projects.json',import.meta.url)));
const project=config.projects.admin;
function operations(events,fail){return Object.fromEntries(['backend','admin','web','ios'].map(surface=>[surface,async()=>{events.push(surface);if(fail===surface)throw Error('injected '+surface);return {status:surface==='backend'?'BACKEND_VERIFIED':'PRODUCTION_VERIFIED'};}]))}
test('verified backend precedes every dependent frontend',async()=>{
 const events=[],rows=[];const result=await runReleaseTrain({sourceSha,execute:true,operations:operations(events),record:row=>rows.push(structuredClone(row))});
 assert.deepEqual(events,['backend','admin','web','ios']);assert.equal(result.status,'RELEASE_VERIFIED');assert.equal(rows.at(-1).steps.length,4);
});
for(const surface of ['backend','admin','web'])test('failure stops release after '+surface,async()=>{const events=[];await assert.rejects(runReleaseTrain({sourceSha,execute:true,operations:operations(events,surface)}),/injected/);assert.deepEqual(events,['backend','admin','web'].slice(0,['backend','admin','web'].indexOf(surface)+1));});
test('a merely dispatched backend is no permission for frontend',async()=>{const events=[];const ops=operations(events);ops.backend=async()=>({status:'QUEUED'});await assert.rejects(runReleaseTrain({sourceSha,execute:true,operations:ops}),/not_verified/);assert.equal(events.length,0);});
test('preview and production pin exactly one project and commit',()=>{const preview=webDeploymentRequest({config,surface:'admin',sourceSha,target:'preview'});assert.equal(preview.project,project.id);assert.equal(preview.target,undefined);assert.equal(preview.gitSource.sha,sourceSha);assert.equal(preview.gitSource.ref,sourceSha);assert.equal(webDeploymentRequest({config,surface:'admin',sourceSha}).target,'production');for(const sha of ['main','a'.repeat(39)])assert.throws(()=>webDeploymentRequest({config,surface:'admin',sourceSha:sha}));});
const deployment={projectId:project.id,gitSource:{sha:sourceSha},readyState:'READY',readySubstate:'PROMOTED',target:'production',id:'dpl_abc',url:'verified.example'};
test('READY without promotion does not prove a live production site',()=>{assert.equal(verifyWebDeployment({deployment,config,surface:'admin',sourceSha,target:'production'}).status,'PRODUCTION_VERIFIED');for(const patch of [{projectId:'other'},{gitSource:{sha:'b'.repeat(40)}},{readySubstate:'STAGED'},{target:null},{readyState:'BUILDING'}])assert.throws(()=>verifyWebDeployment({deployment:{...deployment,...patch},config,surface:'admin',sourceSha,target:'production'}));});
test('production without verified backend cannot even contact Vercel',async()=>{let calls=0;await assert.rejects(publishWeb({root:'.',config,surface:'admin',sourceSha,execute:true,client:async()=>{calls++;}}));assert.equal(calls,0);});
test('preview resume reuses an existing intent instead of a duplicate deployment',async()=>{
 const request=webDeploymentRequest({config,surface:'admin',sourceSha,target:'preview'});let posts=0;
 const client=async(path,body)=>{if(body){posts++;throw Error('duplicate');}if(path.startsWith('/v9/projects/'))return {id:project.id,accountId:config.teamId,rootDirectory:project.root,link:{repoId:config.repoId}};if(path.startsWith('/v6/deployments'))return {deployments:[{id:'dpl_abc',meta:request.meta,readyState:'READY'}]};return {...deployment,target:null};};
 assert.equal((await publishWeb({root:'.',config,surface:'admin',sourceSha,target:'preview',execute:true,client})).deploymentId,'dpl_abc');assert.equal(posts,0);
});
test('Vercel quota failure is not converted into release success',async()=>{await assert.rejects(publishWeb({root:'.',config,surface:'admin',sourceSha,target:'preview',execute:true,client:async()=>{throw Error('quota');}}),/quota/);});
test('workflow wait requires actual completed success',async()=>{
 let i=0;const rows=[{status:'queued'},{status:'in_progress'},{status:'completed',conclusion:'success'}];assert.equal((await waitForWorkflow(123,{read:()=>rows[i++],pause:async()=>{}})).conclusion,'success');assert.equal(i,3);
 await assert.rejects(waitForWorkflow(123,{read:()=>({status:'completed',conclusion:'failure'})}),/failed/);
});
test('unknown dispatch response requires reconciliation, never blind redispatch',()=>{assert.equal(dispatchedRun('Created https://github.com/PhiluLan/backyrd/actions/runs/123'),'123');for(const value of ['', 'https://github.com/evil/repo/actions/runs/123'])assert.throws(()=>dispatchedRun(value),/reconcile/);});
test('automatic Git publication is disabled at both actual Vercel roots',()=>{for(const root of ['admin-dashboard','web'])assert.equal(JSON.parse(readFileSync(new URL(`../../${root}/vercel.json`,import.meta.url))).git.deploymentEnabled,false);});

test('promotion step belongs only to Product certification and all new guards run in delivery CI',()=>{
 const workflow=readFileSync(new URL('../../.github/workflows/risk-gate.yml',import.meta.url),'utf8');
 const [before,product]=workflow.split('\n  release-certification:');
 assert.doesNotMatch(before,/prior-product/);assert.match(product,/id: prior-product/);
 for(const path of ['promote-tested-artifact.test.mjs','release-train.test.mjs','prepare-sql-release.test.mjs','bounded-sql-release.test.mjs'])assert.ok(before.includes(path),path);
});
test('SQL receipt is generated only after the actual release succeeds; failure creates no applied state',async()=>{const events=[],ops=operations(events);ops.receipt=async()=>{events.push('receipt');return {status:'REVIEW_REQUIRED'};};await runReleaseTrain({sourceSha,execute:true,operations:ops});assert.deepEqual(events,['backend','admin','web','ios','receipt']);const failed=operations([], 'web');let receipts=0;failed.receipt=async()=>{receipts++;};await assert.rejects(runReleaseTrain({sourceSha,execute:true,operations:failed}));assert.equal(receipts,0);});
import { execFileSync } from 'node:child_process';
import { mkdtempSync,mkdirSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,dirname } from 'node:path';
import { sameSurface } from './release-train.mjs';
test('server-only changes do not publish iOS, but adding a real transitive consumer does',()=>{
 const root=mkdtempSync(join(tmpdir(),'release-client-dependencies-'));
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const write=(path,body)=>{mkdirSync(dirname(join(root,path)),{recursive:true});writeFileSync(join(root,path),body);};
 const commit=()=>{git(['add','.']);git(['commit','-qm','fixture']);return git(['rev-parse','HEAD']);};
 try{
  git(['init','-qb','main']);git(['config','user.email','test@example.invalid']);git(['config','user.name','Test']);
  write('mobile/package.json',JSON.stringify({dependencies:{'@backyrd/shared':'file:../packages/shared'}}));write('mobile/app.ts','import { a } from "../packages/shared/src/a";');
  write('packages/shared/package.json',JSON.stringify({name:'@backyrd/shared'}));write('packages/shared/src/a.ts','export const a=1;');
  write('packages/server/package.json',JSON.stringify({name:'@backyrd/server'}));write('packages/server/src/a.ts','export const server=1;');
  const base=commit();write('packages/server/src/a.ts','export const server=2;');const server=commit();assert.equal(sameSurface(root,'ios',server,base),true);
  write('packages/shared/src/a.ts','export { server as a } from "../../server/src/a";');const linked=commit();assert.equal(sameSurface(root,'ios',linked,server),false);
  write('packages/server/src/a.ts','export const server=3;');const changed=commit();assert.equal(sameSurface(root,'ios',changed,linked),false);
 }finally{rmSync(root,{recursive:true,force:true});}
});
