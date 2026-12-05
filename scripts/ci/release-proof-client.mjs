import { execFileSync } from 'node:child_process';
import { mkdtempSync,readFileSync,rmSync,existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runtimeInput,backendPaths } from './release-runtime-input.mjs';
export const REPO='PhiluLan/backyrd';
export const gh=values=>execFileSync('gh',values,{encoding:'utf8',maxBuffer:15*1024*1024});
export const api=path=>JSON.parse(gh(['api',`repos/${REPO}/${path}`]));
export function assertGreenMain(root,sourceSha){
 if(!/^[a-f0-9]{40}$/.test(sourceSha??''))throw Error('release_exact_source_required');
 execFileSync('git',['merge-base','--is-ancestor',sourceSha,'refs/remotes/origin/main'],{cwd:root,stdio:'ignore'});
 const runs=JSON.parse(gh(['run','list','--repo',REPO,'--workflow','risk-gate.yml','--commit',sourceSha,'--event','push','--status','success','--json','databaseId','--limit','5']));
 if(!runs.length)throw Error('release_green_main_required');return runs[0].databaseId;
}
export function assertGreenPreview(sourceSha, runId) {
 if(!/^[a-f0-9]{40}$/.test(sourceSha??'')||!/^\d+$/.test(String(runId)))throw Error('preview_exact_source_and_run_required');
 const run=api(`actions/runs/${runId}`),jobs=api(`actions/runs/${runId}/jobs?per_page=100`).jobs;
 if(run.repository?.full_name!==REPO||run.event!=='pull_request'||run.path!=='.github/workflows/risk-gate.yml'||run.head_sha!==sourceSha||run.status!=='completed'||run.conclusion!=='success'||!jobs.some(job=>job.name==='Risk-based merge gate'&&job.status==='completed'&&job.conclusion==='success'))throw Error('preview_green_candidate_required');
 return Number(runId);
}
export function downloadDeploymentProof(runId){
 if(!/^\d+$/.test(String(runId)))throw Error('release_run_id_invalid');
 const deployment=api(`actions/runs/${runId}`);
 if(deployment.repository?.full_name!==REPO||deployment.event!=='workflow_dispatch'||deployment.path!=='.github/workflows/supabase-production.yml'||deployment.head_branch!=='main'||deployment.status!=='completed'||deployment.conclusion!=='success')throw Error('release_backend_run_untrusted');
 const artifacts=api(`actions/runs/${runId}/artifacts`).artifacts.filter(row=>/^supabase-production-[a-f0-9]{40}$/.test(row.name)&&!row.expired);
 if(artifacts.length!==1)throw Error('release_backend_audit_missing');
 const dir=mkdtempSync(join(tmpdir(),'release-proof-'));
 try{
  gh(['run','download',String(runId),'--repo',REPO,'--name',artifacts[0].name,'--dir',join(dir,'audit')]);
  const audit=JSON.parse(readFileSync(join(dir,'audit/result.json'))),authority=JSON.parse(readFileSync(join(dir,'audit/release-authority.json')));
  const sourceSha=audit.canonicalMainSha;
  // The successful deployment's own authority is immutable, not caller text.
  if(authority.canonicalMainSha!==sourceSha)throw Error('release_audit_authority_mismatch');
  const plan=JSON.parse(readFileSync(join(dir,'audit/plan.json')));
  if(plan.canonicalMainSha!==sourceSha||plan.planHash!==audit.planHash)throw Error('release_audit_plan_mismatch');
  const certPath=join(dir,'audit/certification.json');
  const certification=existsSync(certPath)?JSON.parse(readFileSync(certPath)):null;
  return {deployment,authority,audit,plan,certification,sourceSha,runId:Number(runId)};
 }finally{rmSync(dir,{recursive:true,force:true});}
}
export function verifyBackendReady({root,sourceSha,proof}){
 if(runtimeInput(root,sourceSha,backendPaths)!==runtimeInput(root,proof.sourceSha,backendPaths))throw Error('release_backend_dependencies_not_live');
 const {auditHash,...body}=proof.audit;
 // Reuse the same independent audit integrity checks as receipt publication.
 const cryptoHash=execHash(body);
 if(proof.audit.result!=='PASS'||auditHash!==cryptoHash)throw Error('release_backend_audit_invalid');
 return {status:'BACKEND_VERIFIED',sourceSha:proof.sourceSha,runId:proof.runId,auditHash};
}
import{createHash}from'node:crypto';
const execHash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function findBackendProof({root,sourceSha,runId}){
 const runs=JSON.parse(gh(['run','list','--repo',REPO,'--workflow','supabase-production.yml','--event','workflow_dispatch','--json','databaseId,status,conclusion','--limit','12']));
 for(const row of runs){
  if(row.status!=='completed'||row.conclusion!=='success')throw Error('release_backend_unsettled_latest_attempt');
  const proof=downloadDeploymentProof(row.databaseId);
  if(proof.audit.result==='NO_RUNTIME_DEPLOY')continue;
  if(runId&&Number(runId)!==proof.runId)throw Error('release_backend_proof_is_not_latest');
  verifyBackendReady({root,sourceSha,proof});return proof;
 }
 throw Error('release_backend_dependencies_not_live');
}
