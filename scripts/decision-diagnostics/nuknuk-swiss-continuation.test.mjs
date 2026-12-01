import test from 'node:test';import assert from 'node:assert/strict';
import {swissContinuationCases}from './nuknuk-r14-swiss-cases.mjs';
const rows=Object.fromEntries(['TRAIN','DEV','TEST'].map(s=>[s,swissContinuationCases(s)]));
test('all splits are disjoint in text and scenario; exact inventories',()=>{
 const text=new Set(),groups=new Map();
 for(const[split,rs]of Object.entries(rows)){assert.equal(rs.length,split==='TRAIN'?384:96);for(const r of rs){assert(!text.has(r.query));text.add(r.query);assert(!groups.has(r.scenarioGroup)||groups.get(r.scenarioGroup)===split);groups.set(r.scenarioGroup,split);assert.equal(r.split,split);}}
});
test('weekday label varies independently of city, goal and clock',()=>{
 for(const rs of Object.values(rows)){const groups=Map.groupBy(rs.filter(r=>r.family==='weekday'),r=>r.contrastGroup);for(const group of groups.values()){
  assert.equal(group.length,7);assert.equal(new Set(group.map(r=>r.target.meaning.facts.find(f=>f.key==='location.destination').value.text)).size,1);
  assert.equal(new Set(group.map(r=>JSON.stringify(r.reference))).size,1);
  assert.deepEqual(new Set(group.map(r=>r.r12TimeValue.weekday)),new Set(['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY']));
 }}
});
test('temperature and required same place have counterfactuals in every context',()=>{
 for(const rs of Object.values(rows))for(const family of ['temperature','same-place','booking'])for(const group of Map.groupBy(rs.filter(r=>r.family===family),r=>r.contrastGroup).values()){
  assert.equal(group.length,2);assert.equal(new Set(group.map(r=>JSON.stringify(r.reference))).size,1);
  if(family==='temperature'){assert.deepEqual(new Set(group.map(r=>r.expectations.temperature)),new Set(['cool_water','warm_water']));assert(group.every(r=>r.expectations.noArea));}
  if(family==='same-place')assert.deepEqual(new Set(group.map(r=>r.expectations.samePlace)),new Set([true,false]));
  if(family==='booking')assert.deepEqual(new Set(group.map(r=>r.expectations.booking)),new Set(['REQUIRED','PREFERRED']));
 }
});
test('time boundaries distinguish intent and duration with no monetary requirement',()=>{
 for(const rs of Object.values(rows))for(const r of rs.filter(r=>r.family==='time-boundary')){
  if(r.id.endsWith('total180')||r.id.endsWith('total90')){assert.equal(r.intent,null);assert(r.expectations.noBudget);assert.equal(r.target.meaning.facts.filter(f=>f.key==='time.duration').length,1);}
  if(r.id.endsWith('now')||r.id.endsWith('notdelay'))assert.equal(r.r12TimeValue.kind,'NOW');
 }
});
