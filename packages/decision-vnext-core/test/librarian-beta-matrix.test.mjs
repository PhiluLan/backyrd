import test from 'node:test';
import assert from 'node:assert/strict';
import {OFFER_CATALOG,OFFER_CONCEPTS} from '@backyrd/world-knowledge-core';
import {fact,request,profile,offer,prop,binding,worldFact,search,date} from './librarian-matching-fixtures.mjs';
import {exercise} from './librarian-active-route-fixtures.mjs';
import {normalizeDescriptiveMoodPreferences} from '../dist/nuknuk-mood-policy.js';
import {validateNuknukR12Search} from '../dist/nuknuk-r12-profile.js';
import {protectLeadingVisitClock} from '../dist/nuknuk-source-visit-clock.js';
import {normalizeUnreferencedFactIds} from '../dist/nuknuk-symbols.js';
import {librarianTotalParticipantCount} from '../dist/product-librarian-participants.js';
import {readFileSync} from 'node:fs';
const types={EAT:'RESTAURANT',COFFEE_DAYTIME:'CAFE',DRINKS:'BAR',SPORT_MOVEMENT:'SPORTS_CENTRE',ATTRACTIONS_LANDMARKS:'LANDMARK',CULTURE_ARTS:'MUSEUM',ACTIVITIES_PLAY:'BOWLING_ALLEY',ENTERTAINMENT:'CINEMA',NIGHTLIFE:'NIGHTCLUB',TEMPORARY_PLACES:'EVENT_VENUE',OUTDOOR_NATURE:'PARK',STAY:'HOTEL',WELLNESS_RELAXATION:'SPA',SHOPPING_MARKETS:'SHOP',COMMUNITY_SOCIAL:'COMMUNITY_CENTRE'};
function venue(index,entry){
 const p=profile([offer('target',entry.kind,[],[prop('participation.audience','Öffentlich zugänglich'),...(entry.kind==='GASTRONOMY'?[prop('food.meal_extent','Essen')]:[])],[])],[],entry.group);
 const b=binding(index,p);
 b.decisionProjection.facts=b.decisionProjection.facts.filter(f=>f.key!=='classification.place_types');
 b.decisionProjection.facts.push(worldFact('classification.place_types',[types[entry.group]]),worldFact('classification.primary_category',entry.group));
 return b;
}
// Check every authored offer family through matching and the active HTTP
// composition, not a coffee-only collection or an implementation-shaped mock.
for(const [index,entry] of OFFER_CATALOG.entries())test(`beta taxonomy: ${entry.group} / ${entry.kind} retains its actual experience`,async()=>{
 const concept=OFFER_CONCEPTS[entry.kind]?.[0];assert.ok(concept,entry.kind);
 const q=request([fact('goal','experience.activity',concept),date()]);
 const b=venue(2000+index,entry),r=search(q,[b]);
 assert.equal(r.ranked.length,1,JSON.stringify({kind:entry.kind,unresolved:r.unresolved,excluded:r.excluded}));
 const http=await exercise({text:`Synthetische ${entry.label}-Anfrage`,meaning:q,catalog:[b]});
 assert.equal(http.status,200,JSON.stringify(http.diagnostics));
 assert.equal(http.body.primaryCandidateId,b.decisionProjection.spotId,JSON.stringify(http.body));
 const wrong=OFFER_CATALOG.find(o=>o.kind===(entry.group==='EAT'?'BOWLING':'DINNER'));
 assert.equal(search(q,[venue(3000+index,wrong)]).ranked.length,0,'another domain must not fill an empty result');
 const costly=request([...q.raw.facts,fact('max','budget.maximum',{amount:1,operator:'LTE',currency:'CHF'})],{...q.raw,facts:[...q.raw.facts,fact('max','budget.maximum',{amount:1,operator:'LTE',currency:'CHF'})]});
 assert.equal(search(costly,[b]).ranked.length,0,'missing prices never prove an explicit ceiling');
 const late=request([...q.raw.facts,fact('clock','time.clock_start',{time:'23:30',operator:'EQ',timezone:'Europe/Zurich'})],{...q.raw,facts:[...q.raw.facts,fact('clock','time.clock_start',{time:'23:30',operator:'EQ',timezone:'Europe/Zurich'})]});
 assert.equal(search(late,[b]).ranked.length,0,'closed venues never reappear as a confirmed experience');
});
for(const [index,entry] of OFFER_CATALOG.entries())test(`beta ranking: primary ${entry.group} precedes incidental ${entry.kind} at another venue`,async()=>{
 const main=venue(5000+index,entry),secondary=venue(6000+index,entry);
 const facts=secondary.decisionProjection.facts;
 const other=entry.group==='STAY'?'COMMUNITY_SOCIAL':'STAY';
 facts.find(f=>f.key==='classification.primary_category').value=other;
 facts.find(f=>f.key==='classification.place_types').value=[types[other]];
 const q=request([fact('goal','experience.activity',OFFER_CONCEPTS[entry.kind][0]),date()]);
 const http=await exercise({text:`Synthetischer Besuch für ${entry.label}`,meaning:q,catalog:[secondary,main]});
 assert.equal(http.status,200,JSON.stringify(http.diagnostics));
 assert.equal(http.body.primaryCandidateId,main.decisionProjection.spotId,JSON.stringify(http.body));
});
const baseMood=(concept='cozy')=>({entities:[],facts:[fact('goal','experience.activity','shopping'),fact('mood','atmosphere.character',concept)],logic:null,bindings:[],extensions:[],uncertainties:[],weatherConditions:[]});
for(const domain of ['Café','Restaurant','Hotel','Museum','Shopping','Wellness','Sauna','Spaziergang','Aktivität','Ausflug mit Kindern'])test(`beta modality: descriptive mood stays a preference for ${domain}`,()=>{
 const output=baseMood(),before=structuredClone(output);
 const normalized=normalizeDescriptiveMoodPreferences(`Ich möchte in Basel gemütlich ${domain} erleben.`,output);
 assert.equal(normalized.facts.find(f=>f.id==='mood').modality,'PREFERRED');
 assert.equal(normalized.facts.find(f=>f.id==='goal').modality,'REQUIRED');
 assert.deepEqual(output,before,'input and scope are not mutated');
});
for(const query of ['Unbedingt gemütlich einkaufen.','Es muss gemütlich sein.','Ich brauche eine ruhige Umgebung zum Arbeiten.','Nur gemütliche Hotels.','Ein gemütliches Hotel ohne Treppen.','Wenn es regnet, gemütlich drinnen bleiben.','It must be cozy.','Es muess gmüetlich sii.'])test(`beta modality: strict/functional/ambiguous source remains strict: ${query}`,()=>{
 const output=baseMood();assert.equal(normalizeDescriptiveMoodPreferences(query,output).facts[1].modality,'REQUIRED');
});
test('beta modality keeps explicit mood bans, noise, diet, access, time and price duties across domains',()=>{
 const output=baseMood();output.facts.push(fact('noise','atmosphere.noise','quiet'),fact('diet','food.diet','vegan'),fact('access','participation.accessibility','wheelchair'),fact('price','budget.maximum',{amount:20,operator:'LTE',currency:'CHF'}),fact('ban','atmosphere.character','lively','EXCLUDED'),date());
 const normalized=normalizeDescriptiveMoodPreferences('Gemütlich einkaufen.',output);
 assert.equal(normalized.facts[1].modality,'PREFERRED');
 assert.deepEqual(normalized.facts.filter(f=>f.id!=='mood'),output.facts.filter(f=>f.id!=='mood'));
});
test('beta model boundary applies generic mood policy before handing structured meaning to the librarian',()=>{
 const reference={now:'2026-12-05T17:16:38.329Z',timezone:'Europe/Zurich'};
 for(const [kind,goal,query] of [['food.drink','coffee','Morgen um 09:30 Uhr möchte ich in Basel in einem gemütlichen Café Kaffee trinken.'],['food.meal','dinner','Morgen in Basel gemütlich Abendessen.'],['experience.activity','overnight_stay','Morgen in Basel gemütlich übernachten.'],['experience.activity','shopping','Morgen in Basel gemütlich einkaufen.']]){
  const raw={meaning:{entities:[{id:'a1',kind:'ACTIVITY',label:'Besuch',members:[]}],facts:[fact('goal',kind,goal),fact('mood','atmosphere.character','cozy'),fact('place','location.destination','Basel')]}};
  const result=validateNuknukR12Search(raw,{query,reference});
  assert.equal(result.search.plan?.facts.find(f=>f.id==='mood').modality,'PREFERRED',JSON.stringify(result.search));
 }
});
test('beta primitive coverage: one leading start time is retained across all authored domains',()=>{
 for(const entry of OFFER_CATALOG){
  const output=baseMood();output.facts[0]=fact('goal','experience.activity',OFFER_CONCEPTS[entry.kind][0]);
  output.facts.push(fact('date','time.date',{date:'2026-12-06',operator:'EQ',timezone:'Europe/Zurich'}));
  const result=protectLeadingVisitClock(`Morgen um 14:30 Uhr möchte ich in Basel ${entry.label} erleben.`,output);
  assert.equal(result.facts.find(f=>f.key==='time.clock_start')?.value.time,'14:30',entry.kind);
 }
 for(const query of ['Morgen um 14 Uhr möchte ich fertig sein.','Morgen um 14 Uhr möchte ich nicht starten.','Morgen um 14 Uhr möchte ich vielleicht essen oder schwimmen.','Morgen um 14 Uhr möchte ich essen; um 17 Uhr folgt ein Termin.']){
  const output=baseMood();output.facts.push(date());assert.equal(protectLeadingVisitClock(query,output),output,query);
 }
});
const captured=JSON.parse(readFileSync(new URL('./fixtures/beta-r14-cross-domain-source.json',import.meta.url),'utf8'));
test('beta symbols: opaque unreferenced duplicate IDs never discard a goal, condition or time',()=>{
 const raw={facts:[fact('same','experience.activity','bowling'),fact('same','offer.area','indoor')],logic:null};
 const result=normalizeUnreferencedFactIds(raw);
 assert.equal(new Set(result.facts.map(f=>f.id)).size,2);
 assert.deepEqual(result.facts.map(({id,...rest})=>rest),raw.facts.map(({id,...rest})=>rest));
 assert.deepEqual(normalizeUnreferencedFactIds({...raw,logic:{kind:'FACT',factId:'same'}}),{...raw,logic:{kind:'FACT',factId:'same'}},'referenced duplicates remain unresolved');
});
test('beta children: formal recovery preserves the literal child age and its person before admission',()=>{
 const row=captured.rows.find(r=>r.id==='children');
 const restored=validateNuknukR12Search(row.raw,row).search;
 assert.equal(restored.plan.facts.find(f=>f.key==='people.age').value.amount,4);
 const repair=captured.rows.find(r=>r.id==='children-repair');
 const result=validateNuknukR12Search(repair.raw,repair).search;
 assert.equal(result.requestState,'EXECUTABLE',JSON.stringify(result));
 const age=result.plan.facts.find(f=>f.key==='people.age');
 assert.equal(age.value.amount,4);assert.equal(age.modality,'CONTEXT');
 assert.ok(age.subjectIds.some(id=>result.plan.entities.some(e=>e.id===id&&e.kind==='PERSON')));
 assert.equal(result.plan.facts.find(f=>f.key==='time.clock_start').value.time,'14:00');
 assert.ok(result.plan.facts.some(f=>f.key==='offer.area'&&f.value.text==='indoor'&&f.modality==='REQUIRED'));
});
test('beta real cross-domain handoffs keep the actual purpose and primitive constraints',()=>{
 for(const [id,key,value] of [['coworking','experience.activity','coworking'],['stay','experience.activity','overnight_stay'],['sport','people.experience','beginner']]){
  const row=captured.rows.find(r=>r.id===id),r=validateNuknukR12Search(row.raw,row).search;
  assert.equal(r.requestState,'EXECUTABLE',id+JSON.stringify(r));
  assert.ok(r.plan.facts.some(f=>f.key===key&&f.value.text===value),id);
  if(id==='coworking')assert.ok(r.plan.facts.some(f=>f.key==='offer.facility'&&f.value.text==='wifi'&&f.modality==='REQUIRED'));
 }
});
test('beta personal context: a beginner cannot inherit compatibility from an advanced-only course',()=>{
 const entry=OFFER_CATALOG.find(o=>o.kind==='BOULDERING');
 const advanced=venue(9000,entry),basic=venue(9001,entry);
 advanced.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers[0].properties.push(prop('sport.level','Fortgeschrittene'));
 basic.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers[0].properties.push(prop('sport.level','Alle Erfahrungsstufen'));
 const q=request([fact('goal','experience.activity','bouldering'),fact('person','people.experience','beginner','CONTEXT',[]),date()]);
 const r=search(q,[advanced,basic]);
 assert.ok(!r.ranked.some(c=>c.spotId===advanced.decisionProjection.spotId));
 assert.ok(r.ranked.some(c=>c.spotId===basic.decisionProjection.spotId));
});
test('beta evidence diagnostics distinguish present but unauthorized mood data from an absent value',()=>{
 const entry=OFFER_CATALOG.find(o=>o.kind==='SHOPPING'),b=venue(9200,entry);
 b.decisionProjection.facts.push(worldFact('context.atmosphere',[{atmosphere:'COZY',conditions:{days:[],dayparts:[],area:null,occasion:null,groupSize:null,ageContext:null,accompaniment:null,eventMode:null}}],{hardConstraintAuthorized:false,validityVerified:true,validFrom:null,validUntil:null}));
 const q=request([fact('goal','experience.activity','shopping'),fact('mood','atmosphere.character','cozy','PREFERRED',[]),date()]);
 const r=search(q,[b]);assert.equal(r.ranked.length,1);
 const mood=r.ranked[0].facts.find(f=>f.factId==='mood');
 assert.equal(mood.diagnosis,'SOURCE_NOT_AUTHORIZED');assert.ok(mood.evidenceHashes.length);
 assert.equal(mood.state,'UNKNOWN','explanation-only evidence is not silently promoted');
});
test('beta genuine R14 family/weather handoff keeps conditional areas and a shared family goal',()=>{
 const row=captured.rows.find(r=>r.id==='weather'),before=structuredClone(row.raw);
 const result=validateNuknukR12Search(row.raw,row).search;
 assert.equal(result.requestState,'EXECUTABLE',JSON.stringify(result));
 const p=result.plan;
 assert.equal(p.weatherConditions[0].state,'RAIN');assert.equal(p.weatherConditions[0].role,'CONDITIONAL');
 assert.ok(!p.facts.some(f=>f.id===p.weatherConditions[0].id),'condition and fact symbols have independent identities');
 assert.ok(p.facts.some(f=>f.key==='condition.children'&&f.modality==='REQUIRED'));
 assert.ok(p.facts.some(f=>f.key==='people.relationship'&&f.value.text==='adult_accompanied'));
 assert.equal(p.logic.kind,'ALL');assert.ok(p.logic.children.some(c=>c.kind==='IF'));
 assert.equal(p.facts.filter(f=>f.key==='offer.area').length,2);
 assert.deepEqual(row.raw,before,'captured source remains immutable');
});
test('beta Swiss primitives retain the explicit evening clock and per-person budget',()=>{
 const row=captured.rows.find(r=>r.id==='swiss'),result=validateNuknukR12Search(row.raw,row).search;
 assert.equal(result.requestState,'EXECUTABLE');
 assert.equal(result.plan.facts.find(f=>f.key==='time.clock_start').value.time,'20:00');
 assert.ok(result.plan.facts.some(f=>f.key==='budget.scope'&&f.value.scope==='PER_PERSON'&&f.modality==='CONTEXT'));
 assert.equal(result.plan.facts.find(f=>f.key==='budget.maximum').value.amount,30);
 const base=baseMood();base.facts.push(date());
 assert.equal(protectLeadingVisitClock('Mir wänd morn am halbi achti zobe öppis ässe.',base).facts.find(f=>f.key==='time.clock_start').value.time,'19:30');
});
test('beta participant totals distinguish an explicitly nested subgroup from the whole party',()=>{
 const entities=[{id:'all',kind:'GROUP',label:'Gesamtgruppe',members:['adults','child']},{id:'adults',kind:'GROUP',label:'Erwachsene',members:[]},{id:'child',kind:'PERSON',label:'Kind',members:[]}];
 const q=request([fact('goal','food.meal','meal','REQUIRED',[]),fact('allCount','people.count',{amount:3,operator:'EQ',unit:'PEOPLE'},'CONTEXT',['all']),fact('adultCount','people.count',{amount:2,operator:'EQ',unit:'PEOPLE'},'CONTEXT',['adults'])],{entities});
 assert.equal(librarianTotalParticipantCount(q.facts,q),3);
 const missing=request([q.raw.facts[0],q.raw.facts[2]],{entities});assert.equal(librarianTotalParticipantCount(missing.facts,missing),null,'a partial subgroup is not a full party');
});
test('beta default date: an undated accommodation request never silently becomes tomorrow',()=>{
 const row=captured.rows.find(r=>r.id==='stay-family'),result=validateNuknukR12Search(row.raw,row).search;
 const day=result.plan.facts.find(f=>f.key==='time.date');assert.equal(day.value.date,'2026-12-05');assert.equal(day.basis,'INFERRED');
 for(const source of ['Übermorgen möchte ich in Basel übernachten.','Mir wänd morn z Basel übernachte.','Tomorrow I want to stay in Basel.']){
  const raw={meaning:{facts:[fact('goal','experience.activity','overnight_stay','REQUIRED',[]),fact('day','time.date',{date:'2026-12-07',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[])]}};
  const r=validateNuknukR12Search(raw,{query:source,reference:row.reference}).search;
  assert.equal(r.plan.facts.find(f=>f.key==='time.date').value.date,'2026-12-07','explicit or ambiguous date cues are not silently overwritten');
 }
});
test('beta company context does not fabricate a mandatory empty capacity field for every provider',()=>{
 const reference={now:'2026-12-05T17:16:38.329Z',timezone:'Europe/Zurich'};
 const raw={meaning:{facts:[fact('goal','food.meal','dinner','REQUIRED',[]),fact('people','people.count',{amount:4,operator:'EQ',unit:'PEOPLE'},'REQUIRED',[])]}};
 const r=validateNuknukR12Search(raw,{query:'Wir sind vier Personen und möchten in Basel Abendessen.',reference}).search;
 assert.equal(r.plan.facts.find(f=>f.key==='people.count').modality,'CONTEXT');
 const shared=validateNuknukR12Search(raw,{query:'Wir brauchen einen Tisch für vier Personen in Basel zum Abendessen.',reference}).search;
 assert.equal(shared.plan.facts.find(f=>f.key==='people.count').modality,'REQUIRED','an explicitly shared resource still needs capacity evidence');
});
test('beta overnight schedules include only the previous weekday documented spill',()=>{
 const b=venue(9400,OFFER_CATALOG.find(o=>o.kind==='DANCING'));
 const o=b.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers[0];
 o.schedule=[{weekday:3,start:'22:00',end:'02:00'}];
 b.decisionProjection.facts.find(f=>f.key==='hours.regular').value=[{day:'WEDNESDAY',intervals:[{start:'22:00',end:'02:00'}]}];
 const at=time=>request([fact('goal','experience.activity',OFFER_CONCEPTS.DANCING[0]),date(),fact('clock','time.clock_start',{time,operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[])]);
 assert.equal(search(at('01:00'),[b]).ranked.length,1,'Wednesday service extends to Thursday 02:00');
 assert.equal(search(at('03:00'),[b]).ranked.length,0,'it does not extend beyond its documented end');
});
test('beta independent hotel amenities need public access evidence',()=>{
 const b=venue(9401,OFFER_CATALOG.find(o=>o.kind==='SAUNA'));
 b.decisionProjection.facts.find(f=>f.key==='classification.primary_category').value='STAY';
 b.decisionProjection.facts.find(f=>f.key==='classification.place_types').value=['HOTEL'];
 const o=b.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers[0];
 const q=request([fact('goal','experience.activity','sauna'),date()]);
 assert.equal(search(q,[b]).ranked.length,1,'documented external access can qualify');
 o.properties=[];
 assert.equal(search(q,[b]).ranked.length,0,'hotel opening hours alone are not public sauna admission');
 for(const audience of ['Hotelgäste','Für Hotelgäste','Hotelgäste; öffentlicher Tageszugang nicht belegt','Nur für Mitglieder','Ausschliesslich Gäste von Euler, Metropol und City Inn']){
  o.properties=[prop('participation.audience',audience)];
  assert.equal(search(q,[b]).ranked.length,0,audience);
 }
});
test('beta accommodation respects check-in while keeping next-day check-out separate',()=>{
 const b=venue(9402,OFFER_CATALOG.find(o=>o.kind==='OVERNIGHT_STAY'));
 const o=b.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers[0];
 o.properties.push(prop('stay.check_in','15:00'),prop('stay.check_out','11:00'));
 const at=time=>request([fact('goal','experience.activity','overnight_stay'),date(),fact('clock','time.clock_start',{time,operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[])]);
 assert.equal(search(at('14:00'),[b]).ranked.length,0,'early check-in is not invented');
 assert.equal(search(at('16:00'),[b]).ranked.length,1,'check-out does not close the check-in window');
});
test('beta independent named weekday and dog access retain their exact canonical roles',()=>{
 const raw={meaning:{facts:[fact('goal','food.meal','dinner','REQUIRED',[]),fact('day','time.date',{date:'2026-12-09',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[]),fact('dog','participation.permission','hounds_allowed','REQUIRED',[])]}};
 const result=validateNuknukR12Search(raw,{query:'Am Dienstag um 19:45 Uhr möchten wir in Basel zu Abend essen. Unser Hund muss mit ins Restaurant dürfen.',reference:{now:'2026-12-05T17:16:38.329Z',timezone:'Europe/Zurich'}}).search;
 assert.equal(result.plan.facts.find(f=>f.key==='time.date').value.date,'2026-12-08');
 assert.equal(result.plan.facts.find(f=>f.key==='participation.permission').value.text,'dogs_allowed');
});
test('beta source modalities distinguish independent visits from guided programmes and reservation obligations',()=>{
 const reference={now:'2026-12-05T17:16:38.329Z',timezone:'Europe/Zurich'};
 const raw={meaning:{facts:[fact('goal','offer.kind','MUSEUM','REQUIRED',[]),fact('format','participation.format','guided','REQUIRED',[]),fact('booking','participation.booking','spontaneous','NOT_REQUIRED',[])]}};
 const r=validateNuknukR12Search(raw,{query:'Ich möchte in Basel ein Museum besuchen, ohne Führung und ohne reservieren zu müssen.',reference}).search;
 assert.ok(r.plan.facts.some(f=>f.key==='participation.format'&&f.value.text==='self_guided'&&f.modality==='REQUIRED'));
 assert.ok(r.plan.facts.some(f=>f.key==='participation.booking'&&f.value.text==='spontaneous'&&f.modality==='REQUIRED'));
 const unchanged=validateNuknukR12Search(raw,{query:'Ich möchte in Basel ein Museum besuchen, wahlweise ohne Führung. Reservieren ist egal.',reference}).search;
 assert.equal(unchanged.plan.facts.find(f=>f.key==='participation.format').value.text,'guided','ambiguous source is not rewritten by this finite rule');
 const omitted=validateNuknukR12Search({meaning:{facts:[raw.meaning.facts[0]]}},{query:'Ich möchte in Basel ein Museum auf eigene Faust besuchen.',reference}).search;
 assert.ok(omitted.plan.facts.some(f=>f.key==='participation.format'&&f.value.text==='self_guided'&&f.modality==='REQUIRED'));
});
test('beta same-day weekday retains an explicitly future clock without moving the visit to tomorrow',()=>{
 const raw={meaning:{facts:[fact('goal','experience.activity','dancing','REQUIRED',[]),fact('day','time.date',{date:'2026-12-06',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[]),fact('clock','time.clock_start',{time:'23:30',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[])]}};
 const r=validateNuknukR12Search(raw,{query:'Am Samstag um 23:30 Uhr möchten wir in Basel tanzen gehen.',reference:{now:'2026-12-05T17:16:38.329Z',timezone:'Europe/Zurich'}}).search;
 assert.equal(r.plan.facts.find(f=>f.key==='time.date').value.date,'2026-12-05');
});
const independent=JSON.parse(readFileSync(new URL('./fixtures/beta-r14-independent-holdout.json',import.meta.url),'utf8'));
test('beta newly exposed R14 omissions retain art, arrival, Swiss weekday, child age and indoor scope',()=>{
 const get=id=>{const row=independent.rows.find(r=>r.id===id);return validateNuknukR12Search(row.raw,row).search.plan;};
 const swiss=get('holdout-swiss');
 assert.equal(swiss.facts.find(f=>f.key==='time.date').value.date,'2026-12-08');
 assert.equal(swiss.facts.find(f=>f.key==='time.clock_start').value.time,'14:00');
 assert.ok(swiss.facts.some(f=>f.key==='offer.area'&&f.value.text==='indoor'));
 assert.ok(swiss.facts.some(f=>f.key==='condition.children'&&f.value.text==='children_activity'));
 const age=swiss.facts.find(f=>f.key==='people.age');assert.equal(age.value.amount,5);
 assert.equal(swiss.entities.find(e=>e.id===age.subjectIds[0]).kind,'PERSON');
 assert.equal(get('holdout-stay').facts.find(f=>f.key==='time.clock_start').value.time,'16:00');
 const art=captured.rows.find(r=>r.id==='culture');
 const p=validateNuknukR12Search(art.raw,art).search.plan;
 assert.ok(p.facts.some(f=>f.key==='experience.theme'&&f.value.text==='Kunst'));
});
test('beta scoped service calendars do not require duplicate venue hours across authored kinds',()=>{
 for(const [i,entry]of OFFER_CATALOG.entries()){
  const b=venue(9600+i,entry),q=request([fact('goal','experience.activity',OFFER_CONCEPTS[entry.kind][0]),date()]);
  b.decisionProjection.facts=b.decisionProjection.facts.filter(f=>f.key!=='hours.regular');
  assert.equal(search(q,[b]).ranked.length,1,entry.kind+' has its own verified timetable');
  b.decisionProjection.facts.push(worldFact('hours.regular',[{day:'THURSDAY',intervals:[]}]));
  assert.equal(search(q,[b]).ranked.length,0,entry.kind+' cannot override an actual venue closure');
 }
});
test('beta broad art evidence stays on the declared exhibition, not a pharmacy museum or venue name',()=>{
 const b=venue(9700,OFFER_CATALOG.find(o=>o.kind==='SPECIAL_EXHIBITION'));
 const o=b.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers[0];
 const q=request([fact('goal','experience.activity','exhibition'),fact('theme','experience.theme','Kunst'),date()]);
 o.name='Wechselnde Ausstellungen zeitgenössischer Kunst';assert.equal(search(q,[b]).ranked.length,1);
 o.name='Historische Heilmittel und Pharmazie';assert.equal(search(q,[b]).ranked.length,0);
});
test('beta scoped calendars never erase explicitly unknown venue opening',()=>{
 const b=venue(9800,OFFER_CATALOG.find(o=>o.kind==='SHOPPING'));
 b.decisionProjection.facts=b.decisionProjection.facts.filter(f=>f.key!=='hours.regular');
 b.decisionProjection.facts.push(worldFact('hours.regular',null,{resolution:'UNKNOWN'}));
 b.decisionProjection.explicitUnknowns=[{key:'hours.regular',scope:'SPOT'}];
 assert.equal(search(request([fact('goal','experience.activity','shopping'),date()]),[b]).ranked.length,0);
});
test('beta external access uses a valid request family and scoped audience evidence',()=>{
 const row=independent.rows.find(r=>r.id==='holdout-wellness');
 const p=validateNuknukR12Search(row.raw,row).search.plan;
 assert.ok(p.facts.some(f=>f.key==='participation.permission'&&f.value.text==='public_access'));
 const b=venue(9801,OFFER_CATALOG.find(o=>o.kind==='SAUNA'));
 const o=b.decisionProjection.facts.find(f=>f.key==='experience.profile').value.offers[0];
 const q=request([fact('goal','experience.activity','sauna'),fact('access','participation.permission','public_access'),date()]);
 assert.equal(search(q,[b]).ranked.length,1);
 o.properties=[prop('participation.audience','Nur für Hotelgäste')];assert.equal(search(q,[b]).ranked.length,0);
 o.properties=[];assert.equal(search(q,[b]).ranked.length,0,'absence is not proof of external access');
});
test('beta fresh acceptance defects retain external access and indoor child scope in a valid handoff',()=>{
 for(const id of ['accept-sauna','accept-family']){
  const row=independent.rows.find(r=>r.id===id),r=validateNuknukR12Search(row.raw,row).search;
  assert.equal(r.requestState,'EXECUTABLE',id);
  if(id==='accept-sauna'){
   assert.equal(r.plan.facts.find(f=>f.key==='time.date').value.date,'2026-12-09');
   assert.ok(r.plan.facts.some(f=>f.key==='participation.permission'&&f.value.text==='public_access'));
  }else{
   assert.ok(r.plan.facts.some(f=>f.key==='offer.area'&&f.value.text==='indoor'&&f.modality==='REQUIRED'));
   assert.ok(r.plan.facts.some(f=>f.key==='condition.children'&&f.value.text==='children_activity'));
   assert.equal(r.plan.facts.find(f=>f.key==='people.age').value.amount,5);
  }
 }
});
