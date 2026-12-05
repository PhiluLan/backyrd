import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDecisionProductNuknukProvider} from '../dist/product-nuknuk-provider.js';
import {summarizeNuknukActivity} from '../dist/nuknuk-activity-summary.js';
const reference={now:'2026-12-01T17:00:00Z',timezone:'Europe/Zurich'};
const input=query=>({naturalLanguage:query,explicit:{targetCity:'Basel',targetCityRole:'SEARCH_CONTEXT',moods:[]},alternativeRequested:false,previouslyPresentedCandidateIds:[],rejectedCandidateIds:[]});
const options={endpoint:'https://nuknuk.fixture.test/v1/chat/completions',apiKey:'fixture-secret',model:'nuknuk-9b-r14',searchProfile:'r12',fastSimpleSearch:true,now:()=>new Date(reference.now)};

test('complete meal phrases preserve tempo, company, calendar and numeric time without invented details',async()=>{
 const understand=createDecisionProductNuknukProvider({...options,fetchImpl:()=>assert.fail('complete closed meal request must not invoke a model')});
 const read=async text=>(await understand(input(text),{userId:'actor'},new AbortController().signal)).facts;
 const quick=await read('Ich möchte jetzt schnell noch in Basel zu Abend essen.');
 assert.equal(quick.find(f=>f.key==='time.duration_quality').value.text,'short');
 assert.equal(quick.find(f=>f.key==='time.duration_quality').modality,'CONTEXT');
 assert.equal(quick.find(f=>f.key==='time.clock_start').value.time,'18:00');
 assert.ok(!quick.some(f=>f.key==='time.duration'));
 const planned=await read('Ich möchte heute Abend mit meiner Frau in Basel zu Abend essen.');
 assert.equal(planned.find(f=>f.key==='time.day_phase').value.phase,'EVENING');
 assert.equal(planned.find(f=>f.key==='people.relationship').value.text,'wife');
 assert.ok(!planned.some(f=>f.key==='time.clock_start'||f.key==='experience.occasion'||f.key==='time.duration'));
 const relaxed=await read('Ich möchte heute Abend in Basel entspannt zu Abend essen.');
 assert.equal(relaxed.find(f=>f.key==='time.day_phase').value.phase,'EVENING');
 assert.ok(!relaxed.some(f=>f.key==='time.clock_start'));
 const tomorrow=await read('Morgen um 19 Uhr in Basel schnell etwas essen.');
 assert.equal(tomorrow.find(f=>f.key==='time.date').value.date,'2026-12-02');
 assert.equal(tomorrow.find(f=>f.key==='time.clock_start').value.time,'19:00');
 assert.ok(!tomorrow.some(f=>f.key==='time.duration'));
 const duration=await read('Heute Abend mit meiner Frau in Basel essen, wir haben zwei Stunden Zeit.');
 assert.equal(duration.find(f=>f.key==='time.duration').value.amount,120);
 assert.deepEqual(duration.find(f=>f.key==='time.duration').value.includes,['ACTIVITY']);
 assert.ok(!duration.some(f=>f.key==='people.count'));
});
test('meal fragment order changes do not discard requested atmosphere or company',async()=>{
 const understand=createDecisionProductNuknukProvider({...options,fetchImpl:()=>assert.fail('complete closed meal request must not invoke a model')});
 const plan=await understand(input('Ich möchte in Basel heute Abend mit meiner Frau lecker Abendessen.'),{userId:'actor'},new AbortController().signal);
 assert.equal(plan.facts.find(f=>f.key==='food.quality').value.text,'lecker');
 assert.equal(plan.facts.find(f=>f.key==='people.relationship').value.text,'wife');
 assert.equal(plan.facts.find(f=>f.key==='time.day_phase').value.phase,'EVENING');
});
test('incomplete or additional meal clauses always retain the unrestricted model path',async()=>{
 for(const query of [
  'Ich möchte jetzt schnell noch in Basel vegan zu Abend essen.',
  'Heute Abend nicht schnell in Basel Abendessen.',
  'Heute Abend in Basel essen und danach ein Museum besuchen.',
  'Heute Abend mit meiner Frau in Basel essen, aber nur draussen.',
  'Heute Abend in Basel essen, wir haben zwei Stunden inklusive Anreise Zeit.',
  'Schnell nach Basel fahren und Abendessen.',
  'Morgen um 25 Uhr schnell in Basel essen.',
  'Heute Abend um 7 Uhr in Basel essen.',
  'Jetzt in Basel morgen Abendessen.',
 ]){
  let calls=0;
  const understand=createDecisionProductNuknukProvider({...options,fetchImpl:async()=>{calls++;throw Error('test_unrestricted_path');}});
  await assert.rejects(()=>understand(input(query),{userId:'actor'},new AbortController().signal));
  assert.equal(calls,1,query);
 }
});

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
 await assert.rejects(understand(input('Essen gehen in Basel. Ergänzung: Auch WLAN ist wichtig.'),{},new AbortController().signal),e=>e.code==='DECISION_NUKNUK_OUTPUT_INVALID'&&e.diagnostic.reason==='nuknuk_dialogue_family_changed');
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
   e=>e.code===(failure==='busy'?'DECISION_NUKNUK_BUSY':failure==='envelope'?'DECISION_NUKNUK_OUTPUT_INVALID':'DECISION_UNAVAILABLE')&&e.status===(failure==='busy'?429:failure==='envelope'?502:503));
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

// Operational diagnosis is exercised through the real HTTP handler and activity
// projection. All model/HTTP faults below are injected locally; no live Decision.
const coffeeWish = 'Wo kann ich heute Vormittag in Basel gemütlich Kaffee trinken?';
const operationalOptions = {...options, fastSimpleSearch:false, now:()=>new Date('2026-12-02T07:00:00Z')};
const fixedFact=(id,key,value,modality='REQUIRED')=>({id,key,value,modality,basis:'EXPLICIT',subjectIds:[]});
const coffeeMeaning=()=>({meaning:{facts:[
 fixedFact('place','location.destination',{text:'Basel'}),
 fixedFact('coffee','food.drink',{text:'coffee'}),
 fixedFact('visit','time.visit_intent',{kind:'DAYS_FROM_TODAY',days:0}),
 fixedFact('morning','time.day_phase',{phase:'MORNING',timezone:'Europe/Zurich'}),
 fixedFact('mood','atmosphere.character',{text:'cozy'}),
]}});
const reply=raw=>Response.json({model:options.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(raw)}}]});

test('clear coffee question and natural variants accept a valid bounded morning handoff',async()=>{
 for(const wish of [coffeeWish,'Heute Vormittag gemütlich Kaffee trinken in Basel.','Wo gibts heute Vormittag einen gemütlichen Kaffee in Basel?']){
  let calls=0;
  const understand=createDecisionProductNuknukProvider({...operationalOptions,fetchImpl:async()=>{calls++;return reply(coffeeMeaning());}});
  const meaning=await understand(input(wish),{},new AbortController().signal);
  assert.equal(calls,1);
  assert.equal(meaning.facts.find(f=>f.key==='time.date').value.date,'2026-12-02');
  assert.equal(meaning.facts.find(f=>f.key==='time.day_phase').value.phase,'MORNING');
  assert.equal(meaning.facts.find(f=>f.key==='location.destination').value.text,'Basel');
  assert.equal(meaning.facts.find(f=>f.key==='food.drink').value.text,'coffee');
 }
});

const diagnosticFaults=[
 ['search-data',()=>reply(coffeeMeaning()),503,'SEARCH_DATA','product_runtime_context_invalid',null,coffeeWish,true],
 ['deadline',init=>new Promise((_resolve,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true})),504,'TIMEOUT','deadline_exceeded',null,coffeeWish,false,true],
 ['semantic-budget',()=>reply(coffeeMeaning()),502,'SEMANTIC','nuknuk_source_budget_contradicted',null,'Kaffee trinken in Basel für höchstens 10 Franken.'],
 ['unsupported-traces',()=>{const m=coffeeMeaning();m.meaning.facts[1]=fixedFact('meal','food.meal',{text:'meal'});return reply(m);},422,'UNSUPPORTED','unsupported_food_trace_verification',null,'Essen gehen in Basel. Spuren von Sesam sind nicht erlaubt.'],
 ['network',()=>{throw Error('private prompt, credential and URL');},503,'TRANSPORT','provider_network'],
 ['http',()=>new Response(null,{status:502}),503,'TRANSPORT','provider_http',502],
 ['credentials',()=>new Response(null,{status:401}),503,'TRANSPORT','provider_http',401],
 ['busy',()=>new Response(null,{status:429}),429,'OVERLOAD','capacity_exceeded',429],
 ['upstream-timeout',()=>new Response(null,{status:504}),504,'TIMEOUT','provider_timeout',504],
 ['missing-body',()=>new Response(null),502,'MODEL_OUTPUT','response_body_missing'],
 ['bad-envelope-json',()=>new Response('not JSON: private prompt and credential'),502,'MODEL_OUTPUT','response_json_invalid'],
 ['oversize',()=>new Response('x'.repeat(65537)),502,'MODEL_OUTPUT','response_too_large'],
 ['invalid-utf8',()=>new Response(new Uint8Array([255,255])),502,'MODEL_OUTPUT','response_utf8_invalid'],
 ['wrong-model',()=>Response.json({model:'private-other-model',choices:[]}),502,'MODEL_OUTPUT','model_identity_mismatch'],
 ['truncated',()=>Response.json({model:options.model,choices:[{finish_reason:'length'}]}),502,'MODEL_OUTPUT','output_incomplete'],
 ['refusal',()=>Response.json({model:options.model,choices:[{finish_reason:'stop',message:{refusal:'private reason'}}]}),502,'MODEL_OUTPUT','model_refusal'],
 ['content-json',()=>Response.json({model:options.model,choices:[{finish_reason:'stop',message:{content:'private non-JSON response'}}]}),502,'MODEL_OUTPUT','model_json_invalid'],
 ['duplicate-id',()=>{const m=coffeeMeaning();m.meaning.facts[1].id='place';m.meaning.logic={kind:'FACT',factId:'place'};return reply(m);},502,'CONTRACT','duplicate_id'],
 ['invalid-shape',()=>reply({meaning:{}}),502,'CONTRACT','nuknuk_r12_output_invalid'],
];
for(const [name,fetchImpl,status,category,reason,providerStatus=null,wish=coffeeWish,searchFailure=false,deadline=false]of diagnosticFaults) test(`injected ${name} retains its precise cause through HTTP and Admin activity without payloads`,async()=>{
 const {createDecisionProductHttpHandler}=await import('../dist/product-decision.js');
 const {nuknukFailureDiagnostic}=await import('../dist/product-failure-diagnostics.js');
 const {decisionProductInputFailure}=await import('../../../mobile/packages/product-decision-contract/src/index.mjs');
 let calls=0, failure;
 const understand=createDecisionProductNuknukProvider({...operationalOptions,fetchImpl:async(_url,init)=>{calls++;return fetchImpl(init);}});
 const handler=createDecisionProductHttpHandler({
  auth:{authenticate:async()=>({userId:'fixture-actor',subjectBindingHash:'a'.repeat(64)})},
  rateLimit:{consume:async()=>true},control:{timeoutMilliseconds:deadline?5:2000,maxRequestBytes:16384,assertBoundary(){}},
  understand,evaluate:()=>{if(searchFailure)throw Error('product_runtime_context_invalid');return assert.fail('invalid meaning must never reach the Librarian');},
  diagnostics:{reportFailure:(stage,code,report)=>{failure={stage,code,diagnostic:nuknukFailureDiagnostic(report,code,{model:options.model,profile:'r12',weightsHash:'b'.repeat(64)})};}},
 });
 const response=await handler(new Request('https://fixture.invalid/decision',{method:'POST',headers:{authorization:'Bearer fixture'},body:JSON.stringify({...input(wish),contractVersion:'backyrd.decision-vnext.product-request@1.0',requestId:`fixture-${name}`,idempotencyKey:`fixture-${name}`})}));
 const body=await response.json();
 assert.equal(response.status,status);
 assert.equal(calls,1,'there is no automatic retry or alternate provider');
 assert.equal(failure.stage,searchFailure?'EVALUATION':'INTERPRETATION');
 assert.equal(failure.diagnostic.category,category);assert.equal(failure.diagnostic.reason,reason);assert.equal(failure.diagnostic.providerStatus,providerStatus);
 assert.equal(body.error.referenceId,failure.diagnostic.referenceId);
 assert.match(body.error.referenceId,/^[0-9a-f-]{36}$/);
 const activity=summarizeNuknukActivity({failure,calls:['full'],dialogue:false,stages:[],elapsedMs:100});
 assert.deepEqual(activity.failure_diagnostic,failure.diagnostic);
 assert.equal(activity.failure_diagnostic.model,options.model);
 assert.equal(activity.failure_diagnostic.profile,'r12');
 const client=decisionProductInputFailure(body);
 assert.equal(client.referenceId,body.error.referenceId);
 assert.doesNotMatch(JSON.stringify({body,activity}),/private|fixture-actor|Wo kann ich|food\.drink|fixture-secret/);
 assert.equal('reason' in body.error,false,'internal causes stay out of the public error');
});

test('unknown exceptions and model-created field names never enter diagnostic details',async()=>{
 const {validationFailure,safeFailureCause,runtimeFailure,NuknukMeaningContractError}=await import('../dist/product-failure-diagnostics.js');
 const {ContractValidationError}=await import('../dist/schema.js');
 const unknown=validationFailure(Error('private-query-and-key'));
 assert.equal(runtimeFailure(Error('decision_vnext_configuration_missing:BACKYRD_NUKNUK_API_KEY'),'DECISION_UNAVAILABLE','INTERPRETATION').reason,'nuknuk_api_key_configuration_missing');
 assert.equal(runtimeFailure(Error('librarian_provider_authority_invalid'),'DECISION_UNAVAILABLE','EVALUATION').reason,'librarian_provider_authority_invalid');
 assert.equal(unknown.reason,'validation_unknown');
 const schema=validationFailure(new ContractValidationError('$.private_user_text','unknown field'));
 assert.equal(schema.reason,'schema_unknown_field');assert.equal(schema.location,null);
 const known=validationFailure(new ContractValidationError('$.meaning.facts[0].value','expected string'));
 assert.equal(known.location,'$.meaning.facts[0].value');assert.equal(known.reason,'schema_expected_type');
 const semantic=validationFailure(new NuknukMeaningContractError('CONCEPT_FAMILY_MISMATCH'));
 assert.equal(semantic.category,'SEMANTIC');assert.equal(semantic.reason,'meaning_concept_family_mismatch');
 assert.equal(safeFailureCause({...unknown,reason:'private_user_text',location:'$.private_user_text'}).reason,'validation_unknown');
 assert.doesNotMatch(JSON.stringify([unknown,schema,known,semantic]),/private/);
});
