import test from 'node:test';
import assert from 'node:assert/strict';
import {buildNuknukR12SearchRequest,validateNuknukR12Search,r12TimeOperation,resolveNuknukR12Search} from '../dist/nuknuk-r12-profile.js';
const input={query:'In 90 Minuten in Zug Kaffee trinken.',reference:{now:'2026-12-31T22:45:00Z',timezone:'Europe/Zurich'}};
const raw=()=>({meaning:{facts:[{id:'place',key:'location.destination',value:{text:'Zug'},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]},{id:'goal',key:'food.drink',value:{text:'coffee'},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]},{id:'when',key:'time.visit_intent',value:{kind:'MINUTES_FROM_NOW',minutes:90},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]}]}});
test('single typed visit fact resolves across year boundary, with no quote or foreign-key list',()=>{
 const value=raw(),before=JSON.stringify(value),r=validateNuknukR12Search(value,input);assert.equal(JSON.stringify(value),before);assert.equal(r.search.requestState,'EXECUTABLE');assert.deepEqual(r.resolutions[0].result,{date:'2027-01-01',time:'01:15',timezone:'Europe/Zurich'});
});
test('weekday/month names become validated arithmetic parameters',()=>{
 assert.deepEqual(r12TimeOperation({kind:'NEXT_WEEKDAY',weekday:'TUESDAY'}),{kind:'NEXT_WEEKDAY',isoWeekday:2});
 assert.deepEqual(r12TimeOperation({kind:'MONTH_NEXT_YEAR',month:'FEBRUARY'}),{kind:'MONTH_OF_YEAR',month:2,yearOffset:1});
 for(const v of [{kind:'NEXT_WEEKDAY',weekday:2},{kind:'MINUTES_FROM_NOW',minutes:-90},{kind:'NOW',minutes:90},{kind:'MONTH_NEXT_YEAR',month:'FOO'}])assert.throws(()=>r12TimeOperation(v));
});
test('duration budgets remain durations; missing time and context quotes create no visit time',()=>{
 const value=raw();value.meaning.facts.pop();value.meaning.facts.push({id:'budget',key:'time.duration',value:{amount:90,operator:'LTE',unit:'MINUTES',measurementScope:'AVAILABLE_TOTAL',includes:['TRAVEL','RETURN']},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]});
 assert.equal(resolveNuknukR12Search(value,input).resolutions.length,0);
 value.meaning.facts.push({id:'quote',key:'time.original',value:{text:'in 90 Minuten'},modality:'CONTEXT',basis:'EXPLICIT',subjectIds:[]});assert.equal(resolveNuknukR12Search(value,input).resolutions.length,0);
});
test('soft time preferences stay soft and malformed or conflicting claims fail closed',()=>{
 const preferred=raw();preferred.meaning.facts[2].modality='PREFERRED';const r=resolveNuknukR12Search(preferred,input);assert.ok(r.raw.meaning.facts.filter(f=>f.key.startsWith('time.')).every(f=>f.modality==='PREFERRED'));
 const conflicting=raw();conflicting.meaning.facts.push({id:'other',key:'time.clock_start',value:{time:'12:00'},subjectIds:[],modality:'REQUIRED'});assert.throws(()=>resolveNuknukR12Search(conflicting,input),/competing_calendar/);
 const old=raw();old.timeIntents=[];assert.throws(()=>resolveNuknukR12Search(old,input),/output_invalid/);
 const context=raw();context.meaning.facts[2].modality='CONTEXT';assert.throws(()=>resolveNuknukR12Search(context,input),/visit_fact_invalid/);
});
test('R12 has no root intent list and retains the original canonical fact alternatives',()=>{
 const request=buildNuknukR12SearchRequest(input);assert.equal('timeIntents'in request.outputSchema.properties,false);assert.ok(request.outputSchema.$defs.fact.anyOf.some(v=>v.properties.key.const==='time.visit_intent'));
});


test('R12 remains opt-in with the same personal audience and dialogue boundary',async()=>{
 const {selectProductNuknuk}=await import('../dist/product-nuknuk-provider.js');
 const base={provider:'nuknuk-personal',actorUserId:'tester',personalUserId:'tester',searchProfile:'r12',query:input.query};
 assert.equal(selectProductNuknuk(base),true);assert.equal(selectProductNuknuk({...base,actorUserId:'other'}),false);
 assert.equal(selectProductNuknuk({...base,query:'Ein Café in Zug. Ergänzung: Lieber morgen.'}),false);
});


test('another appointment date in context does not override the desired visit',()=>{
 const value=raw();value.meaning.facts[2].value={kind:'DAYS_FROM_TODAY',days:0};
 value.meaning.facts.push({id:'appointment',key:'time.date',value:{date:'2027-01-02',operator:'EQ',timezone:'Europe/Zurich'},modality:'CONTEXT',basis:'EXPLICIT',subjectIds:[]});
 const result=validateNuknukR12Search(value,{...input,query:'Heute in Zug Kaffee; am zweiten Januar habe ich einen anderen Termin.'});
 assert.equal(result.search.requestState,'EXECUTABLE');assert.equal(result.resolutions[0].result.date,'2026-12-31');
});

const simpleRequest = query => ({naturalLanguage:query,explicit:{targetCity:'Basel',targetCityRole:'SEARCH_CONTEXT',moods:[]},alternativeRequested:false,previouslyPresentedCandidateIds:[],rejectedCandidateIds:[]});
async function simpleProvider(options={}) {
 const {createDecisionProductNuknukProvider} = await import('../dist/product-nuknuk-provider.js');
 return createDecisionProductNuknukProvider({endpoint:'https://example.test/v1/chat/completions',apiKey:'fixture',model:'fixture',searchProfile:'r12',fastSimpleSearch:true,
  now:()=>new Date('2026-12-01T16:33:53.824Z'),fetchImpl:async()=>{throw Error('UNEXPECTED_MODEL_CALL');},...options});
}

test('R14 dinner regression: case/order variants preserve date, evening and place without invented drinks',async()=>{
 const understand=await simpleProvider();
 for(const query of ['Lecker essen gehen heute Abend in basel','Lecker essen gehen in basel heute abend',
  'Lecker essen gehen in basel heute Abend','Lecker essen gehen heute abend in basel',
  'Heute Abend lecker essen gehen in Basel', 'In Basel lecker essen gehen heute Abend',
  'Heute Abend in Basel lecker essen gehen', 'In Basel heute Abend lecker essen gehen',
  '  LECKER  ESSEN GEHEN HEUTE ABEND IN BASEL.  ']) {
  const plan=await understand(simpleRequest(query),{},new AbortController().signal);
  assert.equal(plan.facts.find(f=>f.key==='location.destination').value.text.toLowerCase(),'basel',query);
  assert.equal(plan.facts.find(f=>f.key==='food.meal').value.text,'meal',query);
  assert.equal(plan.facts.find(f=>f.key==='time.date').value.date,'2026-12-01',query);
  assert.equal(plan.facts.find(f=>f.key==='time.day_phase').value.phase,'EVENING',query);
  assert.ok(!plan.facts.some(f=>f.key==='food.drink'),query);
  assert.equal(new Set([...plan.facts,...plan.entities].map(f=>f.id)).size,plan.facts.length+plan.entities.length);
 }
});

test('simple meals use local calendar arithmetic at midnight, year boundaries and DST',async()=>{
 for(const [now,day,date] of [
  ['2026-12-01T23:30:00Z','heute','2026-12-02'],
  ['2026-12-31T23:30:00Z','morgen','2027-01-02'],
  ['2026-03-28T23:30:00Z','morgen','2026-03-30'],
  ['2026-10-24T22:30:00Z','übermorgen','2026-10-27'],
 ]) {
  const understand=await simpleProvider({now:()=>new Date(now)});
  const plan=await understand(simpleRequest(`Essen gehen in Riehen ${day} Abend`),{},new AbortController().signal);
  assert.equal(plan.facts.find(f=>f.key==='time.date').value.date,date);
  assert.equal(plan.facts.find(f=>f.key==='location.destination').value.text.toLowerCase(),'riehen');
  assert.equal(plan.facts.find(f=>f.key==='time.day_phase').value.phase,'EVENING');
 }
 const understand=await simpleProvider();
 for(const query of ['Essen gehen in Basel','Lecker essen']) {
  const plan=await understand(simpleRequest(query),{},new AbortController().signal);
  assert.ok(!plan.facts.some(f=>f.key.startsWith('time.')),query);
 }
 const plan=await understand(simpleRequest('Essen morgen in Basel'),{},new AbortController().signal);
 assert.equal(plan.facts.find(f=>f.key==='time.date').value.date,'2026-12-02');
 assert.ok(!plan.facts.some(f=>f.key==='time.day_phase'));
});

test('uncovered words, contexts and overrides never enter the deterministic meal grammar',async()=>{
 const understand=await simpleProvider();
 for(const query of [
  'Lecker essen gehen heute Abend in Basel ohne Fleisch',
  'Nicht essen gehen heute Abend in Basel',
  'Lecker essen gehen heute Abend in Basel und Bier trinken',
  'Essen gehen heute Abend in Basel mit zwei Kindern',
  'Essen gehen in Basel heute Abend nur draussen',
  'Gestern wollten wir essen gehen heute Abend in Basel',
  'Essen gehen heute Abend in Basel oder Riehen',
  'Essen gehen in Ruhe', 'Essen gehen heute Abend in New York',
  'Essen gehen heute Abend in Basel, falls es nicht regnet',
  'Essen gehen morgen Abend in Basel um 19 Uhr',
  'Essen gehen heute Abend in Basel maximal 20 CHF',
 ]) await assert.rejects(understand(simpleRequest(query),{},new AbortController().signal),/UNEXPECTED_MODEL_CALL/,query);
 const query='Lecker essen gehen heute Abend in Basel';
 for(const change of [
  {explicit:{targetCity:'Basel',targetCityRole:'SEARCH_CONTEXT',moods:[],budget:{amount:20}}},
  {explicit:{targetCity:'Basel',targetCityRole:'SEARCH_CONTEXT',moods:['cozy']}},
  {explicit:{targetCity:'Riehen',targetCityRole:'EXPLICIT',moods:[]}},
  {alternativeRequested:true}, {previouslyPresentedCandidateIds:['prior']}, {rejectedCandidateIds:['prior']},
 ]) await assert.rejects(understand({...simpleRequest(query),...change},{},new AbortController().signal),/UNEXPECTED_MODEL_CALL/);
 const disabled=await simpleProvider({fastSimpleSearch:false});
 await assert.rejects(disabled(simpleRequest(query),{},new AbortController().signal),/UNEXPECTED_MODEL_CALL/);
});

test('simple dinner HTTP chain retrieves a real evening meal, excluding lunch-only and drinks-only fixtures',async()=>{
 const {exercise}=await import('./librarian-active-route-fixtures.mjs');
 const {profile,offer,binding,reference}=await import('./librarian-matching-fixtures.mjs');
 const dinner=binding(401,profile());
 const lunch=binding(402,profile([{...offer('lunch','LUNCH'),schedule:[{weekday:3,start:'11:00',end:'14:00'}]}]));
 const bar=binding(403,profile([offer('drinks','DRINKS')],undefined,'BAR'));
 const understand=await simpleProvider({now:()=>new Date(reference.now)});
 for(const text of ['Lecker essen gehen heute Abend in basel','Lecker essen gehen in basel heute abend']) {
  const result=await exercise({text,catalog:[dinner,lunch,bar],understandOverride:understand});
  assert.equal(result.status,200,JSON.stringify(result.diagnostics));
  assert.equal(result.reads,1);
  assert.equal(result.body.primaryCandidateId,dinner.decisionProjection.spotId,JSON.stringify(result.body));
  assert.ok(result.body.candidates.filter(c=>c.rank!==null).every(c=>c.spotId===dinner.decisionProjection.spotId));
 }
});
