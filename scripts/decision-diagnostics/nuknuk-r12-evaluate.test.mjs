import test from 'node:test';
import assert from 'node:assert/strict';
import {repairCases} from './nuknuk-r12-cases.mjs';
import {evaluateTemporalAnswer} from './nuknuk-temporal-evaluate.mjs';
const rows=repairCases();
function grade(row,raw=row.target){return evaluateTemporalAnswer(row,{status:200,response:{model:'nuknuk-9b-r12',choices:[{finish_reason:'stop',message:{content:JSON.stringify(raw)}}]}},{kind:'r12',model:'nuknuk-9b-r12'});}
test('all authored targets satisfy the independent semantic checks',()=>{for(const row of rows)assert.equal(grade(row).ok,true,row.id);});
for(const [family,key,mutation]of [
 ['booking-polarity','participation.booking',f=>f.modality='NOT_REQUIRED'],
 ['guidance-polarity','participation.format',f=>f.value={text:'guided'}],
 ['area-grounding','offer.temperature',f=>{f.key='offer.area';f.value={text:'outdoor'};}],
])test(`reject CTO defect: ${family}`,()=>{const row=rows.find(r=>r.family===family&&(!r.expectations.booking||r.expectations.booking==='REQUIRED'));const raw=structuredClone(row.target);mutation(raw.meaning.facts.find(f=>f.key===key));assert.equal(grade(row,raw).ok,false);});
test('sequence alone does not satisfy same-place meaning',()=>{const row=rows.find(r=>r.family==='sequence-same-place'&&r.expectations.samePlace);const raw=structuredClone(row.target);raw.meaning.bindings=raw.meaning.bindings.filter(b=>b.kind!=='SAME_PLACE');assert.equal(grade(row,raw).ok,false);});
test('an unrelated permission cannot satisfy bringing own food',()=>{const row=rows.find(r=>r.expectations?.ownFood);const raw=structuredClone(row.target);raw.meaning.facts.find(f=>f.key==='participation.permission').value={text:'Hunde erlaubt'};assert.equal(grade(row,raw).ok,false);});
test('ages are not participant counts',()=>{const row=rows.find(r=>r.family==='group-age');const raw=structuredClone(row.target);raw.meaning.facts.find(f=>f.key==='people.count').value.amount=16;assert.equal(grade(row,raw).ok,false);});

test('correction day labels cover every day, goal and language independently',async()=>{
 const {correctionCases}=await import('./nuknuk-r12-cases.mjs');const rows=correctionCases(),days=rows.filter(r=>r.family==='days');assert.equal(days.length,96);const matrix=new Map();
 for(const r of days){const goal=r.target.meaning.facts.find(f=>['food.meal','food.drink'].includes(f.key)).value.text;const key=[r.r12TimeValue.days,goal,r.locale].join(':');matrix.set(key,(matrix.get(key)??0)+1);assert.equal(r.r12TimeValue.kind,'DAYS_FROM_TODAY');}
 for(const day of [0,1,2])assert.equal(new Set(days.filter(r=>r.r12TimeValue.days===day).map(r=>new Date(r.reference.now).getUTCFullYear())).size,4);
 assert.equal(matrix.size,24);assert.ok([...matrix.values()].every(n=>n===4));assert.equal(rows.length,312);
 for(const row of rows)assert.equal(grade(row).ok,true,row.id);
});


test('correction data retains hard noise requests as well as noise indifference',async()=>{
 const {correctionCases}=await import('./nuknuk-r12-cases.mjs');const rows=correctionCases(),hard=rows.filter(r=>r.expectations?.noise);assert.equal(hard.length,4);assert.deepEqual([...new Set(hard.map(r=>r.expectations.noise.value))].sort(),['loud','quiet']);assert.ok(rows.some(r=>r.expectations?.openNoise));
 const row=hard[0],wrong=structuredClone(row.target);wrong.meaning.facts.find(f=>f.key==='atmosphere.noise').modality='NOT_REQUIRED';assert.equal(grade(row,wrong).ok,false);
});


test('temperature examples include cool and unspecified water, with no invented requirement',async()=>{
 const {correctionCases}=await import('./nuknuk-r12-cases.mjs');const rows=correctionCases().filter(r=>r.family==='area-grounding');assert.equal(rows.length,32);assert.equal(rows.filter(r=>r.expectations.noTemperature).length,8);assert.equal(rows.filter(r=>r.expectations.temperature==='cool_water').length,8);
 const row=rows.find(r=>r.expectations.noTemperature),wrong=structuredClone(row.target);wrong.meaning.facts.push({id:'inventedTemp',key:'offer.temperature',value:{text:'warm_water'},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]});assert.equal(grade(row,wrong).ok,false);
});
