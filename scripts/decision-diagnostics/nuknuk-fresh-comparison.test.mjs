import test from 'node:test';
import assert from 'node:assert/strict';
import {freshComparisonCases,evaluateFreshComparison,ALIASES} from './nuknuk-fresh-comparison.mjs';
const rows=freshComparisonCases();
const response=(target,kind='r13')=>({status:200,response:{model:ALIASES[kind],choices:[{finish_reason:'stop',message:{content:JSON.stringify(target)}}]}});
const fact=(key,value)=>({id:'added',key,value,modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]});
test('100 fresh cases balance language and cluster 50 scenarios before inference',()=>{
 assert.equal(rows.length,100);assert.equal(new Set(rows.map(r=>r.query)).size,100);assert.equal(new Set(rows.map(r=>r.id)).size,100);
 assert.equal(rows.filter(r=>r.locale==='de').length,50);assert.equal(rows.filter(r=>r.locale==='de-CH').length,50);assert.equal(new Set(rows.map(r=>r.scenarioGroup)).size,50);assert.equal(new Set(rows.map(r=>r.family)).size,15);
});
test('both actual profile gold representations preserve the same 100 meanings',()=>{
 for(const kind of ['r10','r13'])for(const row of rows){const target=kind==='r10'?row.r10Target:row.target;assert.equal(evaluateFreshComparison(row,response(target,kind),kind).ok,true,kind+':'+row.id);}
});
test('duration cannot pass a start-in-90-minutes case through the constraint wrapper',()=>{
 const row=rows.find(r=>r.family==='plus-90');const target=structuredClone(row.target);target.meaning.facts=target.meaning.facts.filter(f=>f.key!=='time.visit_intent');target.meaning.facts.push(fact('time.duration',{amount:90,operator:'LTE',unit:'MINUTES',measurementScope:'AVAILABLE_TOTAL',includes:['TRAVEL','ACTIVITY','RETURN']}));assert.equal(evaluateFreshComparison(row,response(target),'r13').ok,false);
});
test('today default remains acceptable while an invented tomorrow fails',()=>{
 const row=rows.find(r=>r.family==='location-intent');const target=structuredClone(row.r10Target);const format=date=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Zurich',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
 target.meaning.facts.push(fact('time.date',{date:format(new Date(row.reference.now)),operator:'EQ',timezone:'Europe/Zurich'}));assert.equal(evaluateFreshComparison(row,response(target,'r10'),'r10').ok,true);
 target.meaning.facts.at(-1).value.date=format(new Date(Date.parse(row.reference.now)+86400000));assert.equal(evaluateFreshComparison(row,response(target,'r10'),'r10').ok,false);
});
test('wrong aggregate group counts and extra meal offers are real failures',()=>{
 const group=rows.find(r=>r.constraints.adults===2&&r.constraints.ages.length===2);const target=structuredClone(group.target);target.meaning.facts.push(fact('people.count',{amount:6,operator:'EQ',unit:'PEOPLE'}));assert.equal(evaluateFreshComparison(group,response(target),'r13').ok,false);
 const museum=rows.find(r=>r.constraints.ownFood);const food=structuredClone(museum.target);food.meaning.facts.push(fact('food.meal',{text:'meal'}));assert.equal(evaluateFreshComparison(museum,response(food),'r13').ok,false);
});
test('response aliases cannot be swapped between candidate and baseline',()=>{
 const row=rows[0];const record=response(row.target);record.response.model=ALIASES.r10;assert.equal(evaluateFreshComparison(row,record,'r13').ok,false);
});
