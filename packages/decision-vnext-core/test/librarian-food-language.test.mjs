import test from 'node:test';
import assert from 'node:assert/strict';
import { validateNuknukCompactSearch } from "../dist/nuknuk-understanding.js";
import { reference, date, evening, fact, request, profile, offer, area, prop, price, binding, search, budget, worldFact } from './librarian-matching-fixtures.mjs';
import {exercise} from './librarian-active-route-fixtures.mjs';
import {readFileSync} from 'node:fs';
import {prepareLibrarianRequest,LUNA_LIBRARIAN_CONTRACT_VERSION} from '../dist/product-luna-librarian.js';

const foodAlternative = (both=false) => request([
  fact('family','condition.children','children_activity','REQUIRED',['a1']),
  fact('meal','food.meal','meal','REQUIRED',['a2']),
  fact('snack','food.meal','snacks','REQUIRED',['a2']),
],{logic:{kind:'ALL',children:[{kind:'FACT',factId:'family'},{kind:both?'ALL':'ANY',...(both?{}:{strength:'REQUIRED'}),children:[{kind:'FACT',factId:'meal'},{kind:'FACT',factId:'snack'}]}]},bindings:[{kind:'SAME_PLACE',factIds:['family','meal']},{kind:'SAME_PLACE',factIds:['family','snack']}]});
const familyVenue = (food='meal') => profile([
  offer('play','MOVEMENT_PLAY',['playroom']),
  ...(food ? [offer('cafe','CAFE',['cafe'],[prop('food.meal_extent',food==='meal'?'Essen':food==='snacks'?'Snacks':food)])] : []),
],[area('playroom'),area('cafe')]);

// Same authoring shape as the bakery omission: verified CAFE + bakery food
// offers and venue beverage groups, without a duplicate named coffee offer.
const bakeryBeverage = (extra=[]) => {
 const p=profile([offer('bread','GASTRONOMY',['inside'],[prop('food.meal_extent','Snacks')],[]),offer('lunch','LUNCH',['inside'],[],[])],[area('inside')],'COFFEE_DAYTIME');
 const b=binding(801,p);
 const replacements=[worldFact('classification.place_types',['BAKERY','CAFE']),worldFact('offering.groups',['COFFEE','TEA','BAKED_GOODS']),...extra];
 for(const row of replacements) {
  b.decisionProjection.facts=b.decisionProjection.facts.filter(f=>f.key!==row.key);
  b.decisionProjection.facts.push(row);
 }
 return b;
};
const coffeeVisit = (extra=[]) => request([fact('coffee','food.drink','coffee'),fact('cafe','offer.kind','CAFE'),date(),fact('clock','time.clock_start',{time:'12:00',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[]),...extra]);
test('verified venue beverage selection qualifies an independent cafe without a duplicate coffee offer',()=>{
 const b=bakeryBeverage(), before=structuredClone(b);
 const result=search(coffeeVisit(),[b]);
 assert.equal(result.ranked.length,1,JSON.stringify(result.unresolved));
 assert.deepEqual(result.ranked[0].offerIds,[],'venue evidence does not invent an offer');
 assert.deepEqual(b,before,'source profile remains unchanged');
 const subtype=bakeryBeverage([worldFact('classification.place_types',['COFFEE_HOUSE'])]);
 assert.equal(search(coffeeVisit(),[subtype]).ranked.length,1,'canonical cafe subtypes use the shared taxonomy');
 for(const text of ['Kaffee','coffee','Tee']) {
  const q=request([fact('drink','food.drink',text),date()]);
  assert.equal(search(q,[b]).ranked.length,1,text);
 }
 assert.equal(search(request([fact('drink','food.drink','Bier'),date()]),[b]).ranked.length,0,'other beverages are not implied');
});
test('venue coffee never overrides scoped unknowns, conditions or restricted audiences',()=>{
 for(const property of [prop('food.drink',null,{state:'UNKNOWN'}),prop('food.drink','Kaffee',{conditions:{...prop('x',true).conditions,weekdays:[3]}}),prop('participation.audience','Nur für Hotelgäste')]) {
  const b=bakeryBeverage();
  b.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers[0].properties.push(property);
  assert.equal(search(coffeeVisit(),[b]).ranked.length,0,JSON.stringify(property));
 }
});
test('venue beverage groups do not prove closed visits, meals, rooms, prices or embedded public access',()=>{
 const b=bakeryBeverage();
 const closed=structuredClone(coffeeVisit().raw);closed.facts.find(f=>f.id==='clock').value.time='23:30';
 const closedRequest=request(closed.facts,closed);
 assert.equal(search(closedRequest,[b]).ranked.length,0);
 for(const extra of [[fact('room','offer.area','indoor')],[fact('meal','food.meal','meal')],budget(5)])
  assert.equal(search(coffeeVisit(extra),[b]).ranked.length,0,JSON.stringify(extra));
 const embedded=bakeryBeverage([worldFact('classification.place_types',['HOTEL','CAFE'])]);
 assert.equal(search(coffeeVisit(),[embedded]).ranked.length,0,'hotel cafe access is not established by overview groups');
 for(const extra of [{freshness:'STALE'},{trust:'UNVERIFIED'},{resolution:'UNKNOWN'}]) {
  const incomplete=bakeryBeverage([worldFact('offering.groups',['COFFEE'],extra)]);
  assert.throws(()=>search(coffeeVisit(),[incomplete]),/product_world_fact_not_current_verified|product_world_nonknowledge_invalid/,JSON.stringify(extra));
 }
 const excluded=request([fact('drink','food.drink','coffee','EXCLUDED'),date()]);
 assert.equal(search(excluded,[b]).ranked.length,0,'positive presence does not establish an exclusion');
});

test('brunch in a food family reaches the same evidenced offer as the activity family without accepting ordinary breakfast',async()=>{
 const catalog=[binding(1,profile([offer('brunch','BRUNCH')])),binding(2,profile([offer('breakfast','BREAKFAST')])),binding(3,profile([offer('dinner','DINNER')]))];
 const ranked=[];
 for(const key of ['experience.activity','food.meal','food.option']){
  const q=request([fact('brunch',key,'brunch')]);
  const result=search(q,catalog);
  assert.deepEqual(result.ranked.map(r=>r.spotId),[catalog[0].decisionProjection.spotId],JSON.stringify(result));
  assert.deepEqual(result.ranked[0].offerIds,['brunch']);
  ranked.push(result.ranked.map(r=>r.spotId));
  const live=await exercise({text:'Brunchen gehen',meaning:q,catalog});
  assert.equal(live.status,200,JSON.stringify(live.body));
  assert.equal(live.calls,1,'a valid food-family interpretation needs no correction call');
 }
 assert.deepEqual(ranked[0],ranked[1]);
 assert.deepEqual(ranked[1],ranked[2]);
});

test('family activity plus either food option can use a separate cafe at the same venue',()=>{
 const q=foodAlternative();
 assert.equal(q.diagnostics.some(d=>d.code==='CROSS_BRANCH_BINDING'),false,'a shared anchor and an active ANY branch coexist');
 for(const food of ['meal','snacks']){
  const p=familyVenue(food), result=search(q,[binding(1,p)]);
  assert.equal(result.ranked[0]?.status,'CONFIRMED',JSON.stringify(result.unresolved));
  assert.deepEqual(result.ranked[0].offerIds,['cafe','play']);
  assert.equal(result.ranked[0].selectedFactIds.includes(food==='meal'?'snack':'meal'),false);
 }
});
test('indoor outing plus food at the same venue keeps activity and dining areas separate',()=>{
 const original=foodAlternative().raw;
 const inside=fact('inside','offer.area','indoor','REQUIRED',['a1']);
 const companion=fact('companion','people.relationship','adult_accompanied','CONTEXT',[]);
 const q=request([...original.facts,inside,companion],{...original,facts:[...original.facts,inside,companion],logic:{kind:'ALL',children:[original.logic,{kind:'FACT',factId:'inside'}]}});
 for(const food of ['meal','snacks']){
  const p=familyVenue(food);
  const good=search(q,[binding(1,p)]);
  assert.equal(good.ranked.length,1,JSON.stringify(good.unresolved));
  assert.deepEqual(good.ranked[0].offerIds,['cafe','play']);
  // An indoor cafe does not make the actual outdoor activity an indoor outing.
  p.areas[0].kind='OUTDOOR';
  assert.equal(search(q,[binding(1,p)]).ranked.length,0);
 }
 const p=familyVenue('snacks');p.areas[1].kind='OUTDOOR';
 assert.equal(search(q,[binding(1,p)]).ranked.length,1,'only the activity was requested indoors');
 const diningInside=fact('diningInside','offer.area','indoor','REQUIRED',['a2']);
 const bothInside=request([...q.raw.facts,diningInside],{...q.raw,facts:[...q.raw.facts,diningInside],logic:{kind:'ALL',children:[q.raw.logic,{kind:'FACT',factId:'diningInside'}]}});
 assert.equal(search(bothInside,[binding(1,p)]).ranked.length,0,'explicit indoor dining remains binding');
});
test('food is still a duty: an activity alone, a family restaurant alone, or food at another venue cannot satisfy it',()=>{
 const q=foodAlternative();
 const onlyFood=profile([offer('dinner','DINNER',['inside'],[prop('condition.children','Kinderangebote')])],[area('inside',[prop('atmosphere.character','familienfreundlich')])]);
 for(const catalog of [[binding(1,familyVenue(null))],[binding(2,onlyFood)],[binding(1,familyVenue(null)),binding(2,onlyFood)],[binding(1,familyVenue('drinks'))]])
  assert.equal(search(q,catalog).ranked.length,0);
 assert.equal(search(foodAlternative(true),[binding(1,familyVenue('meal'))]).ranked.length,0,'AND must not become OR');
});
test('a general outing purpose adds no second service duty, while own-food permission and concrete activities stay binding',()=>{
 const facts=[fact('family','condition.children','children_activity'),fact('purpose','experience.purpose','Ausflug machen','CONTEXT'),fact('own','participation.permission','eigenes Essen mitbringen')];
 const q=request(facts),p=familyVenue(null);
 const withoutPermission=search(q,[binding(1,p)]);
 assert.equal(withoutPermission.ranked.length,0);
 assert.equal(withoutPermission.unresolved[0].facts.find(f=>f.factId==='family').state,'MET');
 assert.equal(withoutPermission.unresolved[0].facts.find(f=>f.factId==='own').reason,'EXTERNAL_CONSUMPTION_RULE_NOT_RECORDED','permission remains required when no rule is recorded');
 p.offers[0].properties.push(prop('participation.permission','eigenes Essen mitbringen'));
 assert.equal(search(q,[binding(1,p)]).ranked.length,1);
 const concrete=request([...facts,fact('animals','experience.activity','animals')]);
 assert.equal(search(concrete,[binding(1,p)]).ranked.length,0,'a specific additional activity is still required');
 const historical=request([...facts,fact('extra','experience.activity','Ausflug')]);
 assert.equal(search(historical,[binding(1,p)]).ranked.length,0,'matching never silently rewrites an emitted required fact');
});
test('properties attached to the same activity still cannot borrow a different cafe room',()=>{
 const q=request([fact('play','condition.children','children_activity'),fact('food','food.meal','meal')]);
 assert.equal(search(q,[binding(1,familyVenue())]).ranked.length,0);
});
test('family activity remains a priced activity; a cheap cafe cannot prove the whole outing budget',()=>{
 const original=foodAlternative().raw;
 const facts=[...original.facts,fact('budget','budget.maximum',{amount:5,operator:'LTE',currency:'CHF'},'REQUIRED',[]),fact('scope','budget.scope',{scope:'PER_PERSON'},'CONTEXT',[])];
 const costed=request(facts,{...original,facts});
 const p=familyVenue('meal');
 p.offers[0].prices=[price(50,{includes:'Eintritt'})];
 p.offers[1].prices=[price(1)];
 assert.equal(search(costed,[binding(1,p)]).ranked.length,0);
});
test('family activity aliases retain meaning without making a child menu an activity',()=>{
 for(const value of ['Familienaktivität','family activity','activité en famille']){
  const q=request([fact('family','experience.activity',value)]);
  assert.equal(search(q,[binding(1,familyVenue(null))]).ranked[0]?.status,'CONFIRMED');
  assert.equal(search(q,[binding(2,profile([offer('Kinderangebote','DINNER',['inside'],[prop('condition.children','Kinderangebote')])]))]).ranked.length,0);
 }
});
test('a catalogued snack can arrive in food.option without admitting unrelated dietary options',()=>{
 for(const key of ['food.meal','food.option']){
  const q=request([fact('food',key,'snacks')]);
  assert.equal(search(q,[binding(1,familyVenue('snacks'))]).ranked[0]?.status,'CONFIRMED');
  assert.equal(search(q,[binding(1,familyVenue('meal'))]).ranked.length,0);
 }
 assert.equal(search(request([fact('food','food.option','vegan')]),[binding(1,familyVenue('snacks'))]).ranked.length,0);
});
test('active HTTP chain preserves family plus food-or-snacks and rejects unconfirmed alternatives',async()=>{
 const result=await exercise({text:'familienaktivität wo es auch was zum Essen oder Snacks gibt',meaning:foodAlternative(),catalog:[binding(1,familyVenue('snacks')),binding(2,familyVenue(null))]});
 assert.equal(result.status,200,JSON.stringify(result.diagnostics));
 assert.equal(result.body.primaryCandidateId,binding(1,familyVenue('snacks')).decisionProjection.spotId);
 assert.ok(!result.body.candidates.some(c=>c.spotId===binding(2,familyVenue(null)).decisionProjection.spotId),
  'a venue without the requested food-or-snacks experience is not a fallback');
});
test('recorded malformed live meaning remains unchanged; matching never invents an OR or changes activity scope',()=>{
 const recorded=JSON.parse(readFileSync(new URL('./fixtures/family-food-live-failure.json',import.meta.url),'utf8'));
 const original=structuredClone(recorded.raw);
 const q=request(recorded.raw.facts,recorded.raw);
 assert.equal(search(q,[binding(1,familyVenue('meal'))]).ranked.length,0);
 assert.deepEqual(q.raw,original);
});
test('the real corrected model OR accepts meals-only and snacks-only venues without altering its extra activity facts',async()=>{
 const recorded=JSON.parse(readFileSync(new URL('./fixtures/family-food-live-or.json',import.meta.url),'utf8'));
 const q=request(recorded.raw.facts,recorded.raw);
 for(const food of ['meal','snacks']){
  const catalog=[binding(1,familyVenue(food)),binding(2,familyVenue(null))];
  const result=search(q,catalog);
  assert.equal(result.ranked.length,1,JSON.stringify(result.unresolved));
  assert.ok(result.ranked[0].facts.every(f=>!['REQUIRED','EXCLUDED'].includes(f.modality)||f.state==='MET'));
  const http=await exercise({text:recorded.query,meaning:q,catalog});
  assert.equal(http.status,200);
  assert.equal(http.body.primaryCandidateId,catalog[0].decisionProjection.spotId);
  assert.equal(http.body.candidates.find(c=>c.rank===1).rankVector.worldEvidence.confirmedReasonCount,2,'duplicate consumption aliases are one ranking reason');
 }
 assert.deepEqual(q.raw,recorded.raw);
 for(const key of ['experience.activity','offer.kind','food.meal','food.option']){
  assert.equal(search(request([fact('food',key,'snacks')]),[binding(1,familyVenue('snacks'))]).ranked[0]?.status,'CONFIRMED');
 }
 assert.equal(search(request([fact('food','experience.activity','Klettern')]),[binding(1,familyVenue('snacks'))]).ranked.length,0);
});
test('recorded small-snack lists support snacks but generic gastronomy does not turn them into meals',()=>{
 const recorded=JSON.parse(readFileSync(new URL('./fixtures/family-food-live-or.json',import.meta.url),'utf8'));
 const q=request(recorded.raw.facts,recorded.raw);
 for(const extent of ['Kleine Snacks','Gerichte und kleine Snacks','small snacks']){
  const p=familyVenue(extent);p.offers[1].kind='GASTRONOMY';
  const catalog=[binding(1,p)];
  const result=search(q,catalog);
  assert.equal(result.ranked[0]?.status,'CONFIRMED',JSON.stringify(result.unresolved));
  assert.deepEqual(result.ranked[0].selectedFactIds,['f1','f4','f5']);
  assert.equal(search(request([fact('food','food.meal','meal')]),catalog).ranked.length,0);
 }
 for(const extent of ['keine Snacks','nur nach Vorbestellung Snacks']){
  assert.equal(search(request([fact('food','food.meal','snacks')]),[binding(1,familyVenue(extent))]).ranked.length,0);
 }
});

// Expected outcomes describe product duties, independently of the matching implementation.
// The source sentence is not interpreted by this deterministic stage.
for (const kind of ['LUNCH', 'DINNER', 'FULL_MEAL']) {
  test(`a normalized food.meal wish can use a real ${kind} offer`, () => {
    const result = search(request([fact('food', 'food.meal', 'essen gehen')]), [binding(1, profile([offer('food', kind)]))]);
    assert.equal(result.ranked[0]?.status, 'CONFIRMED');
    assert.deepEqual(result.ranked[0].offerIds, ['food']);
    assert.equal(result.ranked[0].facts.find(f => f.factId === 'food').family, 'food.meal');
  });
}
test('a drinks offer alone does not prove a meal', () => {
  const r = search(request([fact('food', 'food.meal', 'essen gehen')]), [binding(1, profile([offer('bar', 'DRINKS')]))]);
  assert.equal(r.ranked.length, 0);
  assert.equal(r.unresolved.length, 1);
});
test('generic drinking can use the drinks offer, while wine still needs wine evidence', () => {
  const catalog = [binding(1, profile([offer('bar', 'DRINKS')]))];
  assert.equal(search(request([fact('drink', 'food.drink', 'etwas trinken')]), catalog).ranked[0]?.status, 'CONFIRMED');
  assert.equal(search(request([fact('drink', 'food.drink', 'Wein')]), catalog).ranked.length, 0);
});
test('a museum meal request uses its dining offer, preserving venue and meal separately', () => {
  const p = profile([offer('entry', 'SELF_GUIDED_VISIT'), offer('food', 'LUNCH')], [area()], 'MUSEUM');
  const q = request([fact('museum', 'offer.kind', 'Museum', 'REQUIRED', []), fact('food', 'food.meal', 'essen gehen')]);
  assert.equal(search(q, [binding(1, p)]).ranked[0]?.status, 'CONFIRMED');
});
test('diet and budget remain attached to the meal selected through food.meal', () => {
  const p = profile([offer('food', 'DINNER', ['inside'], [prop('food.diet', 'vegan')], [price(30)]), offer('bar', 'DRINKS', ['inside'], [], [price(5)])]);
  const q = request([fact('food', 'food.meal', 'essen gehen'), fact('diet', 'food.diet', 'vegan'), ...budget(35)]);
  const r = search(q, [binding(1, p)]);
  assert.equal(r.ranked[0]?.status, 'CONFIRMED');
  assert.deepEqual(r.ranked[0].offerIds, ['food']);
});
test('diet in another meal cannot satisfy the requested dinner', () => {
  const p = profile([offer('dinner', 'DINNER'), offer('lunch', 'LUNCH', ['inside'], [prop('food.diet', 'vegan')])]);
  const q = request([fact('dinner', 'food.meal', 'Abendessen'), fact('diet', 'food.diet', 'vegan')]);
  const r = search(q, [binding(1, p)]);
  assert.notEqual(r.ranked[0]?.status, 'CONFIRMED');
});
test('a cheap drink does not lower a meal budget through the food.meal family', () => {
  const p = profile([offer('food', 'DINNER', ['inside'], [], [price(65)]), offer('bar', 'DRINKS', ['inside'], [], [price(5)])]);
  const r = search(request([fact('food', 'food.meal', 'essen gehen'), ...budget(35)]), [binding(1, p)]);
  assert.ok(r.excluded[0]?.failedFactIds.includes('money'));
});
test('an unrecognized food concept remains unknown rather than becoming a meal', () => {
  const r = search(request([fact('food', 'food.meal', 'unbekanntes Spezialangebot')]), [binding(1, profile())]);
  assert.equal(r.ranked.length, 0);
  assert.equal(r.unresolved[0].facts.find(f => f.factId === 'food').state, 'UNKNOWN');
});

test('recorded Luna output reaches catalog matching unchanged, including date, city and mood', async () => {
  const { readFileSync } = await import('node:fs');
  const { prepareLibrarianRequest, LUNA_LIBRARIAN_CONTRACT_VERSION } = await import('../dist/product-luna-librarian.js');
  const { searchLibrarianCatalog } = await import('../dist/product-librarian-matching.js');
  const fixture = JSON.parse(readFileSync(new URL('./request-understanding/luna-librarian-fixtures.json', import.meta.url), 'utf8'))[0];
  const q = prepareLibrarianRequest({contractVersion: LUNA_LIBRARIAN_CONTRACT_VERSION, output: fixture.output, sourceText: fixture.request, reference: fixture.reference});
  const candidates = ['gemütlich', 'lebhaft'].map((mood, index) => {
    const b = binding(index + 1, profile([offer('drinks', 'DRINKS')], [area('inside', [prop('atmosphere.character', mood)])], 'BAR'));
    b.decisionProjection.facts.find(f => f.key === 'location.locality').value = 'Baden';
    return b;
  });
  const result = searchLibrarianCatalog({request: q, catalog: candidates, authority: {city: 'Baden', now: '2026-10-14T08:00:00Z'}});
  assert.equal(result.ranked.length, 0);
  assert.equal(result.unresolved[0].status, 'PARTIAL');
  assert.ok(result.unresolved[0].unknownFactIds.length > 0);
  assert.equal(result.unresolved[0].status, 'PARTIAL');
  assert.equal(q.source.sourceText, fixture.request);
  assert.deepEqual(q.raw, fixture.output);
});

// Semantic alignment regressions: expectations precede the fresh live test.
const phase = (value='EVENING') => fact('phase','time.day_phase',{phase:value,timezone:'Europe/Zurich'},'REQUIRED',[]);
const sportBinding = p => { const b=binding(701,p); b.decisionProjection.facts.find(f=>f.key==='classification.place_types').value=['CLIMBING_GYM']; return b; };
const child = () => fact('child-age','people.age',{amount:4,operator:'EQ',unit:'YEARS'},'CONTEXT',['p2']);
test('coffee activity labels and shared concept IDs use the same actual coffee offer',()=>{
 for(const term of ['Kaffee trinken','coffee','Kaffee']) {
  const q=request([fact('activity','experience.activity',term),fact('drink','food.drink','coffee')]);
  const r=search(q,[binding(701,profile([offer('cafe','DRINKS',['inside'],[prop('food.drink','coffee')])]))]);
  assert.equal(r.ranked[0]?.status,'CONFIRMED',term);
  assert.deepEqual(r.ranked[0].offerIds,['cafe']);
 }
});
test('unknown coffee-like prose does not become a known activity',()=>{
 const r=search(request([fact('activity','experience.activity','Kaffee-Malworkshop')]),[binding(701,profile([offer('cafe','CAFE')]))]);
 assert.equal(r.ranked.length,0);
});
test('an undated vegan dinner keeps its daypart without claiming calendar opening',()=>{
 const p=profile([{...offer('dinner','DINNER',['inside'],[prop('food.diet','vegan')]),schedule:[]}]);
 const q=request([fact('meal','food.meal','dinner'),fact('diet','food.diet','vegan'),phase()]);
 const r=search(q,[binding(701,p)]);
 assert.equal(r.unresolved[0]?.status,'PARTIAL');
 assert.equal(r.unresolved[0].facts.find(f=>f.factId==='phase').state,'UNKNOWN');
 assert.equal(r.unresolved[0].facts.find(f=>f.factId==='phase').reason,'UNDATED_DAYPART_NO_OPENING_CLAIM');
 assert.equal(q.facts.find(f=>f.id==='phase').modality,'REQUIRED');
});
test('undated lunch retains its actual per-person price and budget',()=>{
 const p=profile([{...offer('lunch','LUNCH',['inside'],[],[price(26)]),schedule:[]}]);
 const r=search(request([fact('meal','food.meal','lunch'),phase('MIDDAY'),...budget(30)]),[binding(701,p)]);
 assert.equal(r.unresolved[0]?.status,'PARTIAL');
 assert.equal(r.unresolved[0].facts.find(f=>f.factId==='money').state,'MET');
 const expensive=search(request([fact('meal','food.meal','lunch'),phase('MIDDAY'),...budget(20)]),[binding(701,p)]);
 assert.equal(expensive.excluded[0]?.failedFactIds.includes('money'),true);
});
test('a documented morning-only offer cannot serve an undated evening wish',()=>{
 const p=profile([{...offer(),schedule:[{weekday:4,start:'08:00',end:'10:00'}]}]);
 const r=search(request([fact('meal','food.meal','dinner'),phase()]),[binding(701,p)]);
 assert.equal(r.excluded[0]?.status,'INELIGIBLE');
});
test('a real date with no offer schedule uses the venue opening fallback',()=>{
 const p=profile([{...offer(),schedule:[]}]);
 const r=search(request([fact('meal','food.meal','dinner'),phase(),fact('date','time.date',{date:'2026-10-15',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[])]),[binding(701,p)]);
 assert.equal(r.ranked[0]?.status,'CONFIRMED');
 assert.equal(r.ranked[0].facts.find(f=>f.factId==='date').state,'MET');
});
test('an undated clock or weekday is not silently converted to a generic daypart',()=>{
 for(const f of [fact('clock','time.clock',{time:'19:00',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[]),fact('weekday','time.weekday','Donnerstag','REQUIRED',[])]) {
  const r=search(request([fact('meal','food.meal','dinner'),phase(),f]),[binding(701,profile())]);
  assert.notEqual(r.ranked[0]?.status,'CONFIRMED');
 }
});
test('an experiential purpose is retained as context without inventing an offer duty',()=>{
 const q=request([fact('drink','experience.activity','drinks'),fact('purpose','experience.purpose','den Abend geniessen','CONTEXT',[])]);
 const r=search(q,[binding(701,profile([offer('bar','DRINKS')]))]);
 assert.equal(r.ranked[0]?.status,'CONFIRMED');
 assert.ok(r.ranked[0].selectedFactIds.includes('purpose'));
 assert.equal(q.raw.facts.find(f=>f.id==='purpose').value.text,'den Abend geniessen');
});
test('the engine never reinterprets an incorrectly emitted activity into optional context',()=>{
 const r=search(request([fact('activity','experience.activity','den Abend geniessen')]),[binding(701,profile([offer('bar','DRINKS')]))]);
 assert.equal(r.ranked.length,0);
});
test('purpose alone does not manufacture a concrete experience',()=>{
 assert.throws(()=>request([fact('purpose','experience.purpose','den Abend geniessen','CONTEXT',[])]),/empty_instructions/);
});
test('a companion relationship does not require a matching property on the offer',()=>{
 const p=profile([offer('play','MOVEMENT_PLAY',['inside'],[prop('participation.minimum_age',1)])],[area()],'SPORT');
 const r=search(request([fact('play','experience.activity','movement_play'),child(),fact('with','people.relationship','Tochter','CONTEXT',[])]),[sportBinding(p)]);
 assert.equal(r.ranked[0]?.status,'CONFIRMED');
});
test('a genuine partner requirement remains an offer requirement',()=>{
 const r=search(request([fact('play','experience.activity','movement_play'),fact('partner','participation.partner','ohne eigenen Spielpartner teilnehmen')]),[binding(701,profile([offer('play','MOVEMENT_PLAY')]))]);
 assert.notEqual(r.ranked[0]?.status,'CONFIRMED');
});
test('a partial group cannot hide the age of a child outside its member list',()=>{
 const entities=[{id:'p1',kind:'PERSON',label:'Mutter',members:[]},{id:'p2',kind:'PERSON',label:'Kind',members:[]},{id:'g1',kind:'GROUP',label:'Besuch',members:['p1']}];
 const q=request([fact('climb','experience.activity','climbing','REQUIRED',['g1']),child()],{entities});
 const p=profile([offer('climb','CLIMBING',['inside'],[prop('participation.minimum_age',14)])],[area()],'SPORT');
 assert.equal(search(q,[sportBinding(p)]).excluded[0]?.status,'INELIGIBLE');
});
test('a partial group is not an authoritative headcount for a total budget',()=>{
 const entities=[{id:'p1',kind:'PERSON',label:'Frau',members:[]},{id:'g1',kind:'GROUP',label:'Paar',members:['p1']}];
 const q=request([fact('meal','food.meal','dinner','REQUIRED',['g1']),fact('money','budget.maximum',{amount:50,operator:'LTE',currency:'CHF'},'REQUIRED',['g1']),fact('scope','budget.scope',{scope:'GROUP_TOTAL'},'CONTEXT',['g1'])],{entities});
 const r=search(q,[binding(701,profile())]);
 assert.ok(r.unresolved[0]?.facts.some(f=>f.reason==='GROUP_PRICE_HEADCOUNT_UNKNOWN'));
});
test('location.setting indoor binds to the activity, not an unrelated indoor cafe',()=>{
 const p=profile([offer('climb','CLIMBING',['terrace']),offer('cafe','CAFE',['inside'])],[area('terrace'),area()],'SPORT');
 const r=search(request([fact('climb','experience.activity','climbing','REQUIRED',[]),fact('indoor','location.setting','indoor','REQUIRED',[])]),[sportBinding(p)]);
 assert.notEqual(r.ranked[0]?.status,'CONFIRMED');
});

test('excluding a date does not disappear into undated daypart context',()=>{
 const q=request([fact('meal','food.meal','dinner'),phase(),fact('excluded','time.date',{date:'2026-10-15',operator:'EQ',timezone:'Europe/Zurich'},'EXCLUDED',[])]);
 const r=search(q,[binding(701,profile())]);
 assert.notEqual(r.ranked[0]?.status,'CONFIRMED');
});
test('venue-wide geographic setting is not mistaken for an activity room requirement',()=>{
 const p=profile();p.properties=[prop('location.setting','im Grünen')];
 const r=search(request([fact('meal','food.meal','dinner'),fact('green','location.setting','im Grünen','REQUIRED',[])]),[binding(701,p)]);
 assert.equal(r.ranked[0]?.status,'CONFIRMED');
});
test('undated night includes the post-midnight part of an overnight offer',()=>{
 const p=profile([{...offer('dance','EVENT',['inside'],[prop('experience.activity','dancing')]),schedule:[{weekday:4,start:'21:00',end:'02:00'}]}]);
 const r=search(request([fact('dance','experience.activity','dancing'),phase('NIGHT')]),[binding(701,p)]);
 assert.equal(r.unresolved[0]?.status,'PARTIAL');
 assert.equal(r.unresolved[0].facts.find(f=>f.factId==='phase').state,'UNKNOWN');
});

test('an undated generic daypart does not invent a visit during the current opening state',()=>{
 const closed=worldFact('state.current',{kind:'CLOSED',scope:'VENUE'},{validityVerified:true,validFrom:'2026-10-14T07:00:00Z',validUntil:'2026-10-15T12:00:00Z'});
 const r=search(request([fact('meal','food.meal','dinner'),phase()]),[binding(701,profile(),[closed])]);
 assert.equal(r.unresolved[0]?.status,'PARTIAL');
 assert.equal(r.unresolved[0].facts.find(f=>f.factId==='phase').reason,'UNDATED_DAYPART_NO_OPENING_CLAIM');
});
test('classification without discovery authority cannot prove a venue match',async()=>{
 const {assessLibrarianPlaceType}=await import('../dist/product-librarian-world-language.js');
 const f=request([fact('venue','offer.kind','Weinbar')]).facts[0];
 const world={facts:[{key:'classification.place_types',value:['WINE_BAR'],freshness:'CURRENT',trust:'VERIFIED',resolution:'KNOWN_VALUE',authorizedUseCases:[],entryHash:'a'.repeat(64)}]};
 assert.equal(assessLibrarianPlaceType(f,world).state,'UNKNOWN');
 assert.equal(assessLibrarianPlaceType(f,world).reason,'SPOT_TYPE_USE_NOT_AUTHORIZED');
});


// An organised birthday package is real evidence, but not a general outing.
const birthdayProfile=()=>JSON.parse(readFileSync(new URL('./fixtures/family-birthday-offer.json',import.meta.url),'utf8')).profile;
const birthdayBinding=(p=birthdayProfile())=>{const b=binding(1,p);b.decisionProjection.facts.find(f=>f.key==='classification.place_types').value=['BAKERY'];return b;};
const familyRequest=(extra=[])=>request([fact('family','condition.children','children_activity'),fact('meal','food.meal','meal','REQUIRED',['a2']),...extra],{bindings:[{kind:'SAME_PLACE',factIds:['family','meal']}]});
test('recorded family-food meaning does not promote a birthday-only course to a regular outing',async()=>{
 const recorded=JSON.parse(readFileSync(new URL('./fixtures/family-food-live-or.json',import.meta.url),'utf8'));
 const q=request(recorded.raw.facts,recorded.raw);
 const catalog=[birthdayBinding(),binding(2,familyVenue())];
 const r=search(q,catalog);
 assert.deepEqual(r.ranked.map(c=>c.spotId),[catalog[1].decisionProjection.spotId]);
 const held=r.unresolved.find(c=>c.spotId===catalog[0].decisionProjection.spotId);
 assert.equal(held.status,'PARTIAL');
 assert.ok(held.facts.some(f=>f.reason==='OFFER_OCCASION_CONTEXT_NOT_PROVEN'&&f.offerIds.includes('gk-birthday')));
 assert.deepEqual(q.raw,recorded.raw,'do not rewrite the model request');
 const http=await exercise({text:recorded.query,meaning:q,catalog});
 assert.equal(http.status,200);
 assert.equal(http.body.primaryCandidateId,catalog[1].decisionProjection.spotId);
 const item=http.body.candidates.find(c=>c.spotId===catalog[0].decisionProjection.spotId);
 assert.equal(item.rank,null);
 assert.ok(item.reasons.some(r=>r.statement.includes('besonderen Anlass')));
 assert.ok(item.reasons.some(r=>r.statement.includes('Cupcakes dekorieren zum Kindergeburtstag')));
});
test('explicit birthday context permits the birthday package, but a different or unrelated occasion does not',()=>{
 const b=birthdayBinding();
 assert.equal(search(familyRequest([fact('occasion','experience.occasion','Kindergeburtstag','CONTEXT')]),[b]).ranked.length,1);
 for(const [value,subjects] of [['Hochzeit',['a1']],['Kindergeburtstag',['a2']]]){
  assert.equal(search(familyRequest([fact('occasion','experience.occasion',value,'CONTEXT',subjects)]),[b]).ranked.length,0);
 }
 const negative=search(familyRequest([fact('occasion','experience.occasion','Kindergeburtstag','EXCLUDED')]),[b]);
 assert.ok(negative.excluded[0].facts.some(f=>f.reason==='OFFER_OCCASION_EXCLUDED'));
});
test('a venue with both regular play and birthday packages can use the regular offer',()=>{
 const p=birthdayProfile();p.offers.push(offer('play','MOVEMENT_PLAY',['gk-cafe']));
 const r=search(familyRequest(),[birthdayBinding(p)]);
 assert.equal(r.ranked.length,1);
 assert.ok(r.ranked[0].offerIds.includes('play'));
 assert.ok(!r.ranked[0].offerIds.includes('gk-birthday'));
});
test('booking a normal course is not an occasion restriction and optional birthdays do not restrict regular play',()=>{
 for(const name of ['Kinderkurs mit Anmeldung','Klettern auch für Kindergeburtstage','Kinderkurs ohne Geburtstagsfeier']){
  const o={...offer('course','CHILDREN_COURSE'),name,properties:[prop('participation.booking','Erforderlich')]};
  assert.equal(search(request([fact('family','condition.children','children_activity')]),[binding(1,profile([o]))]).ranked.length,1,name);
 }
});
test('special-occasion restrictions apply to wedding and corporate packages without blocking other offers',()=>{
 for(const name of ['Kreativkurs für die Hochzeitsfeier','Kinderprogramm beim Firmenanlass']){
  const p=profile([{...offer('special','CHILDREN_COURSE'),name}]);
  assert.equal(search(request([fact('family','condition.children','children_activity')]),[binding(1,p)]).ranked.length,0,name);
 }
});

test('an exhibition about birthdays is not a birthday booking package',()=>{
 const p=profile([{...offer('exhibition','PERMANENT_EXHIBITION'),name:'Geburtstagsfeier im Wandel der Zeit'}],[area()],'MUSEUM');
 assert.equal(search(request([fact('visit','experience.activity','museum')]),[binding(1,p)]).ranked.length,1);
});

test('a service offered for several occasions accepts the matching one, not an unrelated outing',()=>{
 const o={...offer('special','CHILDREN_COURSE'),name:'Kreativkurs für Kindergeburtstage oder Hochzeitsfeiern'};
 const b=binding(1,profile([o]));
 const family=fact('family','condition.children','children_activity');
 for(const label of ['Kindergeburtstag','Hochzeit'])assert.equal(search(request([family,fact('occasion','experience.occasion',label,'CONTEXT')]),[b]).ranked.length,1,label);
 assert.equal(search(request([family]),[b]).ranked.length,0);
});

test('unrelated optional or negative wording does not erase the actual birthday restriction',()=>{
 for(const name of ['Kindergeburtstag ohne Voranmeldung','Kindergeburtstag auch für Teenies']){
  const p=profile([{...offer('special','CHILDREN_COURSE'),name}]);
  assert.equal(search(request([fact('family','condition.children','children_activity')]),[binding(1,p)]).ranked.length,0,name);
 }
});


const childEntryRule=(mode='UNACCOMPANIED_MINIMUM',minimumAge=13)=>worldFact('rule.age_access_conditions',{notes:null,rules:[{area:null,days:[],mode,event:null,minimumAge,accompaniment:mode==='UNACCOMPANIED_MINIMUM'?'ADULT':'NONE',appliesFromTime:null}]});
const companionRequest=(extras=[])=>request([fact('family','condition.children','children_activity'),...extras]);
const accompany=(value='adult_accompanied')=>fact('companion','people.relationship',value,'CONTEXT',[]);
test('family accompaniment satisfies an unaccompanied minimum without invented ages or headcount',async()=>{
 const catalog=[binding(1,familyVenue('snacks'),[childEntryRule()])];
 for(const label of ['adult_accompanied','Familie','Familienausflug']){
  const q=companionRequest([accompany(label)]);
  const r=search(q,catalog);
  assert.equal(r.ranked.length,1,label);
  assert.ok(r.ranked[0].facts.some(f=>f.reason==='ADULT_ACCOMPANIMENT_CONTEXT_CONFIRMED'));
  assert.ok(!q.facts.some(f=>['people.age','people.count'].includes(f.key)));
 }
 const q=companionRequest([accompany()]);
 const http=await exercise({text:'Familienaktivität',meaning:q,catalog});
 assert.equal(http.status,200);
 const c=http.body.candidates.find(c=>c.rank===1);
 assert.ok(c.reasons.some(r=>r.domain==='CONTEXT'&&r.statement.includes('Begleitung')));
 assert.equal(c.rankVector.worldEvidence.confirmedReasonCount,1,'accompaniment does not add a venue-ranking vote');
});
test('a four-year-old accompanied by a parent fits the under-thirteen accompaniment rule',()=>{
 const q=companionRequest([child(),accompany()]);
 assert.equal(search(q,[binding(1,familyVenue(),[childEntryRule()])]).ranked.length,1);
});
test('children alone override the family default and cannot satisfy required adult accompaniment',()=>{
 const q=companionRequest([child(),accompany(),fact('alone','people.relationship','unaccompanied','CONTEXT',['p2'])]);
 const r=search(q,[binding(1,familyVenue(),[childEntryRule()])]);
 assert.equal(r.ranked.length,0);
 assert.ok(r.excluded[0].facts.some(f=>f.reason==='REQUIRED_ADULT_ACCOMPANIMENT_EXPLICITLY_ABSENT'));
});
test('an explicitly minor requester does not become an adult through the family default',()=>{
 const q=companionRequest([child(),accompany(),fact('self','people.role','self','CONTEXT',['p1']),fact('self-age','people.age',{amount:12,operator:'EQ',unit:'YEARS'},'CONTEXT',['p1'])]);
 assert.equal(search(q,[binding(1,familyVenue(),[childEntryRule()])]).ranked.length,0);
});
test('adult accompaniment does not override an actual minimum admission age',()=>{
 const q=companionRequest([child(),accompany()]);
 const r=search(q,[binding(1,familyVenue(),[childEntryRule('GENERAL_MINIMUM',6)])]);
 assert.equal(r.ranked.length,0);
 assert.ok(r.excluded[0].facts.some(f=>f.reason==='PARTICIPANT_BELOW_VERIFIED_MINIMUM_AGE'));
});
test('a children activity alone is not evidence that an adult accompanies the visit',()=>{
 const r=search(companionRequest(),[binding(1,familyVenue(),[childEntryRule()])]);
 assert.equal(r.ranked.length,0);
 assert.ok(r.unresolved[0].facts.some(f=>f.reason==='PARTICIPANT_AGE_COVERAGE_INCOMPLETE'));
});

test('drinks tonight remains the main activity while cocktails improve the order', async () => {
 const base = [date(), evening(), fact('cocktails', 'food.drink', 'cocktails', 'PREFERRED')];
 const meaning = { ...request(base).raw, entities: [{ id: 'a1', kind: 'ACTIVITY', label: 'Besuch', members: [] }],
   logic: { kind: 'ALL', children: base.map(({id}) => ({kind:'FACT', factId:id})) } };
 const query = 'Einfach was trinken heute Abend, am liebsten cocktails';
 const { plan } = validateNuknukCompactSearch({meaning}, {query, reference});
 assert.ok(plan.facts.some(f => f.key === 'food.drink' && f.value.text === 'drinks' && f.modality === 'REQUIRED'));
 assert.equal(plan.facts.find(f => f.id === 'cocktails').modality, 'PREFERRED');
 const regular = binding(1, profile([offer('bar', 'DRINKS')], [area()], 'BAR'));
 const cocktail = binding(2, profile([offer('bar', 'DRINKS', ['inside'], [prop('food.drink', 'cocktails')])], [area()], 'BAR'));
 const dinner = binding(3, profile());
 const result = await exercise({text:query, catalog:[regular,cocktail,dinner], understandOverride:async () => plan});
 assert.equal(result.status, 200, JSON.stringify(result.diagnostics));
 assert.ok(result.body.candidates[0].reasons.some(reason => reason.confirmed && reason.statement === "Bestätigt: Cocktails."));
 const regularResult = result.body.candidates.find(row => row.spotId === regular.decisionProjection.spotId);
 assert.ok(regularResult.reasons.some(reason => !reason.confirmed && reason.statement === "Noch nicht bestätigt: Cocktails."));
 assert.deepEqual(result.body.candidates.filter(row => row.rank !== null).map(row => row.spotId),
   [cocktail,regular].map(row => row.decisionProjection.spotId));
});

test('the Decision response keeps a proven dinner as provisional when booking is unknown', async () => {
 const q = request([fact('dinner', 'food.meal', 'dinner'), date(), evening(),
   fact('booking', 'participation.booking', 'ohne Voranmeldung')]);
 const open = binding(1, profile());
 const closed = binding(2, profile([{...offer(), schedule:[{weekday:4,start:'11:00',end:'14:00'}]}]));
 const text = 'Morgen Abend essen, nur ohne Voranmeldung';
 const { prepareLibrarianRequest, LUNA_LIBRARIAN_CONTRACT_VERSION } = await import('../dist/product-luna-librarian.js');
 const meaning = prepareLibrarianRequest({contractVersion:LUNA_LIBRARIAN_CONTRACT_VERSION, sourceText:text, reference, output:q.raw});
 const result = await exercise({text, catalog:[open,closed], understandOverride:async () => ({
   meaning, clarification:'Kommt für dich auch ein Besuch mit Voranmeldung infrage?',
 })});
 assert.equal(result.status, 200, JSON.stringify(result.diagnostics));
 assert.equal(result.body.primaryCandidateId, null);
 const candidates = result.body.candidates.filter(row => row.reasons.some(reason => reason.code === 'librarian-provisional-visit'));
 assert.deepEqual(candidates.map(row => row.spotId), [open.decisionProjection.spotId]);
 assert.equal(candidates[0].tier, 'UNCONFIRMED_FALLBACK');
 assert.equal(candidates[0].rank, null);
 assert.match(result.body.clarification, /Voranmeldung/);
});

test('a birthday follow-up preserves small venue as an open preference on the dinner card', async () => {
 const facts = [fact('dinner', 'food.meal', 'dinner'), date(), evening(),
   fact('cozy', 'atmosphere.character', 'gemütlich', 'PREFERRED')];
 const meaning = { ...request(facts).raw, entities: [{id:'a1',kind:'ACTIVITY',label:'Besuch',members:[]}] };
 const query = 'Geburtstag meiner Frau, etwas Besonderes zum Essen heute Abend Rückfrage: Was ist euch wichtig? Antwort: gemütlich und klein';
 const { plan } = validateNuknukCompactSearch({meaning}, {query,reference});
 assert.ok(plan.facts.some(f => f.key === 'experience.character' && f.value.text === 'klein' && f.modality === 'PREFERRED'));
 const venue = binding(1, profile([offer()], [area('inside', [prop('atmosphere.character', 'gemütlich')])]));
 const result = await exercise({text:query,catalog:[venue],understandOverride:async () => plan});
 assert.equal(result.status, 200, JSON.stringify(result.diagnostics));
 assert.equal(result.body.primaryCandidateId, venue.decisionProjection.spotId);
 assert.ok(result.body.candidates[0].reasons.some(reason => !reason.confirmed
   && /die Grösse des Lokals\./.test(reason.statement)), JSON.stringify(result.body.candidates[0].reasons));
});

// Replays the saved meal + date + start-time shape on the fixture calendar, without invoking NukNuk.
// The venue names are synthetic: accepted offer evidence drives eligibility.
const mealAtSix = (extra=[]) => request([
 fact('meal','food.meal','meal','REQUIRED',[]),
 date(), fact('from','time.clock_start',{time:'18:00',operator:'GTE',timezone:'Europe/Zurich'},'REQUIRED',[]), ...extra,
]);
const diningCatalog = (o, close='23:00') => {
 const row=binding(71,profile([{...o,schedule:[]}]));
 row.decisionProjection.facts=row.decisionProjection.facts.map(f=>f.key==='hours.regular'
  ? worldFact('hours.regular',[{day:'THURSDAY',intervals:[{start:'11:00',end:close}]}]) : f);
 return [row];
};

test('generic gastronomy and cake dishes do not prove a meal, but a recorded full meal does',()=>{
 for(const name of ['Kuchen und Süsses','Eistorten auf Bestellung','Hausgemachte Glacé']) {
  const p=offer('food','GASTRONOMY',['inside'],[prop('food.dish',name)]);
  assert.equal(search(mealAtSix(),diningCatalog({...p,name})).ranked.length,0,name);
 }
 const p=offer('food','GASTRONOMY',['inside'],[prop('food.meal_extent','Essen')]);
 assert.equal(search(mealAtSix(),diningCatalog(p)).ranked[0]?.status,'CONFIRMED');
});
test('a snack-only lunch does not become dinner through its category',()=>{
 const p=offer('food','LUNCH',['inside'],[prop('food.meal_extent','Snacks')]);
 assert.equal(search(request([fact('meal','food.meal','meal')]),[binding(71,profile([p]))]).ranked.length,0);
 assert.equal(search(request([fact('snack','food.meal','snacks')]),[binding(71,profile([p]))]).ranked[0]?.status,'CONFIRMED');
});
test('a dedicated collection or catering offer does not establish a normal meal visit',()=>{
 for(const name of ['Sushi und Sashimi zum Mitnehmen','Indische Gerichte zum Abholen und Liefern','Pizza Take-away','Menü auf Bestellung','Firmen-Catering']) {
  const p={...offer('food','FULL_MEAL'),name};
  assert.equal(search(mealAtSix(),diningCatalog(p)).ranked.length,0,name);
 }
});
test('a real bistro meal remains eligible regardless of cafe venue classification',()=>{
 const p=profile([{...offer('bistro','CAFE',['inside'],[prop('food.meal_extent','Essen')]),schedule:[]}],[area()],'COFFEE_DAYTIME');
 const row=binding(71,p);
 row.decisionProjection.facts=row.decisionProjection.facts.map(f=>f.key==='classification.place_types'?worldFact(f.key,['CAFE','BISTRO']):f);
 assert.equal(search(mealAtSix(),[row]).ranked[0]?.status,'CONFIRMED');
});
test('a planned evening meal needs 90 minutes rather than a short closing overlap',()=>{
 for(const kind of ['DINNER','GASTRONOMY','CAFE']) {
  const p=offer('food',kind,['inside'],[prop('food.meal_extent','Essen')]);
  const short=search(mealAtSix(),diningCatalog(p,'18:30'));
  assert.equal(short.ranked.length,0,kind);
  assert.equal(short.unresolved[0]?.facts.find(f=>f.factId==='from')?.reason,'MEAL_VISIT_RESERVE_NOT_PROVEN');
  assert.equal(search(mealAtSix(),diningCatalog(p,'19:00')).ranked.length,0,kind);
  assert.equal(search(mealAtSix(),diningCatalog(p,'19:30')).ranked[0]?.status,'CONFIRMED',kind);
 }
});
test('an explicitly bounded short visit overrides the reserve; arrival alone does not',()=>{
 const catalog=diningCatalog(offer('food','DINNER'),'18:30');
 const bounded=mealAtSix([fact('to','time.clock_end',{time:'18:20',operator:'LTE',timezone:'Europe/Zurich'},'REQUIRED',[])]);
 assert.equal(search(bounded,catalog).ranked[0]?.status,'CONFIRMED');
 const exact=request([date(),fact('meal','food.meal','meal'),fact('at','time.clock',{time:'18:00',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[])]);
 assert.equal(search(exact,catalog).ranked.length,0);
});
test('coffee and snacks can still use a short opening overlap',()=>{
 for(const [key,value,kind,props] of [['food.drink','coffee','CAFE',[prop('food.drink','Kaffee')]],['food.meal','snacks','GASTRONOMY',[prop('food.meal_extent','Snacks')]]]) {
  const q=request([date(),fact('activity',key,value),fact('from','time.clock_start',{time:'18:00',operator:'GTE',timezone:'Europe/Zurich'},'REQUIRED',[])]);
  assert.equal(search(q,diningCatalog(offer('food',kind,['inside'],props),'18:30')).ranked[0]?.status,'CONFIRMED');
 }
});
test('a named Friday/Saturday meal cannot inherit Thursday opening as its own service',()=>{
 const p={...offer('pasta','DINNER'),name:'Pasta-Abend am Freitag und Samstag'};
 assert.equal(search(mealAtSix(),diningCatalog(p)).ranked.length,0);
 const friday=request([fact('meal','food.meal','meal'),fact('date','time.date',{date:'2026-10-16',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[])]);
 const catalog=diningCatalog(p);
 catalog[0].decisionProjection.facts=catalog[0].decisionProjection.facts.map(f=>f.key==='hours.regular'?worldFact(f.key,[{day:'FRIDAY',intervals:[{start:'11:00',end:'23:00'}]}]):f);
 assert.equal(search(friday,catalog).ranked.length,0,'the name alone must not fabricate Friday service hours');
 const scheduled={...p,schedule:[{weekday:4,start:'18:00',end:'22:00'}]};
 assert.equal(search(mealAtSix(),[binding(71,profile([scheduled]))]).ranked[0]?.status,'CONFIRMED','an explicit calendar is authoritative');
});
test('a closed venue remains ineligible even when a full meal is recorded',()=>{
 assert.equal(search(mealAtSix(),diningCatalog(offer('dinner','DINNER'),'17:30')).ranked.length,0);
});
test('the installed HTTP chain only confirms an actual meal with enough usable opening time',async()=>{
 const cake=diningCatalog({...offer('cake','GASTRONOMY',['inside'],[prop('food.dish','Kuchen')]),name:'Kuchen und Süsses'})[0];
 const short=diningCatalog(offer('bistro','DINNER'),'18:30')[0];
 const dinner=diningCatalog(offer('dinner','DINNER'),'22:00')[0];
 [cake,short,dinner].forEach((row,i)=>{row.decisionProjection.spotId=`10000000-0000-4000-8000-${String(901+i).padStart(12,'0')}`;});
 const result=await exercise({text:'Lecker essen gehen in Basel heute Abend',meaning:mealAtSix(),catalog:[cake,short,dinner]});
 assert.equal(result.status,200);
 assert.deepEqual(result.body.candidates.filter(c=>c.rank!==null).map(c=>c.spotId),[dinner.decisionProjection.spotId]);
 assert.equal(result.body.candidates.find(c=>c.rank===1).actualAvailability,'open');
});
test('a specific cake request still finds the cake offer',()=>{
 const p=offer('cake','GASTRONOMY',['inside'],[prop('food.dish','Kuchen')]);
 assert.equal(search(request([fact('cake','food.dish','Kuchen')]),[binding(71,profile([p]))]).ranked[0]?.status,'CONFIRMED');
});

test('an optional collection service does not exclude an actual on-site meal',()=>{
 for(const name of ['Pizza auch zum Mitnehmen','Pizza auch zum Abholen','Sushi vor Ort und zum Mitnehmen','Abendessen ohne Catering']) {
  assert.equal(search(mealAtSix(),diningCatalog({...offer('food','DINNER'),name})).ranked[0]?.status,'CONFIRMED',name);
 }
});
test('kitchen service must accept arrival but need not continue until the guest leaves',()=>{
 const catalog=diningCatalog(offer('dinner','DINNER'),'23:00');
 catalog[0].decisionProjection.facts.push(worldFact('hours.kitchen',[{day:'THURSDAY',intervals:[{start:'11:00',end:'18:30'}]}]));
 assert.equal(search(mealAtSix(),catalog).ranked[0]?.status,'CONFIRMED');
 const closedAtArrival=diningCatalog(offer('dinner','DINNER'),'23:00');
 closedAtArrival[0].decisionProjection.facts.push(worldFact('hours.kitchen',[{day:'THURSDAY',intervals:[{start:'11:00',end:'18:00'}]}]));
 assert.equal(search(mealAtSix(),closedAtArrival).ranked.length,0);
});

test('the recorded Basel evening meaning rejects the reported bakery and short-hours bistro profiles',()=>{
 const now='2026-12-01T14:59:10.301Z';
 const q=prepareLibrarianRequest({contractVersion:LUNA_LIBRARIAN_CONTRACT_VERSION,
  sourceText:'Lecker essen gehen in basel heute abend',reference:{now,timezone:'Europe/Zurich'},
  output:{entities:[],facts:[fact('place','location.destination','Basel','REQUIRED',[]),
   fact('goal','food.meal','meal','REQUIRED',[]),
   fact('when','time.date',{date:'2026-12-01',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[]),
   fact('goal_time','time.clock_start',{time:'18:00',operator:'GTE',timezone:'Europe/Zurich'},'REQUIRED',[])],
   logic:null,bindings:[],extensions:[],uncertainties:[],weatherConditions:[]}});
 const bakery=profile([
  offer('bread','GASTRONOMY',['inside'],[prop('food.meal_extent','Snacks')]),
  offer('lunch','LUNCH',['inside'],[prop('food.meal_extent','Snacks')]),
  {...offer('cake','GASTRONOMY',['inside'],[prop('food.dish','Schoggikuchen Don Chocolato, Zitronentörtli und Basler Gold')]),name:'Kuchen und Süsses'},
 ],[area()],'COFFEE_DAYTIME');
 const bistro=profile([
  offer('cafe','CAFE',['inside'],[prop('food.meal_extent','Essen')]),
  {...offer('pasta','DINNER',['inside'],[prop('food.meal_extent','Essen')]),name:'Pasta-Abend am Freitag und Samstag'},
  {...offer('cake','GASTRONOMY',['inside'],[prop('food.dish','Vacherin, Schwarzwälder, Tiramisù und weitere Eistorten')]),name:'Eistorten auf Bestellung'},
 ],[area()],'COFFEE_DAYTIME');
 const catalog=[bakery,bistro,profile([offer('dinner','DINNER')])].map((p,i)=>{
  const row=binding(80+i,{...p,offers:p.offers.map(o=>({...o,schedule:[]}))});
  row.decisionProjection.facts=row.decisionProjection.facts.map(f=>f.key==='hours.regular'
   ?worldFact(f.key,[{day:'TUESDAY',intervals:[{start:'11:00',end:i===2?'23:00':'18:30'}]}])
   :f.key==='classification.place_types'?worldFact(f.key,i===0?['BAKERY','CAFE']:i===1?['BISTRO','CAFE']:['RESTAURANT']):f);
  return row;
 });
 const result=search(q,catalog,{authority:{city:'Basel',now}});
 assert.deepEqual(result.ranked.map(c=>c.spotId),[catalog[2].decisionProjection.spotId]);
 assert.deepEqual(result.ranked[0].offerIds,['dinner']);
});

test('an explicitly snack-only extent wins over a generic eating activity',()=>{
 const p=offer('food','GASTRONOMY',['inside'],[prop('food.meal_extent','Snacks'),prop('experience.activity','essen gehen')]);
 assert.equal(search(request([fact('meal','food.meal','meal')]),[binding(91,profile([p]))]).ranked.length,0);
});

test('explicit dinner requests use the same meal and useful-time rules as generic eating',()=>{
 const q=request([date(),fact('dinner','food.meal','dinner'),fact('from','time.clock_start',{time:'18:00',operator:'GTE',timezone:'Europe/Zurich'},'REQUIRED',[])]);
 assert.equal(search(q,diningCatalog(offer('food','DINNER'),'18:30')).ranked.length,0);
 assert.equal(search(q,diningCatalog(offer('food','DINNER'),'19:30')).ranked[0]?.status,'CONFIRMED');
 assert.equal(search(q,diningCatalog(offer('food','DINNER',['inside'],[prop('food.meal_extent','Snacks')]))).ranked.length,0);
});
