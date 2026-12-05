import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyCandidateProducer } from './promote-tested-artifact.mjs';
const sourceSha='a'.repeat(40),repository='PhiluLan/backyrd', now=Date.now();
const run={repository:{full_name:repository},event:'pull_request',path:'.github/workflows/risk-gate.yml',head_sha:sourceSha,status:'completed',conclusion:'success'};
const jobs=['Product release certification','Risk-based merge gate'].map(name=>({name,status:'completed',conclusion:'success',completed_at:new Date(now-1000).toISOString()}));
const verify=(r=run,j=jobs)=>verifyCandidateProducer({run:r,jobs:j,sourceSha,repository,now});
test('only actual recent successful PR execution supplies Main evidence',()=>assert.doesNotThrow(()=>verify()));
for(const patch of [{event:'push'},{conclusion:'failure'},{head_sha:'b'.repeat(40)},{path:'.github/workflows/other.yml'},{repository:{full_name:'evil/repo'}}])test('rejects untrusted producer '+JSON.stringify(patch),()=>assert.throws(()=>verify({...run,...patch})));
for(const conclusion of ['skipped','failure','cancelled'])test('cannot inherit '+conclusion+' Product job',()=>assert.throws(()=>verify(run,[{...jobs[0],conclusion},jobs[1]])));
test('stale/future/missing execution never counts as current proof',()=>{
 for(const time of [now-25*3600*1000,now+60000,NaN])assert.throws(()=>verify(run,[{...jobs[0],completed_at:Number.isNaN(time)?null:new Date(time).toISOString()},jobs[1]]));
 assert.throws(()=>verify(run,[jobs[1]]));
});
import { mkdtempSync,mkdirSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { productTestInput } from './product-test-input.mjs';
test('runtime, lockfile, native asset, safety test, workflow and policy changes all invalidate Main reuse',()=>{
 const root=mkdtempSync(join(tmpdir(),'protected-release-input-'));
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 try{
  git(['init','-qb','main']);git(['config','user.email','test@example.invalid']);git(['config','user.name','Test']);
  writeFileSync(join(root,'initial'),'one');git(['add','.']);git(['commit','-qm','base']);const base=git(['rev-parse','HEAD']),original=productTestInput(root,base);
  for(const path of ['mobile/app/index.tsx','package-lock.json','mobile/assets/native.png','supabase/tests/safety.sql','.github/workflows/risk-gate.yml','delivery/change-policy.json','AGENTS.md']){
   mkdirSync(dirname(join(root,path)),{recursive:true});writeFileSync(join(root,path),'changed');git(['add',path]);git(['commit','-qm',path]);assert.notEqual(productTestInput(root,'HEAD'),original);git(['reset','--hard',base]);
  }
  const path='docs/operations/releases/factual.md';mkdirSync(dirname(join(root,path)),{recursive:true});writeFileSync(join(root,path),'actual measurement');git(['add',path]);git(['commit','-qm','report']);assert.equal(productTestInput(root,'HEAD'),original);
 }finally{rmSync(root,{recursive:true,force:true});}
});
