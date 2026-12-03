import test from 'node:test';
import assert from 'node:assert/strict';
import {fact,request,profile,offer,binding,search,meal,date,evening,worldFact,prop} from './librarian-matching-fixtures.mjs';
import {exercise} from './librarian-active-route-fixtures.mjs';
import {prepareLibrarianRequest,LUNA_LIBRARIAN_CONTRACT_VERSION} from '../dist/product-luna-librarian.js';

const now='2026-10-15T16:00:00Z'; // 18:00 Europe/Zurich, same day as date().
const at=(time)=>fact('arrival','time.clock_start',{time,operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[]);
const quick=(subjects=[])=>fact('tempo','time.duration_quality','short','CONTEXT',subjects);
function restaurant(end,{kitchenEnd,breakAt,index=1200}={}){
 const data=profile([{...offer(),schedule:[{weekday:4,start:'17:00',end}]}]);
 const b=binding(index,data);
 b.decisionProjection.facts.find(f=>f.key==='hours.regular').value=[{day:'THURSDAY',intervals:breakAt
  ?[{start:'17:00',end:breakAt},{start:'20:00',end}]:[{start:'17:00',end}]}];
 if(kitchenEnd)b.decisionProjection.facts.push(worldFact('hours.kitchen',[{day:'THURSDAY',intervals:[{start:'17:00',end:kitchenEnd}]}]));
 return b;
}
const run=(facts,catalog,current=now,extra={})=>search(request(facts,extra),catalog,{authority:{city:'Basel',now:current}});
const reserve=r=>[...r.ranked,...r.unresolved,...r.excluded][0]?.facts.find(f=>f.mealVisitReserve)?.mealVisitReserve;

test('quick dinner now fits 19:30 closing; a planned evening at the same moment does not',()=>{
 const catalog=[restaurant('19:30')];
 const short=run([meal(),date(),at('18:00'),quick()],catalog);
 assert.equal(short.ranked.length,1);
 assert.deepEqual([reserve(short).mode,reserve(short).minimumStayMinutes,reserve(short).leadMinutes],['QUICK',45,0]);
 const planned=run([meal(),date(),evening()],catalog);
 assert.equal(planned.ranked.length,0);
 assert.deepEqual([reserve(planned).mode,reserve(planned).minimumStayMinutes,reserve(planned).leadMinutes,reserve(planned).arrivalNotBeforeMinute],['PLANNED',90,30,1110]);
});
test('at 19:00, 20:30 closing fits quick eating but not an evening with arrival lead',()=>{
 const current='2026-10-15T17:00:00Z',catalog=[restaurant('20:30')];
 assert.equal(run([meal(),date(),at('19:00'),quick()],catalog,current).ranked.length,1);
 assert.equal(run([meal(),date(),evening()],catalog,current).ranked.length,0);
});
test('an explicit arrival overrides the lead but still leaves the planned meal reserve',()=>{
 const result=run([meal(),date(),at('19:00')],[restaurant('20:30')]);
 assert.equal(result.ranked.length,1);
 assert.equal(reserve(result).minimumStayMinutes,90);
 assert.equal(reserve(result).leadMinutes,0);
 assert.equal(run([meal(),date(),at('19:00')],[restaurant('20:29')]).ranked.length,0);
});
test('a kitchen may close during the meal if it serves arrival and the venue remains open',()=>{
 assert.equal(run([meal(),date(),evening()],[restaurant('20:00',{kitchenEnd:'19:00'})]).ranked.length,1);
 assert.equal(run([meal(),date(),evening()],[restaurant('20:00',{kitchenEnd:'18:30'})]).ranked.length,0);
});
test('the selected offer must still provide the whole visit reserve',()=>{
 const b=restaurant('23:00');
 b.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers[0].schedule=[{weekday:4,start:'17:00',end:'19:00'}];
 assert.equal(run([meal(),date(),evening()],[b]).ranked.length,0);
});
test('a documented long meal overrides the standard reserve and is not proposed as quick',()=>{
 const b=restaurant('20:00');
 b.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers[0].properties.push(prop('time.duration',120));
 const planned=run([meal(),date(),evening()],[b]);
 assert.equal(planned.ranked.length,0);
 assert.equal(reserve(planned).minimumStayMinutes,120);
 assert.equal(run([meal(),date(),at('18:00'),quick()],[b]).ranked.length,0);
});
test('a short visit cannot use less than 45 minutes or bridge a venue break',()=>{
 assert.equal(run([meal(),date(),at('18:00'),quick()],[restaurant('18:44')]).ranked.length,0);
 assert.equal(run([meal(),date(),at('18:00'),quick()],[restaurant('18:45')]).ranked.length,1);
 assert.equal(run([meal(),date(),at('18:00')],[restaurant('23:00',{breakAt:'19:00'})]).ranked.length,0);
});
test('company neither invents romance nor changes the reserve',()=>{
 const company=fact('company','people.relationship','Ehefrau','CONTEXT',[]);
 const single=run([meal(),date(),evening()],[restaurant('20:00')]);
 const together=run([meal(),date(),evening(),company],[restaurant('20:00')]);
 assert.equal(together.ranked.length,1);
 assert.equal(reserve(together).minimumStayMinutes,reserve(single).minimumStayMinutes);
 assert.ok(!together.ranked[0].facts.some(f=>f.family==='experience.occasion'));
});
test('quick tempo attached to a different activity or person cannot shorten the meal',()=>{
 const mealScoped={...meal(),subjectIds:['a1']};
 const museum=fact('museum','offer.kind','Museum','PREFERRED',['a2']);
 for(const cue of [quick(['a2']),quick(['p1']),quick()]){
  const r=run([mealScoped,museum,date(),evening(),cue],[restaurant('19:30')]);
  assert.equal(r.ranked.length,0);
  assert.notEqual(reserve(r)?.mode,'QUICK');
 }
});
test('unbound alternative tempo cannot shorten every branch, but an explicit meal scope can',()=>{
 const one={...meal(),subjectIds:['a1']},two={...meal(),id:'meal2',subjectIds:['a2']};
 const logic={kind:'ALL',children:[{kind:'FACT',factId:'date'},{kind:'FACT',factId:'evening'},
  {kind:'ANY',strength:'REQUIRED',children:[{kind:'FACT',factId:one.id},{kind:'FACT',factId:two.id}]}]};
 const unbound=run([one,two,date(),evening(),quick()],[restaurant('19:30')],now,{logic});
 assert.equal(unbound.ranked.length,0);
 const scoped=run([one,two,date(),evening(),quick(['a1'])],[restaurant('19:30')],now,{logic});
 assert.equal(scoped.ranked.length,1);
 assert.equal(reserve(scoped).mode,'QUICK');
});
test('travel or another activity duration does not erase the meal reserve',()=>{
 const walk=fact('walk','time.duration',{amount:10,operator:'LTE',unit:'MINUTES',measurementScope:'WALKING',includes:['TRAVEL']},'REQUIRED',[]);
 const other=fact('other','time.duration',{amount:30,operator:'EQ',unit:'MINUTES',measurementScope:'ACTIVITY',includes:['ACTIVITY']},'REQUIRED',['a2']);
 for(const f of [walk,other]){
  const r=run([{...meal(),subjectIds:['a1']},date(),evening(),f],[restaurant('19:30')]);
  assert.equal(r.ranked.length,0);
  assert.equal(reserve(r)?.minimumStayMinutes,90);
 }
});
test('negated, inapplicable or contradictory qualitative cues cannot shorten a planned meal',()=>{
 const noQuick={...quick(),modality:'EXCLUDED'};
 const travel=fact('tempo','time.duration_quality','kurze Anfahrt','CONTEXT',[]);
 const relaxed=fact('relaxed','time.duration_quality','relaxed','CONTEXT',[]);
 for(const cues of [[noQuick],[travel],[quick(),relaxed]]){
  const r=run([meal(),date(),evening(),...cues],[restaurant('19:30')]);
  assert.equal(r.ranked.length,0);
  assert.notEqual(reserve(r)?.mode,'QUICK');
 }
});
test('explicit ends and numeric visit durations are not overwritten by a default reserve',()=>{
 const end=fact('end','time.clock_end',{time:'19:00',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[]);
 const bounded=run([meal(),date(),at('18:00'),end],[restaurant('19:00')]);
 assert.equal(bounded.ranked.length,1);
 assert.equal(reserve(bounded),undefined);
 const duration=fact('duration','time.duration',{amount:30,operator:'EQ',unit:'MINUTES',measurementScope:'VISIT',includes:['ACTIVITY']},'REQUIRED',[]);
 assert.equal(reserve(run([meal(),date(),at('18:00'),duration],[restaurant('23:00')])),undefined);
});
test('future evening searches do not add a lead relative to the wrong calendar day',()=>{
 const r=run([meal(),date(),evening()],[restaurant('20:00')],'2026-10-14T19:00:00Z');
 assert.equal(r.ranked.length,1);
 assert.equal(reserve(r).leadMinutes,0);
});
test('a non-meal visit keeps arrival-point semantics',()=>{
 const drink=fact('drink','food.drink','Bier','REQUIRED',[]);
 const b=restaurant('18:01');b.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers=[{...offer('drink','DRINKS'),properties:[{key:'food.drink',value:'Bier',label:null,state:'KNOWN',conditions:{event:null,dayparts:[],weekdays:[],validFrom:null,validUntil:null}}],schedule:[{weekday:4,start:'17:00',end:'18:01'}]}];
 const r=run([drink,date(),at('18:00')],[b]);
 assert.equal(r.ranked.length,1);
 assert.equal(reserve(r),undefined);
});
test('the Product response explains the reserve as a planning assumption, not guaranteed service',async()=>{
 const text='Heute Abend mit meiner Frau essen';
 const meaning=prepareLibrarianRequest({contractVersion:LUNA_LIBRARIAN_CONTRACT_VERSION,sourceText:text,
  reference:{now,timezone:'Europe/Zurich'},output:request([meal(),date(),evening()]).raw});
 const result=await exercise({text,meaning,catalog:[restaurant('20:00')],understandOverride:async()=>meaning,
  runtimeReference:{now,timezone:'Europe/Zurich'},runtimeAuthority:{city:'Basel',now}});
 assert.equal(result.status,200);
 const reason=result.body.candidates.find(c=>c.rank===1)?.reasons.find(r=>r.code==='librarian-meal-planning-reserve');
 assert.ok(reason);
 assert.equal(reason.confirmed,false);
 assert.match(reason.statement,/90 Minuten/);
 assert.match(reason.statement,/30 Minuten/);
 assert.match(reason.statement,/keine garantierte Bedienzeit/);
});
