import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDecisionProductNuknukProvider} from '../dist/product-nuknuk-provider.js';
import {summarizeNuknukActivity} from '../dist/nuknuk-activity-summary.js';
const reference={now:'2026-12-01T17:00:00Z',timezone:'Europe/Zurich'};
const input=query=>({naturalLanguage:query,explicit:{targetCity:'Basel',targetCityRole:'SEARCH_CONTEXT',moods:[]},alternativeRequested:false,previouslyPresentedCandidateIds:[],rejectedCandidateIds:[]});
const options={endpoint:'https://nuknuk.fixture.test/v1/chat/completions',apiKey:'fixture-secret',model:'nuknuk-9b-r14',searchProfile:'r12',fastSimpleSearch:true,now:()=>new Date(reference.now)};

test('consumer and Admin diagnosis have no alternate provider or OpenAI credential dependency',()=>{
 for(const file of ['../../../supabase/functions/decision-v13/vnext-only.ts','../../../supabase/functions/decision-admin-diagnostic/index.ts']){
  const source=readFileSync(new URL(file,import.meta.url),'utf8');
  assert.doesNotMatch(source,/createDecisionProductLunaProvider|OPENAI_API_KEY|selectProductNuknuk/);
  assert.match(source,/createDecisionProductNuknukProvider/);
 }
});

test('different actors receive the same NukNuk path, including supported clarification answers',async()=>{
 const understand=createDecisionProductNuknukProvider({...options,fetchImpl:()=>assert.fail('bounded complete request must not call any provider')});
 for(const actor of [{userId:'actor-one'},{userId:'actor-two'}]){
  for(const [query,key,value]of[
   ['Essen gehen heute Abend in Basel. Rückfrage: Was ist dir beim Essen wichtig? Antwort: Vegan bitte.','food.diet','vegan'],
   ['Ein Café in Basel morgen Nachmittag. Rückfrage: Wo möchtest du sitzen? Antwort: Drinnen.','offer.area','indoor'],
  ]){
   const plan=await understand(input(query),actor,new AbortController().signal);
   assert.equal(plan.facts.find(f=>f.key===key).value.text,value);
   assert.equal(plan.facts.find(f=>f.key==='location.destination').value.text.toLowerCase(),'basel');
   assert.ok(plan.facts.some(f=>['food.meal','offer.kind'].includes(f.key)));
   assert.ok(plan.facts.some(f=>f.key==='time.day_phase'));
   assert.equal(plan.facts.find(f=>f.key==='time.date').value.date,query.startsWith('Ein Café')?'2026-12-02':'2026-12-01');
  }
 }
});

test('an update cannot overwrite an unrelated family merely by copying its identifier',async()=>{
 const fact=(id,key,text)=>({id,key,value:{text},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]});
 let calls=0;
 const understand=createDecisionProductNuknukProvider({...options,fastSimpleSearch:false,fetchImpl:async()=>{
  calls++;const raw=calls===1?{meaning:{facts:[fact('place','location.destination','Basel'),fact('goal','food.meal','meal')]}}
   :{changes:[{id:'goal',quote:'Auch WLAN ist wichtig.',fact:fact('goal','offer.facility','wifi')}]};
  return Response.json({model:options.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(raw)}}]});
 }});
 await assert.rejects(understand(input('Essen gehen in Basel. Ergänzung: Auch WLAN ist wichtig.'),{},new AbortController().signal),e=>e.code==='DECISION_NUKNUK_UNRESOLVED');
 assert.equal(calls,2);
});

test('model overload stays an overload, without a retry or another provider',async()=>{
 let calls=0;
 const understand=createDecisionProductNuknukProvider({...options,fetchImpl:async()=>{calls++;return Response.json({error:{code:'MODEL_BUSY'}},{status:429});}});
 await assert.rejects(understand(input('Eine Ausstellung für Kinder in Basel.'),{},new AbortController().signal),e=>e.code==='DECISION_NUKNUK_BUSY'&&e.status===429);
 assert.equal(calls,1);
});

test('context-prefetch duration is not recorded as native model generation time',()=>{
 const base={calls:[],dialogue:false,elapsedMs:11000,stages:[{stage:'INTERPRETATION',operationMs:9000}]};
 assert.equal(summarizeNuknukActivity(base).model_ms,0);
 assert.equal(summarizeNuknukActivity({...base,calls:['full']}).model_ms,null);
 assert.equal(summarizeNuknukActivity({...base,calls:['full'],modelDurationMs:1200}).model_ms,1200);
});

test('routing overload and atomic transport failures remain availability errors without further inference',async()=>{
 for(const routing of [true,false]) for(const failure of ['busy','http','network','envelope']){
  let calls=0;
  const understand=createDecisionProductNuknukProvider({...options,routeDialogue:routing,fetchImpl:async()=>{
   calls++;
   if(failure==='network')throw new TypeError('synthetic network failure');
   if(failure==='envelope')return Response.json({model:'wrong-model',choices:[]});
   return Response.json({error:{code:'MODEL_BUSY'}},{status:failure==='busy'?429:502});
  }});
  // The deterministic base requires no call, so without routing the failure
  // occurs specifically while completing the atomic update.
  await assert.rejects(understand(input('Essen gehen heute Abend in Basel. Ergänzung: Auch WLAN ist wichtig.'),{},new AbortController().signal),
   e=>e.code===(failure==='busy'?'DECISION_NUKNUK_BUSY':'DECISION_UNAVAILABLE')&&e.status===(failure==='busy'?429:503));
  assert.equal(calls,1);
 }
});

test('caller cancellation during an atomic update is never labeled as misunderstanding',async()=>{
 let started;const entered=new Promise(resolve=>{started=resolve;});let calls=0;
 const controller=new AbortController();
 const understand=createDecisionProductNuknukProvider({...options,fetchImpl:async(_url,{signal})=>{
  calls++;started();return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 }});
 const pending=understand(input('Essen gehen heute Abend in Basel. Ergänzung: Auch WLAN ist wichtig.'),{},controller.signal);
 const rejected=assert.rejects(pending,e=>e.name==='AbortError');
 await entered;controller.abort();await rejected;assert.equal(calls,1);
});

test('Admin R14 model test uses the same structured protocol and handles capacity separately from broken replies',async()=>{
 const {checkAdminNuknukStatus}=await import('../dist/admin-nuknuk-status.js');
 const config={provider:'nuknuk',aiEnabled:true,endpoint:options.endpoint,apiKey:options.apiKey,model:options.model};
 const signal=new AbortController().signal;
 const result=await checkAdminNuknukStatus(config,'model',signal,async(_url,init)=>{
  const request=JSON.parse(init.body);assert.equal(request.model,options.model);assert.equal(request.max_tokens,2048);assert.equal(request.response_format.type,'json_schema');
  const fact=(id,key,text)=>({id,key,value:{text},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]});
  return Response.json({model:options.model,choices:[{message:{content:JSON.stringify({meaning:{facts:[fact('place','location.destination','Basel'),fact('goal','food.drink','coffee')]}})}}]});
 });
 assert.equal(result.state,'healthy');assert.equal(result.scope,'all');
 const busy=await checkAdminNuknukStatus(config,'model',signal,async()=>new Response(null,{status:429}));assert.equal(busy.httpStatus,429);assert.equal(busy.state,'upstream');
});

test('native operation preparation preserves the serving schema and adds the R12 atomic protocol',async()=>{
 const {servingModelConfiguration,servingLauncher}=await import('../../../scripts/decision-diagnostics/prepare-nuknuk-serving.mjs');
 const {buildNuknukR12SearchRequest}=await import('../dist/nuknuk-r12-profile.js');
 const schema=buildNuknukR12SearchRequest({query:'Kaffee trinken in Basel.',reference}).outputSchema;
 const previous={schema,prefixSha256:'a'.repeat(64),adapter:'/old/adapter',model:'/model',warmup:{model:options.model},additionalSchemas:[]};
 const saved=JSON.stringify(previous),next=servingModelConfiguration(previous,'/new/adapter');
 assert.equal(JSON.stringify(previous),saved);assert.deepEqual(next.schema,schema);assert.equal(next.adapter,'/new/adapter');
 assert.ok(next.additionalSchemas.some(s=>s.properties.changes&&s.$defs.fact.anyOf.some(f=>f.properties.key.const==='time.visit_intent')));
 const launcher=servingLauncher('prefix /old/op\nstop() {\n wait "$model_pid"\n}\ntrap stop EXIT\nsuffix /old/op','/old/op','/new/op');
 assert.ok(!launcher.includes('/old/op'));assert.match(launcher,/stop_deadline/);assert.doesNotMatch(launcher,/wait "\$model_pid"/);
});

test('R12 atomic instructions retain the exact reference prefix without duplicating first-request examples',async()=>{
 const {buildNuknukR12SearchRequest}=await import('../dist/nuknuk-r12-profile.js');
 const {buildNuknukDialogueUpdate}=await import('../dist/nuknuk-dialogue.js');
 const prompt=buildNuknukR12SearchRequest({query:'Heute Abend in Basel essen, höchstens 30 Franken.',reference});
 const previous={entities:[],facts:[],logic:null,bindings:[],extensions:[],uncertainties:[],weatherConditions:[]};
 const update=buildNuknukDialogueUpdate(prompt,previous,[{question:null,answer:'Neu höchstens 50 Franken.'}],true);
 const clock=/^NORMALIZATION_REFERENCE \(nur Rechenhilfe[^\n]*\n[^\n]*\n/mu.exec(prompt.instructions);
 assert.ok(clock);
 assert.ok(update.instructions.startsWith(prompt.instructions.slice(0,clock.index+clock[0].length)));
 assert.match(update.instructions,/R12 BESUCHSZEIT/);
 assert.match(update.instructions,/DIALOGAKTUALISIERUNG_V3/);
 assert.match(update.instructions,/DIALOGAKTUALISIERUNG_R12/);
 assert.doesNotMatch(update.instructions,/ORIGINALGEBUNDENE GELDGRENZE|KOMPAKTE SUCHÜBERGABE/);
 assert.ok(update.instructions.length<prompt.instructions.length);
});
