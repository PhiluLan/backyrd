import test from 'node:test';
import './librarian-spot-knowledge-gaps.test.mjs';
import assert from 'node:assert/strict';
import {declaredExperienceConcepts,librarianConcept,EXPERIENCE_LANGUAGE_CONCEPTS,EXPERIENCE_QUESTIONS} from '@backyrd/world-knowledge-core';
import {LUNA_LIBRARIAN_FACT_KEYS} from '../dist/product-luna-librarian-assets.js';
import {librarianPropertySourceKeys} from '../dist/product-librarian-language.js';
import {fact,request,profile,offer,area,prop,binding as originalBinding,search,meal,date,evening,price,worldFact} from './librarian-matching-fixtures.mjs';
import {exercise} from './librarian-active-route-fixtures.mjs';
const binding=(id,p)=>{const b=originalBinding(id,p);return {...b,decisionProjection:{...b.decisionProjection,facts:b.decisionProjection.facts.map(f=>f.key==='classification.place_types'?worldFact(f.key,[({SPORT:'SPORTS_CENTRE',ACTIVITIES_PLAY:'ESCAPE_ROOM',WELLNESS_RELAXATION:'SAUNA',OUTDOOR_NATURE:'PARK'})[p.category]??p.category]):f)}};};
const candidate=r=>[...r.ranked,...r.unresolved,...r.excluded][0];
const state=(r,id)=>candidate(r).facts.find(f=>f.factId===id)?.state;

test('occasion context does not require an organised service, but an emitted duty stays binding',()=>{
 const b=binding(980,profile());
 const context=request([meal(),fact('occasion','experience.occasion','erstes Date','CONTEXT')]);
 assert.equal(search(context,[b]).ranked.length,1);
 const duty=request([meal(),fact('occasion','experience.occasion','erstes Date','REQUIRED')]);
 assert.equal(search(duty,[b]).ranked.length,0);
 assert.equal(state(search(duty,[b]),'occasion'),'UNKNOWN');
});

test('conversation uses explicit scoped atmosphere evidence, never quiet or another room alone',()=>{
 const q=request([meal(),fact('talk','atmosphere.conversation','conversation')]);
 const good=binding(981,profile([offer()],[area('inside',[prop('atmosphere.character','Unterhaltung gut möglich')])]));
 assert.equal(state(search(q,[good]),'talk'),'MET');
 assert.equal(search(q,[good]).ranked.length,1);
 const quiet=binding(982,profile([offer()],[area('inside',[prop('atmosphere.character','ruhig')])]));
 assert.equal(state(search(q,[quiet]),'talk'),'UNKNOWN');
 const split=binding(983,profile([offer('lunch','LUNCH',['inside'])],[area('inside'),area('other',[prop('atmosphere.character','Unterhaltung gut möglich')])]));
 assert.equal(search(q,[split]).ranked.length,0);
});

test('the real conversation field survives aliases and reaches HTTP ranking',async()=>{
 const q=request([fact('bar','offer.kind','BAR'),fact('cozy','atmosphere.character','cozy'),fact('talk','atmosphere.conversation','conversation'),fact('occasion','experience.occasion','erstes Date','CONTEXT')]);
 const p=profile([offer('drink','DRINKS')],[area('inside',[prop('atmosphere.character','gemütlich'),prop('atmosphere.conversation','Unterhaltung gut möglich')])],'BAR');
 const b=binding(990,p),r=search(q,[b]);
 assert.equal(r.ranked.length,1);
 const talk=candidate(r).facts.find(f=>f.factId==='talk');
 assert.equal(talk.state,'MET');assert.ok(talk.propertyRead.observedKeys.includes('atmosphere.conversation'));
 const http=await exercise({text:'Gemütliche Bar fürs erste Date, gut unterhalten können',meaning:q,catalog:[b]});
 assert.equal(http.status,200);assert.equal(http.body.primaryCandidateId,b.decisionProjection.spotId);
 assert.deepEqual(http.body.candidates[0].unknownHardConstraints,[]);
});

test('all request families retain their own source field when aliases or accepted links exist',()=>{
 for(const key of Object.values(LUNA_LIBRARIAN_FACT_KEYS).flat()){
  assert.ok(librarianPropertySourceKeys(key).includes(key),key);
  assert.ok(librarianPropertySourceKeys(key,['custom.detail']).includes(key),key);
 }
});

// Authoring -> request -> matching: exercise actual catalogue fields, not a
// second hand-written list of expected property names.
for(const question of EXPERIENCE_QUESTIONS.filter(q=>q.control==='TEXT'&&LUNA_LIBRARIAN_FACT_KEYS.TEXT.includes(q.key)))test(`authoring field roundtrip: ${question.key}`,()=>{
 const value=['stay.check_in','stay.check_out'].includes(question.key)?'14:00':'Belegter Prüfwert';
 const property=prop(question.key,value),scope=question.scopes.includes('SPOT')?'SPOT':question.scopes.includes('OFFER')?'OFFER':'AREA';
 const p=profile([offer('dinner','DINNER',['inside'],scope==='OFFER'?[property]:[])],[area('inside',scope==='AREA'?[property]:[])]);
 if(scope==='SPOT')p.properties=[property];
 // Round-trip the authored condition on an actual visit. A supporting
 // condition such as access/setting is not itself an experience direction.
 const visit=()=>fact('visit','food.meal','meal');
 const r=search(request([visit(),fact('value',question.key,value)]),[binding(991,p)]);
 assert.equal(state(r,'value'),'MET',JSON.stringify(candidate(r).facts));
 assert.equal(r.ranked.length,1);
 for(const [valueState,stored] of [['KNOWN',value==='14:00'?'15:00':'Anderer Prüfwert'],['UNKNOWN',null],['NOT_APPLICABLE',null]]){
  const changed=structuredClone(p),properties=scope==='SPOT'?changed.properties:scope==='OFFER'?changed.offers[0].properties:changed.areas[0].properties;
  properties[0]={...property,state:valueState,value:stored};
  const unsupported=search(request([visit(),fact('value',question.key,value)]),[binding(991,changed)]);
  assert.equal(state(unsupported,'value'),'UNKNOWN',`${question.key}: ${valueState}`);
  assert.equal(unsupported.ranked.length,0);
 }
});

test('conversation evidence distinguishes absence, unreadable meaning, unknown values and visit conditions',()=>{
 const q=request([fact('talk','atmosphere.conversation','conversation')]);
 const evaluate=properties=>candidate(search(q,[binding(992,profile([offer()],[area('inside',properties)]))])).facts[0];
 assert.equal(evaluate([]).reason,'PROPERTY_FAMILY_NOT_RECORDED');
 assert.equal(evaluate([prop('atmosphere.conversation',null,{state:'UNKNOWN'})]).reason,'PROPERTY_VALUE_NOT_KNOWN');
 assert.equal(evaluate([prop('atmosphere.conversation','Besonders')]).reason,'PROPERTY_VALUE_NOT_PROVEN');
 const dated=request([fact('talk','atmosphere.conversation','conversation'),date()]);
 const excluded=prop('atmosphere.conversation','Unterhaltung gut möglich',{conditions:{weekdays:[1],dayparts:[],event:null,validFrom:null,validUntil:null}});
 const r=search(dated,[binding(993,profile([offer()],[area('inside',[excluded])]))]);
 assert.equal(candidate(r).facts.find(f=>f.factId==='talk').reason,'PROPERTY_OUTSIDE_REQUESTED_CONDITIONS');
});

test('entry-mode and booking share exact meaning without admitting a required reservation',()=>{
 const q=request([meal(),fact('entry','participation.entry_mode','spontaneous')]);
 const good=binding(984,profile([offer('meal','LUNCH',[],[prop('participation.booking','Keine Reservation nötig')])]));
 assert.equal(state(search(q,[good]),'entry'),'MET');
 assert.equal(search(q,[good]).ranked.length,1);
 const booked=binding(985,profile([offer('meal','LUNCH',[],[prop('participation.booking','Reservation erforderlich')])]));
 assert.equal(search(q,[booked]).ranked.length,0);
});

test('all canonical language IDs roundtrip',()=>{for(const c of EXPERIENCE_LANGUAGE_CONCEPTS)assert.equal(librarianConcept(c.id),c.id);});
for(const [text,mode,expected] of [
 ['Ping Pong mit Onlinebuchung','OFFER_NAME',['table_tennis']],
 ['Live-Jazz hören','OFFER_NAME',['live_jazz']],
 ['Kaffee aus Nepal','ITEM_LIST',['coffee']],
 ['Bier, Wein und Kaffee','ITEM_LIST',['world-value:BEER','world-value:WINE','coffee']],
 ['Kein Kaffee','ITEM_LIST',[]],['Kaffee ohne Kaufpflicht','ITEM_LIST',[]],
 ['Jazz ausverkauft','OFFER_NAME',[]],['Kaffee nur für Hotelgäste','ITEM_LIST',[]],['Kaffee aus Nepal nur auf Vorbestellung','ITEM_LIST',[]],
 ['Gelegentlich Jazz nach Absprache','OFFER_NAME',[]]
])test(`finite language preserves qualifiers: ${text}`,()=>assert.deepEqual(declaredExperienceConcepts(text,mode),expected));

test('coffee activity proves requested coffee within its own cafe area',()=>{
 const q=request([fact('coffee','food.drink','COFFEE'),fact('quiet','atmosphere.character','quiet')]);
 const good=profile([offer('cafe','CAFE',['inside'],[prop('experience.activity','Kaffee')])],[area('inside',[prop('atmosphere.character','ruhig')])]);
 assert.equal(search(q,[binding(950,good)]).ranked.length,1);
 const split=profile([offer('cafe','CAFE',['inside'],[prop('experience.activity','Kaffee')]),offer('dinner','DINNER',['other'])],[area('inside'),area('other',[prop('atmosphere.character','ruhig')])]);
 assert.equal(search(q,[binding(951,split)]).ranked.length,0);
});

test('declared live jazz proves programme, generic music and jazz alone do not',()=>{
 const q=request([fact('jazz','offer.feature','live_jazz')]);
 for(const [name,expected] of [['Live-Jazz hören',1],['Jazz',0],['Live-Musik',0],['Kein Live-Jazz',0]]){
  assert.equal(search(q,[binding(952,profile([{...offer('programme','MUSIC_EVENT'),name}]))]).ranked.length,expected,name);
 }
});

test('children activity is not replaced by a family friendly restaurant',()=>{
 const q=request([fact('kids','condition.children','children_activity')]);
 assert.equal(search(q,[binding(953,profile([offer('kids','MOVEMENT_PLAY')],undefined,'SPORT'))]).ranked.length,1);
 assert.equal(search(q,[binding(954,profile([offer('meal','LUNCH')],[area('inside',[prop('atmosphere.character','familienfreundlich')])]))]).ranked.length,0);
});

test('public day access and spontaneous entry require their own evidence',()=>{
 const q=request([fact('sauna','experience.activity','Sauna'),fact('entry','participation.permission','public_day_access'),fact('booking','participation.booking','spontaneous')]);
 const sauna=offer('sauna','SAUNA',['inside'],[prop('participation.permission','Öffentlicher Tageszugang'),prop('participation.booking','Keine Reservation nötig')]);
 assert.equal(search(q,[binding(955,profile([sauna],undefined,'WELLNESS_RELAXATION'))]).ranked.length,1);
 assert.equal(search(q,[binding(956,profile([{...sauna,properties:[prop('participation.audience','Nur für Hotelgäste')]}],undefined,'WELLNESS_RELAXATION'))]).ranked.length,0);
});

for(const [capacity,expected] of [[8,'MET'],[6,'MET'],[5,'FAILED'],[null,'UNKNOWN']])test(`scoped capacity ${capacity} for six people: ${expected}`,async()=>{
 const q=request([fact('play','experience.activity','Escape Room spielen'),fact('count','people.count',{amount:6,operator:'EQ',unit:'PEOPLE'},'REQUIRED',['g1'])]);
 const p=profile([offer('escape','ESCAPE_GAME',['inside'],capacity===null?[]:[prop('offer.capacity',capacity)])],undefined,'ACTIVITIES_PLAY');
 const b=binding(960,p),r=search(q,[b]);assert.equal(state(r,'count'),expected);assert.equal(r.ranked.length,expected==='MET'?1:0);
 if(expected==='MET'){const http=await exercise({text:'Escape Room für sechs',meaning:q,catalog:[b]});assert.equal(http.status,200);assert.ok(http.body.candidates[0].reasons.some(r=>r.code==='librarian-capacity-not-booking'));}
});
test('capacity in another offering cannot prove the selected activity',()=>{
 const q=request([fact('play','experience.activity','Escape Room spielen'),fact('count','people.count',{amount:6,operator:'EQ',unit:'PEOPLE'},'REQUIRED',['g1'])]);
 const p=profile([offer('escape','ESCAPE_GAME',['inside']),offer('big','WORKSHOP',['other'],[prop('offer.capacity',20)])],[area(),area('other')],'ACTIVITIES_PLAY');
 assert.equal(state(search(q,[binding(961,p)]),'count'),'UNKNOWN');
});

test('venue hours are the authorized fallback only for absent offering hours',()=>{
 const q=request([meal(),date(),evening()]);
 assert.equal(search(q,[binding(962,profile([{...offer(),schedule:[]}]))]).ranked.length,1);
 assert.equal(search(q,[binding(962,profile([offer()]))]).ranked.length,1);
});
test('an out of season offer keeps its activity proof while failing availability',()=>{
 const q=request([meal(),date(),evening()]);
 const r=search(q,[binding(963,profile([{...offer(),validUntil:'2026-09-01'}]))]);
 assert.equal(state(r,'meal'),'MET');assert.equal(r.ranked.length,0);assert.equal(state(r,'date'),'FAILED');
 assert.ok(candidate(r).facts.some(f=>f.reason==='OFFER_OUTSIDE_VALIDITY'));
});
test('documented free whole activity does not require an invented headcount or currency',()=>{
 const q=request([fact('walk','experience.activity','Spazieren'),fact('free','budget.maximum',{amount:0,operator:'LTE',currency:'UNSPECIFIED'})]);
 const free=offer('walk','WALK',['inside'],[],[price(0,{basis:'PER_GROUP',includes:'Eintritt'})]);
 assert.equal(search(q,[binding(964,profile([free],undefined,'OUTDOOR_NATURE'))]).ranked.length,1);
 assert.equal(search(q,[binding(965,profile([{...free,prices:[price(0,{basis:'PER_GROUP',includes:'Eintritt',mandatoryFeesIncluded:false})]}],undefined,'OUTDOOR_NATURE'))]).ranked.length,0);
});

test('duplicate preference and meal aliases do not inflate ranking',async()=>{
 const q=request([fact('lunch','experience.activity','lunch'),fact('meal','food.meal','Mittagessen'),fact('quiet1','atmosphere.character','ruhig','PREFERRED'),fact('quiet2','atmosphere.character','quiet','PREFERRED')]);
 const b=binding(966,profile([offer('lunch','LUNCH')],[area('inside',[prop('atmosphere.character','ruhig')])]));
 const http=await exercise({text:'Mittagessen, möglichst ruhig',meaning:q,catalog:[b]});assert.equal(http.status,200);
 const c=http.body.candidates[0];assert.equal(c.rankVector.contextFit.matchedSoftPreferenceCount,1);
 assert.equal(c.rankVector.worldEvidence.confirmedReasonCount,2);
});

test('relevant preferences beat neutral ties, without depending on catalog order',async()=>{
 const q=request([meal(),fact('quiet','atmosphere.character','ruhig','PREFERRED')]);
 const quiet=binding(970,profile([offer()],[area('inside',[prop('atmosphere.character','ruhig')])])),plain=binding(971,profile());
 for(const catalog of [[plain,quiet],[quiet,plain]]){
  const r=await exercise({text:'Essen, möglichst ruhig',meaning:q,catalog});assert.equal(r.status,200);assert.equal(r.body.primaryCandidateId,quiet.decisionProjection.spotId);
  assert.ok(r.body.candidates[0].reasons.some(r=>r.code==='product-rank-versus-next-v1'&&r.statement.includes('Kontextmerkmale')));
 }
});
test('irrelevant new profile content does not reshuffle a genuine neutral tie',async()=>{
 const q=request([meal()]);const a=binding(972,profile()),b=binding(973,profile());
 const before=await exercise({text:'Essen',meaning:q,catalog:[a,b]});
 const changed=binding(972,profile([offer(),offer('coffee','CAFE',[],[prop('food.drink','Kaffee')])]));
 const after=await exercise({text:'Essen',meaning:q,catalog:[b,changed]});
 assert.equal(before.status,200);assert.equal(after.status,200);
 assert.deepEqual(before.body.candidates.map(c=>[c.spotId,c.rank]),after.body.candidates.map(c=>[c.spotId,c.rank]));
});
test('conditional group capacity is not applied outside its documented validity',()=>{
 const q=request([fact('play','experience.activity','Escape Room spielen'),fact('count','people.count',{amount:6,operator:'EQ',unit:'PEOPLE'},'REQUIRED',['g1']),date()]);
 const capacity=prop('offer.capacity',8);capacity.conditions={...capacity.conditions,validUntil:'2026-09-30'};
 const r=search(q,[binding(974,profile([offer('escape','ESCAPE_GAME',['inside'],[capacity])],undefined,'ACTIVITIES_PLAY'))]);
 assert.equal(state(r,'count'),'UNKNOWN');assert.equal(r.ranked.length,0);
});


test('explicit coffee and cake in a food offer title are scoped product evidence, not generic bakery inference',()=>{
 const q=request([fact('coffee','food.drink','COFFEE'),fact('cake','food.dish','CAKE')]);
 const make=name=>profile([{...offer('cafe','CAFE'),name}]);
 assert.equal(search(q,[binding(1990,make('Kaffee und Kuchen aus eigener Bio-Backstube'))]).ranked.length,1);
 for(const name of ['Kaffee und süsse Backwaren','Kaffee und kein Kuchen','Kaffee und Kuchen nur auf Anfrage'])
  assert.equal(search(q,[binding(1991,make(name))]).ranked.length,0,name);
});

test('brunch and a co-diner diet require the same meal offer, including person-only diet scope',()=>{
 for(const subjects of [['a1','p1'],['p1']]){
 const q=request([fact('brunch','experience.activity','brunch'),fact('diet','food.diet','vegan','REQUIRED',subjects)]);
 const bad=profile([offer('brunch','BRUNCH'),offer('lunch','LUNCH',['inside'],[prop('food.diet','vegan')])]);
 const good=profile([offer('brunch','BRUNCH',['inside'],[prop('food.diet','vegan')])]);
 assert.equal(search(q,[binding(1992,bad)]).ranked.length,0);
 assert.equal(search(q,[binding(1993,good)]).ranked.length,1);
 }
});

test('catalogued gluten-free and lactose-free options prove the matching diet on the selected meal only',()=>{
 for(const [wanted,label] of [['glutenfrei','Glutenfreie Option'],['laktosefrei','Laktosefreie Option']]){
 const q=request([fact('meal','experience.activity','dinner'),fact('diet','food.diet',wanted)]);
 assert.equal(search(q,[binding(1994,profile([offer('dinner','DINNER',['inside'],[prop('food.option',label)])]))]).ranked.length,1);
 for(const label of ['Zutateninformation verfügbar','Anpassung auf Anfrage','Nicht glutenfrei'])
 assert.equal(search(q,[binding(1995,profile([offer('dinner','DINNER',['inside'],[prop('food.option',label)])]))]).ranked.length,0);
 assert.equal(search(q,[binding(1996,profile([offer('dinner','DINNER'),offer('lunch','LUNCH',['inside'],[prop('food.option',label)])]))]).ranked.length,0);
 }
});

test('zero activity budget fails a documented paid tariff regardless of missing currency or headcount',()=>{
 const q=request([fact('play','experience.activity','table_tennis'),fact('zero','budget.maximum',{amount:0,operator:'LTE',currency:'UNSPECIFIED'})]);
 const p=profile([offer('ping','BALL_SPORT',['inside'],[prop('experience.activity','table_tennis')],[price(18,{includes:'Eintritt'})])]);
 const r=search(q,[binding(1997,p)]);assert.equal(r.ranked.length,0);assert.ok(r.excluded[0].facts.some(f=>f.reason==='SCOPED_ACTIVITY_NOT_FREE'));
});

test('incidental companion headcount needs no invented capacity but respects an explicit offer limit',()=>{
 const q=request([fact('sport','experience.activity','bouldering'),fact('count','people.count',{amount:2,operator:'EQ',unit:'PEOPLE'},'CONTEXT',['g1'])]);
 assert.equal(search(q,[binding(1998,profile([offer('boulder','BOULDERING')]))]).ranked.length,1);
 const r=search(q,[binding(1999,profile([offer('boulder','BOULDERING',['inside'],[prop('offer.capacity',1)])]))]);
 assert.equal(r.ranked.length,0);assert.ok(r.excluded[0].facts.some(f=>f.reason==='PARTY_EXCEEDS_OFFER_CAPACITY'));
});

test('documented offer minimum entails a lower unaccompanied threshold without losing age notice',()=>{
 const rule=worldFact('rule.age_access_conditions',{notes:null,rules:[{mode:'UNACCOMPANIED_MINIMUM',minimumAge:13,accompaniment:'ADULT',area:null,days:[],event:null,appliesFromTime:null}]});
 const p=profile([offer('boulder','BOULDERING',['inside'],[prop('participation.minimum_age',14)])]);
 const q=request([fact('sport','experience.activity','bouldering')]);
 const b=originalBinding(2000,p,[rule]);let r=search(q,[b]);assert.equal(r.ranked.length,1);assert.ok(r.ranked[0].facts.some(f=>f.reason==='AGE_REQUIREMENT_TO_CHECK'));
 r=search(request([fact('sport','experience.activity','bouldering'),fact('age','people.age',{amount:10,operator:'EQ',unit:'YEARS'},'CONTEXT',['p1'])]),[b]);assert.equal(r.ranked.length,0);
 const weaker=originalBinding(2001,profile([offer('boulder','BOULDERING',['inside'],[prop('participation.minimum_age',1)])]),[rule]);
 assert.equal(search(q,[weaker]).ranked.length,0);
});

test('takeaway reads authorized operation evidence only for the selected food offer and does not mean delivery',()=>{
 const q=request([meal(),fact('take','food.delivery','zum Mitnehmen')]);const p=profile();
 for(const [value,expected] of [[true,1],[false,0]]) assert.equal(search(q,[originalBinding(2002,p,[worldFact('operation.takeaway',value,{resolution:value?'KNOWN_TRUE':'KNOWN_FALSE'})])]).ranked.length,expected);
 assert.equal(search(q,[originalBinding(2003,p)]).ranked.length,0);
 const delivery=request([meal(),fact('delivery','food.delivery','Lieferung nach Hause')]);
 assert.equal(search(delivery,[originalBinding(2004,p,[worldFact('operation.takeaway',true,{resolution:'KNOWN_TRUE'})])]).ranked.length,0);
});

test('explicit zero admission survives missing optional fee metadata without waiving real mandatory costs',()=>{
 const q=request([fact('visit','experience.activity','animals'),fact('zero','budget.maximum',{amount:0,operator:'LTE',currency:'UNSPECIFIED'})]);
 const tariff=price(0,{label:'Eintritt Tierpark',includes:'',mandatoryFeesIncluded:null});
 const make=(prices,kind='ANIMAL_OBSERVATION')=>originalBinding(2005,profile([offer('visit',kind,['inside'],[],prices)]));
 assert.equal(search(q,[make([tariff])]).ranked.length,1);
 for(const p of [{...tariff,mandatoryFeesIncluded:false},{...tariff,minimumAge:6},{...tariff,label:'Gratis Probelektion'}])assert.equal(search(q,[make([p])]).ranked.length,0);
 assert.equal(search(q,[make([tariff,price(10,{includes:'Eintritt'})])]).ranked.length,0);
});

test('general venue parking survives a detailed offer profile without manufacturing parking inside its area',()=>{
 const q=request([meal(),fact('parking','offer.feature','parking')]);
 const extra=[worldFact('amenity.features',['PARKING'])];
 const p=profile();assert.equal(search(q,[originalBinding(2006,p,extra)]).ranked.length,1);
 assert.equal(search(q,[originalBinding(2007,p)]).ranked.length,0);
 const unknown=profile();unknown.properties=[{...prop('amenity.parking',true),state:'UNKNOWN',value:null}];
 assert.equal(search(q,[originalBinding(2008,unknown,extra)]).ranked.length,0);
 const covered=request([meal(),fact('parking','offer.feature','parking'),fact('covered','condition.weather_protection','covered')]);
 assert.equal(search(covered,[originalBinding(2009,p,extra)]).ranked.length,0);
});

test('laptop work needs a real work offer, and venue WiFi does not manufacture permission to work',()=>{
 const q=request([fact('work','experience.activity','mit dem Laptop arbeiten'),fact('wifi','offer.facility','WLAN')]);
 const p=profile([offer('work','COWORKING')]);
 const wifi=[worldFact('amenity.features',['WIFI'])];
 assert.equal(search(q,[originalBinding(2010,p,wifi)]).ranked.length,1);
 assert.equal(search(q,[originalBinding(2011,p)]).ranked.length,0);
 assert.equal(search(q,[originalBinding(2012,profile([offer('coffee','CAFE')]),wifi)]).ranked.length,0);
});

test('ordinary mood retains an honest notice without suppressing proven coffee and cake; required mood still gates',async()=>{
 const coffee=offer('coffee','CAFE');coffee.name='Kaffee und Kuchen aus eigener Backstube';
 const b=binding(1101,profile([coffee],[area()]));
 const facts=[fact('coffee','food.drink','COFFEE'),fact('cake','food.dish','CAKE'),fact('mood','atmosphere.character','cozy','PREFERRED')];
 const result=await exercise({text:'Gemütlich Kaffee und Kuchen',meaning:request(facts),catalog:[b]});
 assert.equal(result.status,200);
 const selected=result.body.candidates.filter(c=>c.rank!==null);assert.equal(selected.length,1);
 assert.ok(selected[0].reasons.some(r=>r.code==='librarian-atmosphere-unconfirmed'&&!r.confirmed));
 assert.ok(!selected[0].reasons.some(r=>r.confirmed&&r.statement==='Bestätigt: die gewünschte Atmosphäre.'));
 const strict=await exercise({text:'Unbedingt gemütlich Kaffee und Kuchen',meaning:request(facts.map(f=>f.id==='mood'?{...f,modality:'REQUIRED'}:f)),catalog:[b]});
 assert.equal(strict.body.candidates.filter(c=>c.rank!==null).length,0);
 const onlyCoffee=offer('coffee','CAFE');onlyCoffee.name='Kaffee';
 assert.equal(search(request(facts),[binding(1102,profile([onlyCoffee],[area()]))]).ranked.length,0);
});

test('pure dining gives primary gastronomy priority without excluding secondary dining or changing mixed family visits',async()=>{
 const food=offer('food','GASTRONOMY',['inside'],[prop('food.meal_extent','Essen')]);food.name='Restaurant';
 const cafe=originalBinding(1110,profile([food],[area()],'RESTAURANT'),[worldFact('classification.primary_category','EAT')]);
 const auxiliary=originalBinding(1111,profile([food],[area()],'MUSEUM'),[worldFact('classification.primary_category','CULTURE_ARTS')]);
 const dining=await exercise({text:'Essen gehen',meaning:request([meal()]),catalog:[auxiliary,cafe]});
 assert.equal(dining.status,200);assert.equal(dining.body.candidates.filter(c=>c.rank!==null).length,2);
 assert.equal(dining.body.candidates[0].presentation.name,cafe.decisionProjection.facts.find(f=>f.key==='identity.name').value);
 assert.ok(dining.body.candidates[0].reasons.some(r=>r.code==='primary-purpose-gastronomy'));
 const family=await exercise({text:'Familienaktivität mit Essen',meaning:request([meal(),fact('family','condition.children','children_activity')]),catalog:[cafe,auxiliary]});
 assert.ok(family.body.candidates.every(c=>!c.reasons.some(r=>r.code==='primary-purpose-gastronomy')));
});

test('standalone coffee returns dedicated cafes without padding with incidental restaurant coffee',async()=>{
 const incidental=offer('dinner','DINNER',['inside'],[prop('food.drink','Kaffee')]);
 const dedicated=offer('cafe','CAFE');
 const restaurant=originalBinding(1201,profile([incidental]),[worldFact('classification.primary_category','EAT')]);
 const cafe=originalBinding(1202,profile([dedicated]),[worldFact('classification.primary_category','COFFEE_DAYTIME')]);
 const q=request([fact('coffee','food.drink','coffee')]);
 for(const catalog of [[restaurant,cafe],[cafe,restaurant]]){
  const result=await exercise({text:'Kaffee trinken',meaning:q,catalog});assert.equal(result.status,200);
  assert.deepEqual(result.body.candidates.filter(c=>c.rank!==null).map(c=>c.spotId),[cafe.decisionProjection.spotId]);
  assert.ok(result.body.candidates[0].reasons.some(r=>r.code==='primary-purpose-coffee'));
  assert.ok(!result.body.limitations.includes('LIBRARIAN_STANDALONE_COFFEE_SELECTION'),'selection context must not become a false uncertainty in Mobile');
 }
 const largerCatalog=[cafe,...Array.from({length:6},(_,i)=>originalBinding(1220+i,profile([incidental]),[worldFact('classification.primary_category','EAT')]))];
 const larger=await exercise({text:'Kaffee trinken',meaning:q,catalog:largerCatalog});
 assert.deepEqual(larger.body.candidates.filter(c=>c.rank!==null).map(c=>c.spotId),[cafe.decisionProjection.spotId]);
 const either=request([fact('coffee','food.drink','coffee'),fact('meal','food.meal','meal')],{logic:{kind:'ANY',strength:'REQUIRED',children:[{kind:'FACT',factId:'coffee'},{kind:'FACT',factId:'meal'}]}});
 const mealRestaurant=originalBinding(1230,profile([offer('meal','DINNER',['inside'],[prop('food.drink','Kaffee')])]),[worldFact('classification.primary_category','EAT')]);
 const alternatives=await exercise({text:'Kaffee trinken oder essen gehen',meaning:either,catalog:[mealRestaurant,cafe]});
 assert.equal(alternatives.body.candidates.filter(c=>c.rank!==null).length,2,'an explicit meal alternative must not disappear');
 const explicitRestaurant=request([fact('coffee','food.drink','coffee'),fact('restaurant','offer.kind','Restaurant')]);
 const requestedRestaurant=await exercise({text:'Ein Restaurant, in dem ich Kaffee trinken kann',meaning:explicitRestaurant,catalog:[restaurant,cafe]});
 assert.equal(requestedRestaurant.body.primaryCandidateId,restaurant.decisionProjection.spotId,'an explicit restaurant request keeps its own purpose');
 const closed={...dedicated,properties:[prop('participation.permission','Vorübergehend geschlossen')]};
 const result=await exercise({text:'Kaffee trinken',meaning:q,catalog:[originalBinding(1203,profile([closed]),[worldFact('classification.primary_category','COFFEE_DAYTIME')]),restaurant]});
 assert.deepEqual(result.body.candidates.filter(c=>c.rank!==null).map(c=>c.spotId),[restaurant.decisionProjection.spotId]);
 const cake=request([fact('coffee','food.drink','coffee'),fact('cake','food.dish','Kuchen')]);
 const cakeCafe=originalBinding(1211,profile([{...dedicated,properties:[prop('food.dish','Kuchen')]}]));
 const cakeRestaurant=originalBinding(1212,profile([{...incidental,properties:[...incidental.properties,prop('food.dish','Kuchen')]}]),[worldFact('classification.primary_category','EAT')]);
 const dessert=await exercise({text:'Kaffee und Kuchen',meaning:cake,catalog:[cakeRestaurant,cakeCafe]});
 assert.deepEqual(dessert.body.candidates.filter(c=>c.rank!==null).map(c=>c.spotId),[cakeCafe.decisionProjection.spotId]);
});

test('an embedded dedicated cafe retains its offer and admission gates and does not replace a museum visit',async()=>{
 const p=profile([offer('show','PERMANENT_EXHIBITION'),offer('cafe','CAFE',['cafe'])],[area(),{...area('cafe'),kind:'CAFE'}],'MUSEUM');
 const coffee=request([fact('coffee','food.drink','coffee')]);
 const cafe=originalBinding(1204,p,[worldFact('classification.primary_category','CULTURE_ARTS')]);
 const result=await exercise({text:'Kaffee trinken',meaning:coffee,catalog:[cafe]});
 assert.ok(result.body.candidates.some(c=>c.rank!==null&&c.reasons.some(r=>r.code==='primary-purpose-coffee')));
 const visit=request([fact('show','experience.activity','exhibition'),fact('coffee','food.drink','coffee','REQUIRED',['a2'])],{bindings:[{kind:'SAME_PLACE',factIds:['show','coffee']}]});
 const mixed=await exercise({text:'Ausstellung mit Kaffee am selben Ort',meaning:visit,catalog:[cafe]});
 assert.equal(mixed.body.candidates.filter(c=>c.rank!==null).length,1);
 assert.ok(mixed.body.candidates.every(c=>!c.reasons.some(r=>r.code==='primary-purpose-coffee')));
});

test('young-child discovery prefers a documented child activity over generic all-ages admission',async()=>{
 const generic=originalBinding(1205,profile([offer('show','PERMANENT_EXHIBITION',['inside'],[prop('participation.age_suitability','Alle Altersgruppen')])],undefined,'MUSEUM'));
 const child=binding(1206,profile([offer('play','MOVEMENT_PLAY',['inside'],[prop('participation.age_suitability','Alle Altersgruppen')])],undefined,'SPORT'));
 const facts=[fact('discover','experience.activity','offene Entdeckung'),fact('relation','people.relationship','daughter','CONTEXT',['p1']),fact('age','people.age',{amount:4,operator:'EQ',unit:'YEARS'},'CONTEXT',['p1']),fact('adult','people.relationship','adult_accompanied','CONTEXT',[])];
 const result=await exercise({text:'Mit meiner vierjährigen Tochter etwas unternehmen',meaning:request(facts),catalog:[generic,child]});
 assert.equal(result.status,200);assert.equal(result.body.candidates[0].spotId,child.decisionProjection.spotId);
 assert.ok(result.body.candidates[0].reasons.some(r=>r.code==='visit-purpose-young-child'));
 const teen=await exercise({text:'Mit meiner 14-jährigen Tochter etwas unternehmen',meaning:request(facts.map(f=>f.id==='age'?{...f,value:{amount:14,operator:'EQ',unit:'YEARS'}}:f)),catalog:[generic,child]});
 assert.ok(teen.body.candidates.every(c=>!c.reasons.some(r=>r.code==='visit-purpose-young-child')));
});

test('dish exclusion applies to the selected food choice, not another dish sold at the venue',()=>{
 const pizza=offer('pizza','DINNER',['inside'],[prop('food.dish','Pizza')]);
 const burger=offer('burger','DINNER',['inside'],[prop('food.dish','Burger')]);
 const q=request([fact('pizza','food.dish','Pizza'),fact('no-burger','food.dish','Burger','EXCLUDED')]);
 const unchanged=structuredClone(q);
 const b=binding(1207,profile([pizza,burger]));
 const result=search(q,[b]);assert.equal(result.ranked.length,1);
 assert.equal(result.ranked[0].facts.find(f=>f.factId==='no-burger').reason,'EXCLUDED_DISH_NOT_SELECTED');
 assert.deepEqual(result.ranked[0].offerIds,['pizza']);
 assert.deepEqual(q,unchanged,'the exclusion and source meaning remain unchanged');
 const same=request([fact('burger','food.dish','Burger'),fact('no-burger','food.dish','Burger','EXCLUDED')]);
 assert.equal(search(same,[b]).ranked.length,0);
 const unknown=request([fact('pizza','food.dish','Pizza'),fact('sesame','food.dish','Sesam','EXCLUDED')]);
 assert.equal(search(unknown,[b]).ranked.length,0,'no ingredient/allergen absence is invented');
 const otherActivity=request([fact('pizza','food.dish','Pizza'),fact('no-burger','food.dish','Burger','EXCLUDED',['a2'])]);
 assert.equal(search(otherActivity,[b]).ranked.length,0,'a different activity cannot borrow the pizza choice');
 for(const properties of [[prop('food.dish','Pizza'),prop('food.dish','Burger')],[prop('food.dish','Pizza'),prop('food.dish',null,{state:'UNKNOWN'})]]){
  assert.equal(search(q,[binding(1208,profile([offer('set','DINNER',['inside'],properties)]))]).ranked.length,0,'mixed or unclear selected package stays unconfirmed');
 }
});

test('dish alternatives keep their branches while excluding a different food choice',()=>{
 const q=request([fact('pizza','food.dish','Pizza'),fact('sushi','food.dish','Sushi'),fact('no-burger','food.dish','Burger','EXCLUDED')],{logic:{kind:'ALL',children:[{kind:'ANY',strength:'REQUIRED',children:[{kind:'FACT',factId:'pizza'},{kind:'FACT',factId:'sushi'}]},{kind:'FACT',factId:'no-burger'}]}});
 for(const dish of ['Pizza','Sushi']){
  const r=search(q,[binding(1209,profile([offer('meal','DINNER',['inside'],[prop('food.dish',dish)]),offer('burger','DINNER',['inside'],[prop('food.dish','Burger')])]))]);
  assert.equal(r.ranked.length,1,dish);
 }
});

test('a flexible undated same-place sequence uses both offers without inventing bookings or visit times',()=>{
 const facts=[fact('show','experience.activity','exhibition'),fact('coffee','food.drink','coffee','REQUIRED',['a2'])];
 const bindings=[{kind:'SAME_PLACE',factIds:['show','coffee']},{kind:'SEQUENCE',factIds:['show','coffee']}];
 const make=()=>profile([offer('show','PERMANENT_EXHIBITION',['inside']),offer('cafe','CAFE',['cafe'])],[area(),{...area('cafe'),kind:'CAFE'}],'MUSEUM');
 const q=request(facts,{bindings});const r=search(q,[binding(1210,make())]);
 assert.equal(r.ranked.length,1);assert.ok(r.ranked[0].facts.some(f=>f.reason==='SAME_SPOT_FLEXIBLE_SEQUENCE_CONFIRMED'));
 assert.deepEqual(r.ranked[0].offerIds,['cafe','show']);
 const sequenceOnly=request(facts,{bindings:[bindings[1]]});const saved=structuredClone(sequenceOnly);
 assert.equal(search(sequenceOnly,[binding(1210,make())]).ranked.length,1,'two scoped offers at one spot can satisfy the order without adding a place requirement');
 assert.deepEqual(sequenceOnly,saved,'no SAME_PLACE binding is added to the interpretation');
 const showOnly=profile([offer('show','PERMANENT_EXHIBITION')],undefined,'MUSEUM');
 const coffeeOnly=profile([offer('cafe','CAFE')],undefined,'MUSEUM');
 assert.equal(search(q,[binding(1213,showOnly),binding(1214,coffeeOnly)]).ranked.length,0,'offers from different spots never combine into a single recommendation');
 assert.equal(search(request([...facts,date()],{bindings}),[binding(1210,make())]).ranked.length,0,'dated sequences still need a timed plan');
 const differentDays=make();differentDays.offers[1].schedule=[{weekday:5,start:'11:00',end:'23:00'}];
 assert.equal(search(q,[binding(1210,differentDays)]).ranked.length,0);
 const missing=make();missing.offers[1].schedule=[];assert.equal(search(q,[binding(1210,missing)]).ranked.length,1,'flexible cafe inherits shared verified venue hours');
 const noHours=binding(1210,missing);noHours.decisionProjection.facts=noHours.decisionProjection.facts.filter(f=>f.key!=='hours.regular');
 assert.equal(search(q,[noHours]).ranked.length,0,'missing shared hours are not invented');
 const weakHours=binding(1210,missing);weakHours.decisionProjection.facts.find(f=>f.key==='hours.regular').trust='REFERENCED';
 assert.throws(()=>search(q,[weakHours]),/product_world_fact_not_current_verified/,'unverified shared hours are rejected at the existing World boundary');
 const sunday=make();sunday.offers.forEach(o=>o.schedule=[{weekday:7,start:'11:00',end:'17:00'}]);
 const sundayBinding=binding(1210,sunday);sundayBinding.decisionProjection.facts.find(f=>f.key==='hours.regular').value=[{day:'SUNDAY',intervals:[{start:'11:00',end:'17:00'}]}];
 assert.equal(search(q,[sundayBinding]).ranked.length,1,'ISO Sunday is weekday seven');
 assert.equal(search(q,[binding(1210,sunday)]).ranked.length,0,'an explicit venue closure is not overridden by an offer schedule');
 const fixed=make();fixed.offers[0].kind='GUIDED_TOUR';fixed.offers[0].properties=[prop('experience.activity','exhibition')];assert.equal(search(q,[binding(1210,fixed)]).ranked.length,0);
 const booked=make();booked.offers[1].properties=[prop('participation.booking','Erforderlich')];assert.equal(search(q,[binding(1210,booked)]).ranked.length,0);
 const recommended=make();recommended.offers[1].properties=[prop('participation.booking','Empfohlen')];assert.equal(search(q,[binding(1210,recommended)]).ranked.length,1);
 const cycle=request(facts,{bindings:[...bindings,{kind:'SEQUENCE',factIds:['coffee','show']}]});assert.equal(search(cycle,[binding(1210,make())]).ranked.length,0);
});

test('an actual escape room is selected instead of a portable puzzle box under the same catalogue kind',()=>{
 const box=offer('box','ESCAPE_GAME');box.name='Rätselkiste spielen';
 const room=offer('room','ESCAPE_GAME');room.name='Escape Room im Team spielen';
 const q=request([fact('escape','experience.activity','escape_game')]);
 assert.equal(search(q,[binding(1120,profile([box,room]))]).ranked.length,1);
 assert.deepEqual(search(q,[binding(1120,profile([box,room]))]).ranked[0].offerIds,['room']);
 assert.equal(search(q,[binding(1121,profile([box]))]).ranked.length,0);
});

test('a separate walk and takeaway reports the missing multi-place planner, not an ordinary empty local search',async()=>{
 const q=request([fact('walk','experience.activity','walk','REQUIRED',['a1']),fact('coffee','food.drink','coffee','REQUIRED',['a2']),fact('to-go','food.delivery','takeaway','REQUIRED',['a2'])]);
 const r=await exercise({text:'Spazieren und Kaffee mitnehmen',meaning:q,catalog:[binding(1130,profile())]});
 assert.equal(r.status,200);assert.equal(r.body.candidates.filter(c=>c.rank!==null).length,0);
 assert.ok(r.body.limitations.includes('MULTI_PLACE_SEARCH_UNSUPPORTED'));
 const solo=await exercise({text:'Kaffee trinken',meaning:request([fact('coffee','food.drink','coffee')]),catalog:[binding(1130,profile())]});
 assert.ok(!solo.body.limitations.includes('MULTI_PLACE_SEARCH_UNSUPPORTED'));
});

test('self-barbecue vocabulary reads an explicit grill-use offer without turning a restaurant into a public grill',()=>{
 const grill=offer('grill','PLAY');grill.name='Öffentliche Grillstellen nutzen';
 const q=request([fact('grill','experience.activity','grillieren')]);
 assert.equal(search(q,[binding(1140,profile([grill]))]).ranked.length,1);
 const restaurant=offer('restaurant','GASTRONOMY');restaurant.name='Grillrestaurant';
 assert.equal(search(q,[binding(1141,profile([restaurant]))]).ranked.length,0);
 const conditional={...grill,name:'Öffentliche Grillstellen nutzen nur auf Anfrage'};
 assert.equal(search(q,[binding(1142,profile([conditional]))]).ranked.length,0);
});

test('one sufficient coffee-and-cake offer does not acquire an unrelated drinks offer through a hash tie-break',()=>{
 const coffee=offer('coffee','CAFE');coffee.name='Kaffee und Kuchen';
 const extra=offer('extra','DRINKS');extra.name='After-Work-Drinks';
 const q=request([fact('drinks','experience.activity','drinks'),fact('coffee','food.drink','COFFEE'),fact('cake','food.dish','CAKE')]);
 const r=search(q,[binding(1150,profile([extra,coffee]))]);assert.equal(r.ranked.length,1);assert.deepEqual(r.ranked[0].offerIds,['coffee']);
});

// Training token and saved Admin label must meet through the real matcher.
test('conversation_possible reaches scoped profile evidence without implying quiet',()=>{
 const q=request([meal(),fact('talk','atmosphere.conversation','conversation_possible')]);
 const good=binding(9981,profile([offer()],[area('inside',[prop('atmosphere.conversation','Unterhaltung gut möglich')])]));
 assert.equal(search(q,[good]).ranked.length,1);
 const quiet=binding(9982,profile([offer()],[area('inside',[prop('atmosphere.noise','ruhig')])]));
 assert.equal(search(q,[quiet]).ranked.length,0);
 assert.equal(state(search(q,[quiet]),'talk'),'UNKNOWN');
});

test('celebration goals execute against scoped activities without rewriting the model handoff',async()=>{
 const {validateNuknukCompactSearch}=await import('../dist/nuknuk-understanding.js');
 const {inspectLunaMeaning}=await import('../dist/product-luna-meaning-contract.js');
 const {compileLibrarianPlan}=await import('../dist/product-librarian-plan.js');
 const party={...offer('birthday','PRIVATE_CELEBRATION',['inside'],[prop('experience.activity','Kindergeburtstag feiern')]),name:'Kindergeburtstag – Paket 1'};
 const p=profile([party],[area()], 'ACTIVITIES_PLAY');
 const b=binding(1970,p);
 for(const key of ['experience.outcome','experience.activity','offer.kind']){
  const f=fact('goal',key,'Kindgeburtstag feiern');
  const raw={meaning:{entities:[{id:'a1',kind:'ACTIVITY',label:'Besuch'}],facts:[f]}};
  const before=structuredClone(raw);
  const parsed=validateNuknukCompactSearch(raw,{query:'Ich suche einen Ort für eine Kindergeburtstagsfeier.',reference:{now:'2026-11-30T12:00:00Z',timezone:'Europe/Zurich'}});
  assert.deepEqual(raw,before);
  assert.equal(parsed.requestState,'EXECUTABLE',key);
  assert.equal(parsed.searchMeaning.facts[0].key,key);
  assert.equal(parsed.searchMeaning.facts[0].modality,'REQUIRED');
  assert.deepEqual(inspectLunaMeaning(parsed.searchMeaning),[]);
  const plan=compileLibrarianPlan(parsed.plan);
  assert.equal(plan.requirements.find(x=>x.factId==='goal').support,'SUPPORTED');
  const r=search(parsed.plan,[b]);assert.equal(r.ranked.length,1,JSON.stringify(candidate(r)));
  assert.equal(state(r,'goal'),'MET');assert.deepEqual(candidate(r).offerIds,['birthday']);
 }
 const generic=binding(1971,profile([{...party,id:'generic',properties:[],name:'Private Feier'}],[area()],'ACTIVITIES_PLAY'));
 assert.equal(search(request([fact('goal','experience.outcome','Kindergeburtstag')]),[generic]).ranked.length,0);
 const outcome=fact('goal','experience.outcome','Töpfern lernen');
 assert.ok(inspectLunaMeaning({facts:[outcome],extensions:[]}).some(x=>x.code==='UNSUPPORTED_REQUIREMENT'||x.code==='CONCEPT_FAMILY_MISMATCH'));
 assert.equal(search(request([outcome]),[b]).ranked.length,0);
 const missing=structuredClone(p);missing.offers[0].properties=[prop('experience.activity',null,{state:'UNKNOWN'})];missing.offers[0].name='Paket';
 assert.equal(search(request([fact('goal','experience.outcome','Kindergeburtstag')]),[binding(1972,missing)]).ranked.length,0);
 const themed={...offer('exhibit','PERMANENT_EXHIBITION',['inside'],[],[]),name:'Geburtstag'};
 assert.equal(search(request([fact('goal','experience.outcome','Geburtstag')]),[binding(1979,profile([themed],[area()],'MUSEUM'))]).ranked.length,0,'a birthday-themed exhibition is not a party service');
 const roomOnly=profile([offer('regular','FULL_MEAL')],[area('inside',[prop('experience.activity','Kindergeburtstag feiern')])]);
 assert.throws(()=>search(request([fact('goal','experience.outcome','Kindergeburtstag')]),[binding(1980,roomOnly)]),/experience_property_scope_invalid/,'the authoring boundary rejects activity evidence in a room');
 const context=request([meal(),fact('occasion','experience.occasion','Geburtstag','CONTEXT')]);
 assert.equal(search(context,[binding(1973,profile())]).ranked.length,1);
 const excluded=request([fact('visit','experience.activity','private feier'),fact('no','experience.outcome','Kindergeburtstag','EXCLUDED')]);
 assert.equal(search(excluded,[b]).ranked.length,0);
 const generalBirthday=request([fact('goal','experience.outcome','Geburtstag')]);
 assert.equal(search(generalBirthday,[b]).ranked.length,1);
 const route=await exercise({text:'Eine Kindergeburtstagsfeier in Basel.',meaning:request([fact('goal','experience.outcome','Kindergeburtstag')]),catalog:[b]});
 assert.equal(route.status,200);assert.ok(route.body.primaryCandidateId);
});

test('equally eligible museum offers match the visit instead of a neutral child-track lottery',()=>{
 const main={...offer('ordinary','PERMANENT_EXHIBITION',['inside'],[],[]),name:'Reguläre Ausstellung'};
 const child={...offer('child','SELF_GUIDED_VISIT',['inside'],[prop('participation.audience','Kinder von vier bis zwölf Jahren')],[]),name:'Interaktive Kinderspur durch die Ausstellung'};
 const guided={...offer('guided','GUIDED_TOUR',['inside'],[],[]),name:'Museumsführung'};
 const p=profile([child,guided,main],[area()],'MUSEUM');
 const q=request([fact('museum','offer.kind','museum'),fact('father','people.relationship','father','CONTEXT',['p2'])]);
 for(const offers of [[child,guided,main],[main,child,guided]]){
  const r=search(q,[binding(1974,{...p,offers})]);assert.equal(r.ranked.length,1);assert.deepEqual(candidate(r).offerIds,['ordinary']);
 }
 const guidedRequest=request([fact('museum','offer.kind','museum'),fact('guide','experience.activity','guided')]);
 const selected=candidate(search(guidedRequest,[binding(1974,p)])).offerIds;
 assert.ok(selected.includes('guided'));assert.ok(!selected.includes('child'));
 // A guided tour may accompany the separately evidenced exhibition visit.
 const family=request([fact('museum','offer.kind','museum'),fact('daughter','people.relationship','daughter','CONTEXT',['p2']),fact('age','people.age',{amount:4,operator:'EQ',unit:'YEARS'},'CONTEXT',['p2'])]);
 assert.deepEqual(candidate(search(family,[binding(1974,p)])).offerIds,['child']);
 const adultDaughter=request([fact('museum','offer.kind','museum'),fact('daughter','people.relationship','daughter','CONTEXT',['p2']),fact('age','people.age',{amount:40,operator:'EQ',unit:'YEARS'},'CONTEXT',['p2'])]);
 assert.deepEqual(candidate(search(adultDaughter,[binding(1974,p)])).offerIds,['ordinary']);
 const teenager=request([fact('museum','offer.kind','museum'),fact('self','people.role','self','CONTEXT',['p1']),fact('age','people.age',{amount:17,operator:'EQ',unit:'YEARS'},'CONTEXT',['p1'])]);
 assert.deepEqual(candidate(search(teenager,[binding(1974,p)])).offerIds,['ordinary']);
 const familyMeal=request([meal(),fact('daughter','people.relationship','daughter','CONTEXT',['p2']),fact('age','people.age',{amount:4,operator:'EQ',unit:'YEARS'},'CONTEXT',['p2'])]);
 const regularMeal=offer('regular-meal','DINNER',['inside'],[],[]);
 const childMeal=offer('child-meal','DINNER',['inside'],[prop('participation.audience','Kinder')],[]);
 assert.deepEqual(candidate(search(familyMeal,[binding(1981,profile([childMeal,regularMeal]))])).offerIds,['regular-meal'],'a family context must not substitute a child menu for the adult meal');
 const dated=request([fact('museum','offer.kind','museum'),date()]);
 const unavailable={...main,schedule:[{weekday:3,start:'09:00',end:'10:00'}]};
 const r=search(dated,[binding(1974,{...p,offers:[unavailable,child]})]);
 assert.equal(r.ranked.length,1);assert.deepEqual(candidate(r).offerIds,['child'],'offer purpose cannot override availability');
});

test('generic mixed-area visits cannot turn an indoor subsection into an entirely indoor visit',()=>{
 const inside={...area('inside',[prop('location.setting','drinnen')]),name:'Tierhaus'};
 const outside={...area('outside',[prop('location.setting','draussen')]),kind:'OUTDOOR',name:'Aussengelände'};
 const visit={...offer('visit','VISIT',['inside','outside'],[prop('experience.activity','Zoo besuchen')],[]),name:'Zoobesuch'};
 const q=request([fact('visit','experience.activity','Zoo besuchen'),fact('setting','offer.area','indoor')]);
 const mixed=search(q,[binding(1975,profile([visit],[inside,outside],'ZOO'))]);
 assert.equal(mixed.ranked.length,0);assert.equal(state(mixed,'setting'),'UNKNOWN');
 assert.equal(candidate(mixed).facts.find(f=>f.factId==='setting').reason,'VISIT_AREA_SCOPE_NOT_PROVEN');
 const onlyInside={...visit,areaIds:['inside']};
 assert.equal(search(q,[binding(1976,profile([onlyInside],[inside,outside],'ZOO'))]).ranked.length,1);
 const secondInside={...area('inside2',[prop('location.setting','drinnen')]),name:'Zweites Tierhaus'};
 assert.equal(search(q,[binding(1977,profile([{...visit,areaIds:['inside','inside2']}],[inside,secondInside],'ZOO'))]).ranked.length,1);
 const mealInside=request([meal(),fact('setting','offer.area','indoor')]);
 assert.equal(search(mealInside,[binding(1978,profile([offer('meal','FULL_MEAL',['inside','terrace'])],[area(),area('terrace')]))]).ranked.length,1,'restaurant seating alternatives remain executable');
});

test('standalone beer and bar drinks prefer actual drink venues, not restaurants with a drinks list',async()=>{
 for(const drink of ['Bier','Craft-Bier','Wein','Cocktails','Spirituosen','drinks']){
  const q=request([fact('drink','food.drink',drink)]);
  const r=originalBinding(1990,profile([offer('menu','DRINKS',['inside'],[prop('food.drink',drink)])]),[worldFact('classification.primary_category','EAT')]);
  const pub=originalBinding(1991,profile([offer('bar','DRINKS',['inside'],[prop('food.drink',drink)])],[area()],'BAR'),[worldFact('classification.primary_category','DRINKS')]);
  for(const catalog of [[r,pub],[pub,r]]){
   const result=await exercise({text:drink+' trinken gehen',meaning:q,catalog});assert.equal(result.status,200);
   assert.deepEqual(result.body.candidates.filter(c=>c.rank!==null).map(c=>c.spotId),[pub.decisionProjection.spotId,r.decisionProjection.spotId]);
   assert.ok(result.body.candidates[0].reasons.some(r=>r.code==='primary-purpose-drinks'));
   assert.equal(result.body.candidates[1].rankVector.primaryVisitPurposeState,'NOT_APPLICABLE');
  }
 }
 const beer=request([fact('drink','food.drink','Bier')]);
 const restaurant=originalBinding(1992,profile([offer('meal','DINNER',['inside'],[prop('food.drink','Bier')])]),[worldFact('classification.primary_category','EAT')]);
 const closed=originalBinding(1993,profile([offer('bar','DRINKS',['inside'],[prop('food.drink','Bier'),prop('participation.permission','Vorübergehend geschlossen')])],[area()],'BAR'),[worldFact('classification.primary_category','DRINKS')]);
 const missing=originalBinding(1994,profile([offer('bar','DRINKS')],[area()],'BAR'),[worldFact('classification.primary_category','DRINKS')]);
 const result=await exercise({text:'Bier trinken gehen',meaning:beer,catalog:[closed,missing,restaurant]});
 assert.deepEqual(result.body.candidates.filter(c=>c.rank!==null).map(c=>c.spotId),[restaurant.decisionProjection.spotId]);
 const eatAndDrink=request([meal(),fact('beer','food.drink','Bier')]);
 const mixed=await exercise({text:'Essen gehen und ein Bier dazu',meaning:eatAndDrink,catalog:[restaurant]});
 assert.ok(mixed.body.primaryCandidateId);
 assert.equal(mixed.body.candidates[0].rankVector.primaryVisitPurposeState,'CONFIRMED');
 assert.ok(!mixed.body.candidates[0].reasons.some(r=>r.code==='primary-purpose-drinks'));
 const cultural=profile([offer('exhibit','PERMANENT_EXHIBITION'),offer('bar','DRINKS',['inside'],[prop('food.drink','Bier')])],[area()],'MUSEUM');
 const museum=originalBinding(1995,cultural,[worldFact('classification.primary_category','CULTURE_ARTS')]);
 const exhibitAndBeer=request([fact('exhibit','experience.activity','exhibition'),fact('beer','food.drink','Bier','REQUIRED',['a2'])]);
 const culture=await exercise({text:'Ausstellung anschauen und ein Bier trinken',meaning:exhibitAndBeer,catalog:[museum]});
 assert.ok(culture.body.primaryCandidateId);assert.ok(!culture.body.candidates[0].reasons.some(r=>r.code==='primary-purpose-drinks'));
});


test('an aperitif meal-family fact keeps drinks-venue priority while explicit soft drinks do not invent a bar purpose',async()=>{
 const r=originalBinding(1996,profile([offer('snacks','APERITIF')]),[worldFact('classification.primary_category','EAT')]);
 const pub=originalBinding(1997,profile([offer('snacks','APERITIF')],[area()],'BAR'),[worldFact('classification.primary_category','DRINKS')]);
 const result=await exercise({text:'Apéro',meaning:request([fact('drink','food.meal','aperitif')]),catalog:[r,pub]});
 assert.equal(result.status,200);assert.equal(result.body.candidates[0].spotId,pub.decisionProjection.spotId);
 assert.ok(result.body.candidates[0].reasons.some(r=>r.code==='primary-purpose-drinks'));
 const tea=originalBinding(1998,profile([offer('tea','CAFE',['inside'],[prop('food.drink','Tee')])]),[worldFact('classification.primary_category','COFFEE_DAYTIME')]);
 const soft=await exercise({text:'Tee trinken',meaning:request([fact('drink','food.drink','Tee')]),catalog:[tea]});
 assert.ok(soft.body.primaryCandidateId);assert.ok(!soft.body.candidates[0].reasons.some(r=>r.code==='primary-purpose-drinks'));
});

test('a drinks visit selects the actual aperitif offer inside a pub while meals and closure keep precedence',()=>{
 const food=offer('food','FULL_MEAL',['inside'],[prop('food.drink','Bier')]);
 const aperitif=offer('aperitif','APERITIF',['inside'],[prop('food.drink','Bier')]);
 const p=profile([food,aperitif],[area()],'BAR');
 const beer=request([fact('beer','food.drink','Bier')]);
 for(const offers of [[food,aperitif],[aperitif,food]]){
  const r=search(beer,[binding(1999,{...p,offers})]);assert.equal(r.ranked.length,1);assert.deepEqual(candidate(r).offerIds,['aperitif']);
 }
 const dining=search(request([meal(),fact('beer','food.drink','Bier')]),[binding(1999,p)]);
 assert.equal(dining.ranked.length,1);assert.deepEqual(candidate(dining).offerIds,['food']);
 const closed={...aperitif,properties:[...aperitif.properties,prop('participation.permission','Vorübergehend geschlossen')]};
 const available=search(beer,[binding(1999,{...p,offers:[food,closed]})]);
 assert.equal(available.ranked.length,1);assert.deepEqual(candidate(available).offerIds,['food']);
});
