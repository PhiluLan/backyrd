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
