import test from 'node:test';
import assert from 'node:assert/strict';
import {swissCases,swissContinuationCases} from './nuknuk-r14-swiss-cases.mjs';
import {evaluationRow,evaluateSwissComparison,ALIASES} from './nuknuk-r14-evaluate.mjs';
const rows=swissCases('DEV').map(evaluationRow);
const answer=(row,change=()=>{},model=ALIASES.r14)=>{const target=structuredClone(row.target);change(target.meaning.facts);return{status:200,response:{model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(target)}}]}};};
test('all authored Swiss evaluation targets pass the existing rubric with either bound model',()=>{
 for(const row of rows)for(const kind of ['r13','r14'])assert.equal(evaluateSwissComparison(row,answer(row,()=>{},ALIASES[kind]),kind).ok,true,row.id);
});
test('wrong weekdays, delay versus duration, and invented now are real errors',()=>{
 const weekday=rows.find(r=>r.id.endsWith('weekday-3'));
 assert.equal(evaluateSwissComparison(weekday,answer(weekday,f=>{f.find(x=>x.key==='time.visit_intent').value.weekday='TUESDAY';}),'r14').ok,false);
 const delay=rows.find(r=>r.family==='delay');
 assert.equal(evaluateSwissComparison(delay,answer(delay,f=>{const x=f.find(x=>x.key==='time.visit_intent');x.key='time.duration';x.value={amount:90,operator:'LTE',unit:'MINUTES',measurementScope:'AVAILABLE_TOTAL',includes:['TRAVEL','ACTIVITY','RETURN']};}),'r14').ok,false);
 const context=rows.find(r=>r.family==='context');
 assert.equal(evaluateSwissComparison(context,answer(context,f=>f.push({id:'invented',key:'time.visit_intent',value:{kind:'NOW'},subjectIds:[],modality:'REQUIRED',basis:'EXPLICIT'})),'r14').ok,false);
});
test('invented money is not excused by correctly recognizing an available duration',()=>{
 const row=rows.find(r=>r.family==='duration');
 const score=evaluateSwissComparison(row,answer(row,f=>f.push({id:'money',key:'budget.maximum',value:{amount:60,operator:'LTE',currency:'CHF'},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]})),'r14');
 assert.equal(score.ok,false);assert.equal(score.checks?.noBudget,false);
});
test('model identity cannot be changed to obtain a semantic score',()=>{
 assert.equal(evaluateSwissComparison(rows[0],answer(rows[0],()=>{},ALIASES.r13),'r14').ok,false);
 assert.throws(()=>evaluateSwissComparison(rows[0],answer(rows[0]),'unbound'),/kind_invalid/);
});

test('the Founder-approved today default stays accepted when no visit day is fixed',()=>{
 const row=rows.find(r=>r.id==='r14-dev-context-0');
 const score=evaluateSwissComparison(row,answer(row,f=>f.push({id:'default-date',key:'time.date',value:{date:row.reference.now.slice(0,10),operator:'EQ',timezone:'Europe/Zurich'},modality:'REQUIRED',basis:'INFERRED',subjectIds:[]})),'r14');
 assert.equal(score.ok,true,JSON.stringify(score));
});


test('all R15 held-out gold targets pass without weakening the existing rubric',()=>{
 for(const row of swissContinuationCases('TEST').map(evaluationRow))for(const kind of ['r14','r15'])assert.equal(evaluateSwissComparison(row,answer(row,()=>{},ALIASES[kind]),kind).ok,true,row.id);
});
test('R15 same-place loss and booking field regression remain failures',()=>{
 const same=swissContinuationCases('TEST').map(evaluationRow).find(r=>r.expectations?.samePlace===true);
 const broken=answer(same,()=>{},ALIASES.r15);const raw=JSON.parse(broken.response.choices[0].message.content);raw.meaning.bindings=raw.meaning.bindings.filter(b=>b.kind!=='SAME_PLACE');broken.response.choices[0].message.content=JSON.stringify(raw);
 assert.equal(evaluateSwissComparison(same,broken,'r15').ok,false);
 const booking=swissContinuationCases('TEST').map(evaluationRow).find(r=>r.expectations?.booking==='PREFERRED');
 assert.equal(evaluateSwissComparison(booking,answer(booking,f=>{f.find(x=>x.key==='participation.booking').key='participation.format';},ALIASES.r15),'r15').ok,false);
});
