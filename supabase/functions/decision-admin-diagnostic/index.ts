import { DecisionDiagnosticFailure, runtimeFailure, safeFailureCause, nuknukFailureDiagnostic } from "../../../packages/decision-vnext-core/dist/product-failure-diagnostics.js";
import {createClient} from 'npm:@supabase/supabase-js@2.112.4';
import type { NuknukActivityOverview } from '../../../packages/decision-vnext-core/dist/admin-nuknuk-activity.js';
import {checkAdminNuknukStatus} from '../../../packages/decision-vnext-core/dist/admin-nuknuk-status.js';
import {createAdminDiagnosticHandler,resolveAdminDiagnosticCase,DIAGNOSTIC_REFERENCE} from '../../../packages/decision-vnext-core/dist/admin-diagnostic.js';
import {createDecisionProductProductionPorts,createDecisionProductRpcEvaluationProvider,createDecisionProductRpcInteractionAuthorityProvider,createDecisionProductRpcLearningPort,type DecisionProductRpcClient,type DecisionProductProductionConfiguration} from '../../../packages/decision-vnext-core/dist/product-decision-production-adapter.js';
import {createDecisionProductNuknukProvider} from '../../../packages/decision-vnext-core/dist/product-nuknuk-provider.js';
import {buildDecisionProductExecution,DecisionProductError} from '../../../packages/decision-vnext-core/dist/product-decision.js';
import {DecisionProductEvaluationSchema} from '../../../packages/decision-vnext-core/dist/product-v1-contracts.js';
import type {LibrarianSearchResult} from '../../../packages/decision-vnext-core/dist/product-librarian-matching.js';

const required=(name:string):string=>{const value=Deno.env.get(name);if(!value)throw Error(`diagnostic_configuration_missing:${name}`);return value;};
function configuration():DecisionProductProductionConfiguration{
 // Shared production ports require numeric quota configuration. Their quota
 // port is never called by this Admin-only diagnostic; consumer policy is unchanged.
 return {identity:{releaseHash:required('BACKYRD_DECISION_VNEXT_RELEASE_HASH'),artifactHash:required('BACKYRD_DECISION_VNEXT_ARTIFACT_HASH'),sourceSetHash:required('BACKYRD_DECISION_VNEXT_SOURCE_SET_HASH'),controlGeneration:Number(Deno.env.get('BACKYRD_DECISION_VNEXT_CONTROL_GENERATION')??'1')},rateLimitOperation:'decision_admin_diag_v1',rateLimitSubjectKeyVersion:required('BACKYRD_DECISION_VNEXT_RATE_LIMIT_KEY_VERSION'),rateLimitSubjectKey:required('BACKYRD_DECISION_VNEXT_RATE_LIMIT_KEY'),idempotencyKeyVersion:required('BACKYRD_DECISION_VNEXT_IDEMPOTENCY_KEY_VERSION'),idempotencyKey:required('BACKYRD_DECISION_VNEXT_IDEMPOTENCY_KEY'),subjectMinuteLimit:20,subjectDayLimit:20,globalMinuteLimit:20,globalDayLimit:20,timeoutMilliseconds:30000,maxRequestBytes:1024};
}

Deno.serve(async(request:Request)=>{
 try{
  const url=required('SUPABASE_URL');
  const service=createClient(url,required('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
  const config=configuration();
  let capturedContext:Record<string,unknown>|null=null;
  let usage:unknown=null;
  let modelCalls=0;
  let reference:{now:string;timezone:'Europe/Zurich'}=DIAGNOSTIC_REFERENCE;
  let searchTrace:LibrarianSearchResult|null=null;
  const rpc:DecisionProductRpcClient={async rpc(name,parameters,signal){
   const result=await service.rpc(name,parameters as Record<string,unknown>).abortSignal(signal);
   if(!result.error&&['backyrd_decision_vnext_product_context_v6','backyrd_decision_vnext_product_context_v7','backyrd_decision_vnext_product_context_v8'].includes(name)){
    if(!result.data||typeof result.data!=='object'||Array.isArray(result.data))throw Error('diagnostic_context_invalid');
    capturedContext=result.data as Record<string,unknown>;
   }
   return {data:result.data,error:result.error?{message:'diagnostic_rpc_unavailable'}:null};
  }};
  const evaluationProvider=createDecisionProductRpcEvaluationProvider(rpc,{meaningRequired:true,onSearch:(result)=>{searchTrace=result;}});
  const ports=createDecisionProductProductionPorts({rpc,configuration:config,evaluationProvider,interactionAuthority:createDecisionProductRpcInteractionAuthorityProvider(rpc),learningPort:createDecisionProductRpcLearningPort(rpc,config.identity),authClient:{async getUser(token,signal){const r=await service.auth.getUser(token);if(signal.aborted)return {user:null,error:{message:'aborted'}};return {user:r.data.user?{id:r.data.user.id,role:r.data.user.role,is_anonymous:r.data.user.is_anonymous,banned_until:r.data.user.banned_until}:null,error:r.error?{message:'invalid_session'}:null};}},understandingProvider:(request, actor, signal)=>createDecisionProductNuknukProvider({
    endpoint:required('BACKYRD_NUKNUK_ENDPOINT'),apiKey:required('BACKYRD_NUKNUK_API_KEY'),
    model:required('BACKYRD_NUKNUK_MODEL'),searchProfile:'r12',fastSimpleSearch:true,repairCompactMeaning:true,
    now:()=>new Date(reference.now),onModelCall:()=>{modelCalls++;},
  })(request, actor, signal)});
  const handler=createAdminDiagnosticHandler({authenticate:(token,signal)=>ports.auth.authenticate(token,signal),isAdmin:async(token,signal)=>{
   // Authorization is checked using the caller's verified session, never a service-role assertion.
   const caller=createClient(url,required('SUPABASE_ANON_KEY'),{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${token}`}}});
   const result=await caller.rpc('admin_is_admin_v1').abortSignal(signal);
   return !result.error&&result.data===true;
  },nuknukActivity:async(signal)=>{
   const {data,error}=await service.rpc('backyrd_nuknuk_activity_overview_v1').abortSignal(signal);
   if(error || !data || typeof data !== 'object' || !Array.isArray(data.recent)) throw Error('nuknuk_activity_unavailable');
   return data as NuknukActivityOverview;
  },nuknukStatus:(check,signal)=>checkAdminNuknukStatus({
    provider:'nuknuk',
    aiEnabled:Deno.env.get('BACKYRD_DECISION_AI_INTENT_ENABLED')==='true',
    personalUser:Deno.env.get('BACKYRD_NUKNUK_PERSONAL_USER_ID'),
    endpoint:Deno.env.get('BACKYRD_NUKNUK_ENDPOINT'),
    apiKey:Deno.env.get('BACKYRD_NUKNUK_API_KEY'),
    model:Deno.env.get('BACKYRD_NUKNUK_MODEL'),
  },check,signal),checkControl:async(signal)=>{await ports.control.assertBoundary('RATE_LIMIT',signal);},diagnose:async(input,actor,signal)=>{
   const selected=resolveAdminDiagnosticCase(input);reference=selected.reference;
   const index=selected.caseIndex;
   const started=performance.now();const id=crypto.randomUUID();
   const productRequest={contractVersion:'backyrd.decision-vnext.product-request@1.0' as const,requestId:id,idempotencyKey:id,naturalLanguage:selected.query,includeEvents:true,explicit:{targetCity:'Basel',targetCityRole:'SEARCH_CONTEXT' as const,moods:[]},alternativeRequested:false,previouslyPresentedCandidateIds:[],rejectedCandidateIds:[]};
   let failureStage: 'INTERPRETATION' | 'EVALUATION' | 'RESPONSE_BUILD' | 'FINAL_OUTPUT' = 'INTERPRETATION';
   try {
   await ports.control.assertBoundary('INTERPRETATION',signal);
   const modelStarted=performance.now();
   if(!ports.understand)throw Error('diagnostic_provider_missing');
   const meaning=await ports.understand(productRequest,actor,signal);
   const modelMs=performance.now()-modelStarted;
   console.info("admin_diagnostic_stage:model_complete");
   failureStage = 'EVALUATION';
   await ports.control.assertBoundary('EVALUATION',signal);
   const evaluationStarted=performance.now();
   const evaluated=await ports.evaluate(productRequest,actor,signal,meaning);
   const evaluationMs=performance.now()-evaluationStarted;
   console.info("admin_diagnostic_stage:evaluation_complete");
   failureStage = 'RESPONSE_BUILD';
   const evaluation=DecisionProductEvaluationSchema.parse(evaluated.evaluation);
   const rankingStarted=performance.now();
   const execution=buildDecisionProductExecution({request:productRequest,actor,...evaluated});
   const rankingMs=performance.now()-rankingStarted;
   // Observe the actual search once; do not repeat expensive catalog matching.
   const context=capturedContext as Record<string,unknown>|null;
   const search=searchTrace as LibrarianSearchResult|null;
   if(!context||!Array.isArray(context.worldSnapshots)||!search)throw Error('diagnostic_context_not_captured');
   if(search.ranked.length+search.excluded.length+search.unresolved.length!==evaluation.candidates.length)throw Error('diagnostic_candidate_trace_mismatch');
   const projection=execution.response.personalization;
   failureStage = 'FINAL_OUTPUT';
   await ports.control.assertBoundary('FINAL_OUTPUT',signal);
   return {contractVersion:'backyrd.admin-decision-diagnostic@1.0',caseIndex:index,query:productRequest.naturalLanguage,reference,request:productRequest,meaning,search,response:execution.response,projection,usage,timings:{modelMs,evaluationMs,rankingMs,totalDiagnosticMs:performance.now()-started},runtime:{provider:'nuknuk',model:required('BACKYRD_NUKNUK_MODEL'),modelCalls,sourceSetHash:config.identity.sourceSetHash,evaluatorVersion:evaluation.evaluatorVersion,catalogProfiles:context.worldSnapshots.length,eventOccurrences:Array.isArray(context.eventOccurrences)?context.eventOccurrences.length:0,evaluatedCandidates:evaluation.candidates.length},boundaries:{adminAuthorized:true,learningPersisted:false,decisionPersisted:false,spotDataChanged:false,searchObservedWithoutRepeat:true,authenticationExecuted:true,adminTestQuotaApplied:false}};
   } catch(error) {
     const code = signal.aborted ? 'REQUEST_TIMEOUT' : error instanceof DecisionProductError ? error.code : 'DECISION_UNAVAILABLE';
     const report = { ...safeFailureCause(error instanceof DecisionProductError && error.diagnostic ? error.diagnostic : runtimeFailure(error,code,failureStage)), referenceId: crypto.randomUUID() };
     const diagnostic = nuknukFailureDiagnostic(report,code,{model:Deno.env.get('BACKYRD_NUKNUK_MODEL')??'',profile:'r12',weightsHash:Deno.env.get('BACKYRD_NUKNUK_WEIGHTS_HASH')});
     console.error(JSON.stringify({event:'admin_diagnostic_failure',stage:failureStage,diagnostic}));
     throw new DecisionDiagnosticFailure(failureStage,diagnostic,signal.aborted?504:error instanceof DecisionProductError?error.status:503);
   }
  }});
  return await handler(request);
 }catch{return new Response(JSON.stringify({error:'diagnostic_configuration_unavailable'}),{status:503,headers:{'content-type':'application/json','cache-control':'no-store'}});}
});
