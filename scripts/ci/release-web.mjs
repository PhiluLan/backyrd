#!/usr/bin/env node
import{readFileSync,writeFileSync,mkdirSync,existsSync}from'node:fs';
import{homedir}from'node:os';
import{resolve,join}from'node:path';
import{fileURLToPath}from'node:url';
import{execFileSync}from'node:child_process';
import{createHash}from'node:crypto';
import{assertGreenMain,assertGreenPreview,findBackendProof,verifyBackendReady}from'./release-proof-client.mjs';
import{runtimeInput}from'./release-runtime-input.mjs';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function webDeploymentRequest({config,surface,sourceSha,target='production'}){
 const project=config.projects[surface];
 if(!project||!['production','preview'].includes(target)||!/^[a-f0-9]{40}$/.test(sourceSha??''))throw Error('web_release_scope_invalid');
 return {name:project.name,project:project.id,...(target==='production'?{target}:{}),gitSource:{type:'github',repoId:config.repoId,ref:sourceSha,sha:sourceSha},meta:{backyrdReleaseSource:sourceSha,backyrdReleaseIntent:hash({project:project.id,target,sourceSha})}};
}
export function verifyWebDeployment({deployment,config,surface,sourceSha,target}){
 if(deployment.projectId!==config.projects[surface].id||(deployment.gitSource?.sha??deployment.meta?.githubCommitSha)!==sourceSha)throw Error('web_release_identity_mismatch');
 if(deployment.readyState!=='READY'||(target==='production'&&(deployment.target!=='production'||deployment.readySubstate!=='PROMOTED')))throw Error('web_release_not_serving');
 return {status:target==='production'?'PRODUCTION_VERIFIED':'PREVIEW_VERIFIED',sourceSha,deploymentId:deployment.id,url:`https://${deployment.url}`};
}
export function vercelClient(config,{fetchImpl=fetch}={}){
 const authPath=join(homedir(),'Library/Application Support/com.vercel.cli/auth.json');
 const token=()=>process.env.VERCEL_TOKEN??JSON.parse(readFileSync(authPath)).token;
 const request=async(path,body,refreshed=false)=>{
  const response=await fetchImpl(`https://api.vercel.com${path}${path.includes('?')?'&':'?'}teamId=${config.teamId}`,{method:body?'POST':'GET',headers:{authorization:`Bearer ${token()}`,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
  const data=await response.json();
  if(response.status===403&&data.error?.invalidToken&&!process.env.VERCEL_TOKEN&&!refreshed){execFileSync('npm',['exec','--yes','--package=vercel@68.6.0','--','vercel','whoami'],{stdio:'pipe'});return request(path,body,true);}
  if(!response.ok)throw Error('vercel_'+response.status+':'+(data.error?.code??'request_failed')+':'+(data.error?.message??''));
  return data;
 };
 return request;
}
export async function publishWeb({root,config,surface,sourceSha,target='production',execute=false,backendProof,client,onProgress=()=>{}}){
 if(target==='production')verifyBackendReady({root,sourceSha,proof:backendProof});
 const project=config.projects[surface];const request=webDeploymentRequest({config,surface,sourceSha,target});
 const remote=await client(`/v9/projects/${project.id}`);
 if(remote.id!==project.id||remote.accountId!==config.teamId||remote.rootDirectory!==project.root||remote.link?.repoId!==config.repoId)throw Error('web_project_binding_mismatch');
 if(!execute)return {status:'VERIFIED_NOT_DEPLOYED',request};
 const existing=await client(`/v6/deployments?projectId=${project.id}&limit=30`);
 let deployment=existing.deployments?.find(row=>row.meta?.backyrdReleaseIntent===request.meta.backyrdReleaseIntent&&!['ERROR','CANCELED'].includes(row.readyState));
 if(!deployment)deployment=await client('/v13/deployments',request);
 const id=deployment.id??deployment.uid;
 if(!/^dpl_[a-zA-Z0-9]+$/.test(id??''))throw Error('web_deployment_id_invalid');
 let lastState;
 for(;;){
  deployment=await client(`/v13/deployments/${id}`);
  if(deployment.readyState!==lastState){lastState=deployment.readyState;onProgress({id,state:lastState});}
  if(['ERROR','CANCELED'].includes(deployment.readyState))throw Error('web_deployment_failed:'+id);
  if(deployment.readyState==='READY')return verifyWebDeployment({deployment,config,surface,sourceSha,target});
  await new Promise(resolve=>setTimeout(resolve,5000));
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const args=Object.fromEntries(process.argv.slice(2).flatMap((key,i,all)=>key.startsWith('--')?[[key.slice(2),all[i+1]]]:[]));
  const root=process.cwd(),config=JSON.parse(readFileSync('delivery/web-release-projects.json'));
  execFileSync('git',['fetch','--no-tags','origin','+refs/heads/main:refs/remotes/origin/main'],{stdio:'pipe'});
  const target=args.target??'production';
  if(target==='preview'&&args['preview-run'])assertGreenPreview(args.sha,args['preview-run']);else assertGreenMain(root,args.sha);
  const proof=target==='production'?findBackendProof({root,sourceSha:args.sha,runId:args['backend-run']}):undefined;
  const result=await publishWeb({root,config,surface:args.surface,sourceSha:args.sha,target,execute:args.execute==='YES',backendProof:proof,client:vercelClient(config),onProgress:row=>console.log(JSON.stringify(row))});
  if(args.output){mkdirSync(resolve(args.output,'..'),{recursive:true});writeFileSync(args.output,JSON.stringify(result,null,2)+'\n');}
  console.log(JSON.stringify(result));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
