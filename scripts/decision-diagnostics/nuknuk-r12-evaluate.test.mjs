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
