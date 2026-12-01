import { buildNuknukR12SearchRequest, validateNuknukR12Search } from '../../packages/decision-vnext-core/dist/nuknuk-r12-profile.js';
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { contentHash } from '../../packages/decision-vnext-core/dist/canonical.js';
import { buildNuknukR10SearchRequest } from '../../packages/decision-vnext-core/dist/nuknuk-r10-profile.js';
import { buildNuknukR11SearchRequest, validateNuknukR11Search } from '../../packages/decision-vnext-core/dist/nuknuk-temporal.js';
import { validateNuknukCompactSearch } from '../../packages/decision-vnext-core/dist/nuknuk-understanding.js';
import { librarianConcept } from '../../packages/world-knowledge-core/dist/index.js';
const cityKey=v=>v.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace('zuerich','zurich').replace(/^zuri$/u,'zurich');
export function evaluateTemporalAnswer(row,record,profile){
 if(record.status!==200)return {id:row.id,ok:false,stage:'HTTP',error:record.error??String(record.status)};
 try{
  const response=record.response,choice=response?.choices?.[0];
  if(response.model!==profile.model||choice?.finish_reason!=='stop'||typeof choice.message?.content!=='string')throw Error('completion_identity_or_finish_invalid');
  const raw=JSON.parse(choice.message.content),input={query:row.query,reference:row.reference};
  const r=profile.kind==='r12'?validateNuknukR12Search(raw,input):profile.kind==='r11'?validateNuknukR11Search(raw,input):{search:validateNuknukCompactSearch(raw,input),resolutions:[]};
  if(r.search.requestState!=='EXECUTABLE'||!r.search.plan)return {id:row.id,ok:false,stage:'CANONICAL',state:r.search.requestState};
  const facts=r.search.plan.facts;
  if(row.control)return {id:row.id,ok:true,stage:'CONTROL_CANONICAL',meaning:r.search.output??r.search.plan,semanticReviewRequired:true};
  if(row.expectations)return evaluateRepairFacts(row,r.search.plan);
  const expected=row.target.meaning.facts,location=expected.find(f=>f.key==='location.destination');
  const destinations=facts.filter(f=>f.key==='location.destination'&&f.modality==='REQUIRED'&&f.value.kind==='TEXT');
  const city=destinations.length>0&&destinations.every(f=>cityKey(f.value.text)===cityKey(location.value.text));
  const goal=expected.find(f=>['food.meal','food.drink'].includes(f.key));
  const wanted=librarianConcept(goal.value.text),actualGoal=facts.some(f=>[goal.key,'experience.activity'].includes(f.key)&&f.modality==='REQUIRED'&&f.value.kind==='TEXT'&&librarianConcept(f.value.text)===wanted);
  const dates=facts.filter(f=>f.modality==='REQUIRED'&&f.value.kind==='DATE');
  const clocks=facts.filter(f=>f.modality==='REQUIRED'&&f.value.kind==='CLOCK');
  const durations=facts.filter(f=>f.modality==='REQUIRED'&&f.value.kind==='DURATION');
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(row.reference.now));
  let calendar=false,exactDate=false;
  if(row.expectedTime===null){
   calendar=dates.every(f=>f.value.date===today&&f.value.operator==='EQ'&&f.value.timezone==='Europe/Zurich')&&clocks.length===0&&durations.length>0&&durations.every(f=>f.value.amount===row.durationMinutes&&f.value.operator==='LTE'&&f.value.measurementScope==='AVAILABLE_TOTAL'&&['TRAVEL','RETURN'].every(v=>f.value.includes.includes(v)));
  }else{
   const e=row.expectedTime;
   const exact=(date,operator)=>dates.some(f=>f.value.date===date&&f.value.operator===operator&&f.value.timezone==='Europe/Zurich');
   exactDate=e.endDate?exact(e.date,'GTE')&&exact(e.endDate,'LTE'):exact(e.date,'EQ');
   const effectiveDate=exactDate||!e.endDate&&dates.length===0&&e.date===today;
   const clock=e.time?clocks.some(f=>['time.clock','time.clock_start'].includes(f.key)&&f.value.time===e.time&&f.value.operator==='EQ'&&f.value.timezone==='Europe/Zurich'):clocks.length===0;
   const noExtraDates=dates.every(f=>f.value.date===e.date&&f.value.operator===(e.endDate?'GTE':'EQ')||e.endDate&&f.value.date===e.endDate&&f.value.operator==='LTE');
   const noExtraClocks=clocks.every(f=>e.time&&['time.clock','time.clock_start'].includes(f.key)&&f.value.time===e.time&&f.value.operator==='EQ');
   calendar=effectiveDate&&clock&&noExtraDates&&noExtraClocks&&durations.length===0;
  }
  return {id:row.id,ok:city&&actualGoal&&calendar,stage:'SEMANTIC',city,goal:actualGoal,calendar,exactDate,intentResolved:r.resolutions.length===Number(Boolean(row.intent)),family:row.family,locale:row.locale};
 }catch(error){return {id:row.id,ok:false,stage:'VALIDATION',family:row.family,locale:row.locale,error:error.message};}
}
export function evaluateRepairFacts(row,plan){
 const facts=plan.facts,expected=row.expectations;
 const text=(f,value)=>{if(f.value.kind!=='TEXT')return false;const a=librarianConcept(f.value.text),b=librarianConcept(value);return a&&b?a===b:cityKey(f.value.text)===cityKey(value);};
 const has=(key,value,mode='REQUIRED')=>facts.some(f=>f.key===key&&f.modality===mode&&text(f,value));
 const hard=f=>['REQUIRED','EXCLUDED'].includes(f.modality);
 const checks={};
 const city=expected.city??row.target.meaning.facts.find(f=>f.key==='location.destination')?.value.text;
 const destinations=facts.filter(f=>f.key==='location.destination'&&f.modality==='REQUIRED'&&f.value.kind==='TEXT');
 checks.city=destinations.length>0&&destinations.every(f=>cityKey(f.value.text)===cityKey(city));
 const goalKeys=['food.drink','food.meal','offer.kind','experience.activity'];
 checks.goal=facts.some(f=>goalKeys.includes(f.key)&&f.modality==='REQUIRED'&&text(f,expected.goal));
 checks.noInventedTime=!facts.some(f=>f.modality==='REQUIRED'&&(f.value.kind==='CLOCK'||f.value.kind==='DURATION'));
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(row.reference.now));
 checks.noWrongDate=facts.filter(f=>f.modality==='REQUIRED'&&f.value.kind==='DATE').every(f=>f.value.date===today&&f.value.operator==='EQ');
 const area=facts.filter(f=>f.key==='offer.area');
 checks.area=expected.area?has('offer.area',expected.area.value,expected.area.modality)&&area.filter(hard).every(f=>expected.area.modality==='REQUIRED'&&text(f,expected.area.value)&&f.modality==='REQUIRED'):!area.some(hard);
 if(expected.booking){
  checks.booking=expected.booking==='NOT_REQUIRED'?!facts.some(f=>f.key==='participation.booking'&&hard(f)):has('participation.booking','spontaneous',expected.booking);
  checks.bookingNoOpposite=!facts.some(f=>f.key==='participation.booking'&&text(f,'spontaneous')&&f.modality==='EXCLUDED');
 }
 if(expected.cozy)checks.cozy=has('atmosphere.character','cozy',expected.cozy)&&!facts.some(f=>f.key==='atmosphere.character'&&text(f,'cozy')&&f.modality!==expected.cozy);
 if(expected.format){const wanted=expected.format;
  checks.format=wanted.modality==='NOT_REQUIRED'?!facts.some(f=>f.key==='participation.format'&&hard(f)):
   has('participation.format',wanted.value,wanted.modality)||(wanted.value==='self_guided'&&wanted.modality==='REQUIRED'&&has('participation.format','guided','EXCLUDED'));
  checks.formatConsistent=!facts.some(f=>f.key==='participation.format'&&f.modality==='REQUIRED'&&text(f,wanted.value==='self_guided'?'guided':'self_guided'));
 }
 if(expected.temperature)checks.temperature=has('offer.temperature',expected.temperature);
 if(expected.noTemperature)checks.noTemperature=!facts.some(f=>hard(f)&&(f.key==='offer.temperature'||['offer.feature','offer.facility'].includes(f.key)&&['warm_water','cool_water','heated_pool'].some(value=>text(f,value))));
 if(expected.secondGoal){
  const first=facts.filter(f=>['experience.activity','offer.kind'].includes(f.key)&&f.modality==='REQUIRED'&&text(f,expected.goal));
  const second=facts.filter(f=>['food.drink','experience.activity'].includes(f.key)&&f.modality==='REQUIRED'&&text(f,expected.secondGoal));
  checks.secondGoal=second.length>0;
  for(const [field,kind]of [['sequence','SEQUENCE'],['samePlace','SAME_PLACE']]){
   const linked=plan.bindings.some(b=>b.kind===kind&&first.some(f=>b.factIds.includes(f.id))&&second.some(f=>b.factIds.includes(f.id)));
   checks[field]=expected[field]?linked:!plan.bindings.some(b=>b.kind===kind);
  }
 }
 if(expected.groupTotal){
  const counts=facts.filter(f=>f.key==='people.count'&&f.value.kind==='COUNT'&&f.value.operator==='EQ'&&f.modality==='REQUIRED');
  const global=counts.filter(f=>!f.subjectIds.length);
  let count=null;
  if(global.length)count=global.every(f=>f.value.amount===global[0].value.amount)?global[0].value.amount:null;
  else{
   const entities=new Map(plan.entities.map(e=>[e.id,e]));const children=new Set(plan.entities.flatMap(e=>e.members??[]));
   function total(id,path=new Set()){
    if(path.has(id))return null;
    const own=counts.filter(f=>f.subjectIds.includes(id));if(own.length)return own.every(f=>f.value.amount===own[0].value.amount)?own[0].value.amount:null;
    const entity=entities.get(id);if(!entity)return null;if(entity.kind==='PERSON')return 1;if(!entity.members?.length)return null;
    const values=entity.members.map(child=>total(child,new Set([...path,id])));return values.some(v=>v===null)?null:values.reduce((a,b)=>a+b,0);
   }
   const roots=plan.entities.filter(e=>e.kind==='GROUP'&&!children.has(e.id));const values=roots.map(e=>total(e.id));if(values.length&&!values.some(v=>v===null))count=values.reduce((a,b)=>a+b,0);
  }
  checks.group=count===expected.groupTotal;
 }
 if(expected.ages){const ages=facts.filter(f=>f.key==='people.age'&&f.value.kind==='AGE'&&f.value.operator==='EQ').map(f=>f.value.amount);checks.ages=expected.ages.every(age=>ages.includes(age));}
 if(expected.ownFood)checks.ownFood=facts.some(f=>f.key==='participation.permission'&&f.modality==='REQUIRED'&&text(f,'eigenes Essen erlaubt'));
 if(expected.noMeal)checks.noMeal=!facts.some(f=>['food.meal','food.dish','food.cuisine','food.style'].includes(f.key)&&f.modality==='REQUIRED');
 if(expected.noDrink)checks.noDrink=!facts.some(f=>f.key==='food.drink'&&f.modality==='REQUIRED');
 if(expected.noRequiredDiet)checks.noRequiredDiet=!facts.some(f=>f.key==='food.diet'&&f.modality==='REQUIRED');
 if(expected.vegan)checks.vegan=has('food.diet','vegan');
 if(expected.noBudget)checks.noBudget=!facts.some(f=>f.key.startsWith('budget.')&&hard(f));
 if(expected.noise)checks.noise=has('atmosphere.noise',expected.noise.value,expected.noise.modality);
 if(expected.openNoise)checks.openNoise=!facts.some(f=>f.key==='atmosphere.noise'&&hard(f));
 return {id:row.id,ok:Object.values(checks).every(Boolean),stage:'SEMANTIC',family:row.family,locale:row.locale,checks};
}
export async function freezeEvaluation(packageDir,controlsPath,out,phase='TEST',options={}){
 if(!['DEV','TEST'].includes(phase))throw Error('evaluation_phase_invalid');
 const rows=(await readFile(resolve(packageDir,phase.toLowerCase()+'-authored.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
 const repair=options.repair===true,candidate=options.candidateKind??'r12';
 if(repair&&!['r12','r13'].includes(candidate))throw Error('repair_candidate_alias_invalid');
 const old=phase==='TEST'&&!options.controls?JSON.parse(await readFile(controlsPath,'utf8')).evaluation:[];
 const controls=(phase==='TEST'&&options.controls?options.controls:[...old.slice(112,122),...old.slice(132,142)]).map(r=>({...r,control:true}));
 if(rows.length!==(phase==='TEST'?144:repair?128:96)||controls.length!==(phase==='TEST'?20:0)||rows.some(r=>r.split!==phase))throw Error('r11_evaluation_inventory_changed');
 await mkdir(out,{recursive:false});
 const cases=[...rows,...controls];
 await writeFile(resolve(out,'cases.json'),JSON.stringify(cases)+'\n',{flag:'wx'});
 for(const kind of ['r10',repair?candidate:'r11']){
  const requests=cases.map(row=>{const p=(repair&&(kind!=='r10'||phase==='DEV')?buildNuknukR12SearchRequest:kind==='r10'?buildNuknukR10SearchRequest:buildNuknukR11SearchRequest)(row);return {id:row.id,body:{model:`nuknuk-9b-${kind}`,stream:false,temperature:0,max_tokens:2048,chat_template_kwargs:{enable_thinking:false},messages:[{role:'system',content:p.instructions},{role:'user',content:p.input}],response_format:{type:'json_schema',json_schema:{name:'nuknuk_compact_search',strict:true,schema:p.outputSchema}}}};});
  await writeFile(resolve(out,kind+'-requests.json'),JSON.stringify(requests)+'\n',{flag:'wx'});
 }
 await writeFile(resolve(out,'freeze.json'),JSON.stringify({source:repair?'R12_TYPED_VISIT_AND_CTO_REPAIR':'POST_R10_SOURCE_BOUND_TEMPORAL_INTENT',...(repair?{candidateKind:candidate,candidateProtocol:'r12',baselineProtocol:phase==='DEV'?'r12':'r10',policyVersion:'nuknuk.training-quality@2'}:{}),phase,mode:'FREE_GENERATION',holdoutStatus:phase==='TEST'?'UNVERIFIED':'DEV',casesHash:contentHash(cases),testCases:phase==='TEST'?144:0,devCases:phase==='DEV'?(repair?128:96):0,knownControls:controls.length,controlPurpose:'paired canonical/semantic regression checks; not an independent new quality score',modelSelection:repair?(options.modelSelection??'checkpoint174 a priori'):'checkpoint128 a priori',maxCandidatePauseSeconds:repair?(candidate==='r13'?3900:3600):2400,productionActivation:false},null,2)+'\n',{flag:'wx'});
 return {cases:cases.length,phase,heldOut:phase==='TEST'?144:0,controls:controls.length};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [mode,a,b,c]=process.argv.slice(2);
 if(mode==='freeze')console.log(JSON.stringify(await freezeEvaluation(resolve(a),resolve(b),resolve(c))));
 else if(mode==='freeze-dev')console.log(JSON.stringify(await freezeEvaluation(resolve(a),null,resolve(b),'DEV')));
 else if(mode==='score'){
  const rows=JSON.parse(await readFile(resolve(a,'cases.json'),'utf8')),records=(await readFile(b,'utf8')).trim().split('\n').map(JSON.parse),map=new Map(records.map(r=>[r.id,r]));
  const kind=c;if(!['r10','r11','r12','r13'].includes(kind))throw Error('evaluation_profile_required');
  const ids=new Set(rows.map(r=>r.id));if(records.length!==map.size||records.some(r=>!ids.has(r.id)))throw Error('duplicate_or_unknown_response');
  const freeze=JSON.parse(await readFile(resolve(a,'freeze.json'),'utf8'));
  const protocol=kind==='r10'?(freeze.baselineProtocol??kind):(freeze.candidateProtocol??kind);
  const scores=rows.filter(r=>map.has(r.id)).map(r=>evaluateTemporalAnswer(r,map.get(r.id),{kind:protocol,model:`nuknuk-9b-${kind}`}));
  console.log(JSON.stringify({kind,completed:scores.length,expected:rows.length,timeCorrect:scores.filter(s=>s.stage==='SEMANTIC'&&s.ok).length,timeTotal:rows.filter(r=>!r.control&&map.has(r.id)).length,controlsCanonicalAccepted:scores.filter(s=>s.stage==='CONTROL_CANONICAL'&&s.ok).length,scores},null,2));
 }else throw Error('Usage: freeze package controls-payload out | freeze-dev package out | score evaluation-dir records.jsonl r10|r11');
}
