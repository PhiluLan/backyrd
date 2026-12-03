import test from 'node:test';
import assert from 'node:assert/strict';
import {fact,request,profile,offer,area,prop,binding,search,meal,date,evening,price,worldFact} from './librarian-matching-fixtures.mjs';
import {parseProductWorldResolverBinding} from '../dist/product-world-resolver-binding.js';
import {qualitativePriceEvidence} from '../dist/product-librarian-knowledge.js';
import {createLibrarianVisitWindow,librarianOfferAvailability} from '../dist/product-librarian-time.js';
import {exercise} from './librarian-active-route-fixtures.mjs';
import {prepareLibrarianRequest,LUNA_LIBRARIAN_CONTRACT_VERSION} from '../dist/product-luna-librarian.js';
const candidate=r=>[...r.ranked,...r.unresolved,...r.excluded][0];
const assessment=(r,id)=>candidate(r).facts.find(f=>f.factId===id);
const optional=()=>fact('booking','participation.booking','spontaneous','REQUIRED',[]);
const rule=mode=>worldFact('rule.reservation',{mode,minimumPartySize:null,days:[],fromTime:null,toTime:null});
const p=properties=>profile([offer('dinner','DINNER',['inside'],properties)],[area('inside',[prop('atmosphere.character','gemütlich')])]);

test('founder-approved playground-with-daughter case preserves seven relevant results across the three recorded meanings',async()=>{
 const {readFileSync}=await import('node:fs');
 const {contentHash}=await import('../dist/canonical.js');
 const {prepareLibrarianRequest,LUNA_LIBRARIAN_CONTRACT_VERSION}=await import('../dist/product-luna-librarian.js');
 const {caseHash,...accepted}=JSON.parse(readFileSync(new URL('./fixtures/founder-approved-playground-daughter.json',import.meta.url),'utf8'));
 assert.equal(contentHash(accepted),caseHash);
 assert.equal(contentHash(accepted.catalog),accepted.provenance.selectedCatalogHash);
 assert.equal(accepted.approval.status,'ACCEPTED_FOR_RECOMMENDATION_RELEVANCE');
 assert.equal(accepted.split,'DEVELOPMENT_REGRESSION');
 assert.equal(accepted.uniqueRequestCount,1);assert.equal(accepted.runs.length,3);
 assert.equal(accepted.usage.automaticModelTraining,false);assert.equal(accepted.usage.productionUserTasteWrite,false);
 assert.ok(accepted.knownIssues.some(i=>i.id==='MISSING_PARTICIPANT_LINK_CAN_HIDE_AGE_NOTICE'&&i.status==='OPEN'));
 const expected=accepted.expectations.acceptedSpots.map(s=>s.spotId).sort();
 for(const run of accepted.runs){
  assert.equal(contentHash(run.output),run.rawOutputHash);
  const meaning=prepareLibrarianRequest({contractVersion:LUNA_LIBRARIAN_CONTRACT_VERSION,sourceText:accepted.query,reference:run.reference,output:run.output});
  // Preserve historical provenance while replaying against the current prompt contract.
  const {requestHash,...currentBody}=meaning;
  assert.equal(contentHash({...currentBody,configuration:run.configuration}),run.requestHash);
  assert.ok(!meaning.facts.some(f=>f.key==='people.age'),'no age may be invented from daughter');
  assert.ok(meaning.facts.some(f=>f.key==='people.relationship'&&f.modality==='CONTEXT'&&f.value.kind==='TEXT'&&f.value.text==='adult_accompanied'));
  const r=await exercise({text:accepted.query,meaning,catalog:accepted.catalog});
  assert.equal(r.status,200,run.runId);
  const ranked=r.body.candidates.filter(c=>c.rank!==null);
  assert.deepEqual(ranked.map(c=>c.spotId).sort(),expected,run.runId);
  assert.ok(ranked.every(c=>c.unknownHardConstraints.length===0&&c.failedHardConstraints.length===0));
  const elys=ranked.find(c=>/ELYS/.test(c.presentation.name));
  assert.ok(elys.reasons.some(r=>r.code==='librarian-age-requirement'&&r.statement.includes('ab 1 Jahr')),run.runId);
  // The absent age notice is not an approved target. Do not freeze an absent
  // warning or a universal spot order as desired behavior.
 }
});

test('optional booking understands the actual authoring enum and three languages without promising a free seat',()=>{
 for(const label of ['Empfohlen','RECOMMENDED','reservation recommended','réservation conseillée']){
  const result=search(request([meal(),optional()]),[binding(1000,p([prop('participation.booking',label)]))]);
  assert.equal(result.ranked.length,1,label);
  const evidence=assessment(result,'booking');
  assert.equal(evidence.reason,'BOOKING_RECOMMENDED_NOT_MANDATORY');
  assert.equal(evidence.domainEvidence[0].details.guaranteesFreePlace,false);
 }
});
test('the canonical reservation rule remains readable when a scoped experience profile exists',()=>{
 const b=binding(1001,p([]),[rule('RECOMMENDED')]);
 const result=search(request([meal(),optional()]),[b]);
 assert.equal(result.ranked.length,1);
 assert.ok(assessment(result,'booking').domainEvidence[0].sourceKeys.includes('rule.reservation'));
});
test('missing walk-in evidence asks once and confirmed walk-in can be ranked',async()=>{
 const text='Ich möchte Abendessen ohne Voranmeldung.';
 const base=request([meal(),optional()]);
 const forText=sourceText=>prepareLibrarianRequest({contractVersion:LUNA_LIBRARIAN_CONTRACT_VERSION,sourceText,reference:base.source.reference,output:base.raw});
 const q=forText(text);
 const unknown=binding(1090,p([]));
 const known=binding(1091,p([prop('participation.booking','Nicht erforderlich')]));
 const mandatory=binding(1092,p([prop('participation.booking','Erforderlich')]));
 const fallback=await exercise({text,meaning:q,catalog:[unknown,mandatory]});
 assert.equal(fallback.status,200);
 assert.equal(fallback.body.primaryCandidateId,null);
 assert.match(fallback.body.clarification,/Besuch mit Voranmeldung infrage/u);
 const incompatible=await exercise({text,meaning:q,catalog:[mandatory]});
 assert.equal(incompatible.body.primaryCandidateId,null);
 assert.equal(incompatible.body.clarification,undefined);
 const explicit=await exercise({text,meaning:q,catalog:[unknown,mandatory,known]});
 assert.equal(explicit.status,200);
 assert.ok(explicit.body.primaryCandidateId);
 assert.equal(explicit.body.clarification,undefined);
 const answeredText=text+' Rückfrage: '+fallback.body.clarification+' Antwort: Nein, ich möchte ohne Voranmeldung.';
 const answered=await exercise({text:answeredText,meaning:forText(answeredText),catalog:[unknown]});
 assert.equal(answered.status,200);
 assert.equal(answered.body.clarification,undefined);
});
test('optional drinks and a recommended tour cannot qualify a mandatory-booked meal',()=>{
 const data=profile([offer('dinner','DINNER',['inside'],[prop('participation.booking','Erforderlich')]),offer('drink','DRINKS',['inside'],[prop('participation.booking','Nicht erforderlich')]),offer('tour','GUIDED_TOUR',['inside'],[prop('participation.booking','Empfohlen')])]);
 const result=search(request([meal(),optional()]),[binding(1002,data)]);
 assert.equal(result.ranked.length,0);
 assert.equal(assessment(result,'booking').state,'FAILED');
 assert.deepEqual(assessment(result,'booking').offerIds,['dinner']);
});
test('specific offer rules override a venue default, but a same-scope conflict is not guessed away',()=>{
 const q=request([meal(),optional()]);
 assert.equal(search(q,[binding(1003,p([prop('participation.booking','Nicht erforderlich')]),[rule('REQUIRED')])]).ranked.length,1);
 const result=search(q,[binding(1004,p([prop('participation.booking','Erforderlich'),prop('participation.booking','Empfohlen')]))]);
 assert.equal(result.ranked.length,0);
 assert.equal(assessment(result,'booking').reason,'BOOKING_RULE_CONFLICT');
 assert.equal(assessment(result,'booking').diagnosis,'CONFLICTING_DATA');
});
test('an uninterpreted booking value and an absent rule have different diagnoses',()=>{
 const q=request([meal(),optional()]);
 assert.equal(assessment(search(q,[binding(1005,p([prop('participation.booking','Bitte nachfragen')]))]),'booking').diagnosis,'UNINTERPRETED_VALUE');
 assert.equal(assessment(search(q,[binding(1006,p([]))]),'booking').diagnosis,'MISSING_DATA');
});
test('group reservation conditions do not turn into unconditional admission',()=>{
 const extra=rule('REQUIRED');extra.value.minimumPartySize=8;
 const result=search(request([meal(),optional()]),[binding(1007,p([]),[extra])]);
 assert.equal(assessment(result,'booking').reason,'BOOKING_RULE_CONDITIONS_UNRESOLVED');
 assert.equal(result.ranked.length,0);
});
test('area atmosphere does not purchase or advertise an unrelated tour',async()=>{
 const data=profile([offer('drink','DRINKS'),{...offer('tour','GUIDED_TOUR'),name:'Führung'}],[area('inside',[prop('atmosphere.character','gemütlich')])],'BAR');
 const q=request([fact('bar','offer.kind','BAR'),fact('cozy','atmosphere.character','cozy')]);
 const b=binding(1008,data),result=search(q,[b]);
 assert.equal(result.ranked.length,1);
 assert.ok(!candidate(result).offerIds.includes('tour'));
 const response=await exercise({text:'Gemütliche Bar',meaning:q,catalog:[b]});
 assert.equal(response.status,200);
 assert.ok(!JSON.stringify(response.body.candidates[0].reasons).includes('Führung'));
});
test('typed cuisine and scoped meal meet in one witness, while a scoped unknown is respected',()=>{
 const extra=worldFact('offering.cuisines',['ITALIAN'],{hardConstraintAuthorized:true});
 const q=request([meal(),fact('cuisine','food.cuisine','italienisch','PREFERRED')]);
 assert.equal(assessment(search(q,[binding(1009,p([]),[extra])]),'cuisine').state,'MET');
 const required=search(request([meal(),fact('cuisine','food.cuisine','italienisch')]),[binding(1009,p([]),[extra])]);
 assert.equal(assessment(required,'cuisine').diagnosis,'SOURCE_NOT_AUTHORIZED');
 assert.equal(assessment(search(q,[binding(1010,p([prop('food.cuisine',null,{state:'UNKNOWN'})]),[extra])]),'cuisine').state,'UNKNOWN');
 const ambiguous=profile([offer('first','DINNER'),offer('second','LUNCH')]);
 assert.equal(assessment(search(q,[binding(1011,ambiguous,[extra])]),'cuisine').state,'UNKNOWN');
});
test('a missing evaluator is a software limitation before the venue is examined',()=>{
 const q=request([meal(),fact('wish','experience.occasion','romantisches Date')]);
 const result=search(q,[binding(1012,p([]))]);
 assert.equal(result.evaluationPlan.requirements.find(r=>r.factId==='wish').support,'UNSUPPORTED');
 assert.equal(assessment(result,'wish').diagnosis,'UNSUPPORTED_REQUIREMENT');
});
test('qualitative price requires an explicit product policy and never invents a CHF limit',()=>{
 const b=binding(1013,p([]),[worldFact('operation.price_level','MEDIUM')]);
 const world=parseProductWorldResolverBinding(b,'Basel');
 const f=request([fact('cheap','budget.qualitative','nicht zu teuer')]).facts[0];
 assert.equal(qualitativePriceEvidence(f,world,p([]),'CLARIFY')[0].reason,'QUALITATIVE_PRICE_POLICY_UNDEFINED');
 const evidence=qualitativePriceEvidence(f,world,p([]),'PRICE_LEVEL')[0];
 assert.equal(evidence.state,'MET');
 assert.equal(evidence.details.monetaryBudgetInferred,false);
 assert.equal(evidence.details.evidenceScope,'GASTRONOMY_VENUE_DEFAULT');
});
test('today evening cannot be satisfied by a kitchen that closed before the real request time',()=>{
 const b=binding(1014,p([]),[worldFact('hours.kitchen',[{day:'THURSDAY',intervals:[{start:'11:00',end:'19:00'}]}])]);
 const world=parseProductWorldResolverBinding(b,'Basel');
 const facts=request([date(),evening()]).facts;
 const visit=createLibrarianVisitWindow(facts,'Europe/Zurich','2026-10-15T18:07:00Z');
 assert.equal(visit.start,20*60+7);
 assert.equal(librarianOfferAvailability(p([]).offers[0],world,visit).state,'FAILED');
 const future=createLibrarianVisitWindow(facts,'Europe/Zurich','2026-10-14T18:07:00Z');
 assert.equal(librarianOfferAvailability(p([]).offers[0],world,future).state,'MET');
});
test('absent kitchen hours use the established venue-hours fallback',()=>{
 const b=binding(1015,p([]));
 const world=parseProductWorldResolverBinding(b,'Basel');
 const visit=createLibrarianVisitWindow(request([date(),evening()]).facts,'Europe/Zurich');
 assert.equal(librarianOfferAvailability(p([]).offers[0],world,visit).state,'MET');
});

test('music recorded only for a tour cannot describe an unrelated dinner',()=>{
 const data=profile([offer('dinner','DINNER'),offer('tour','GUIDED_TOUR',['inside'],[prop('atmosphere.music','Live Jazz')])]);
 const result=search(request([meal(),fact('music','atmosphere.music','Live Jazz')]),[binding(1016,data)]);
 assert.equal(result.ranked.length,0);
 assert.equal(assessment(result,'music').reason,'REQUIRED_DETAIL_NOT_PROVEN_FOR_SELECTED_OFFER');
});
test('a current kitchen closure leaves the drinks offer available',()=>{
 const closure=worldFact('state.current',{kind:'KITCHEN_CLOSED',scope:'VENUE'},{validityVerified:true,validFrom:null,validUntil:'2026-10-20T23:00:00Z'});
 const world=parseProductWorldResolverBinding(binding(1017,p([]),[closure]),'Basel');
 const visit=createLibrarianVisitWindow(request([date(),evening()]).facts,'Europe/Zurich');
 assert.equal(librarianOfferAvailability(offer(),world,visit).state,'FAILED');
 assert.equal(librarianOfferAvailability(offer('drink','DRINKS'),world,visit).state,'MET');
});

test('explicitly unresolved kitchen hours are not silently replaced by venue hours',()=>{
 const b=binding(1018,p([]),[worldFact('hours.kitchen',null,{resolution:'UNKNOWN'})]);
 b.decisionProjection.explicitUnknowns=[{key:'hours.kitchen',scope:'SPOT'}];
 const world=parseProductWorldResolverBinding(b,'Basel');
 const visit=createLibrarianVisitWindow(request([date(),evening()]).facts,'Europe/Zurich');
 assert.equal(librarianOfferAvailability(offer(),world,visit).reason,'KITCHEN_HOURS_EXPLICITLY_UNKNOWN');
 assert.equal(librarianOfferAvailability(offer('drink','DRINKS'),world,visit).state,'MET');
});

test('an explicit start time earlier today is not presented as a new future plan',()=>{
 const facts=request([date(),fact('start','time.clock_start',{time:'18:00',operator:'EQ',timezone:'Europe/Zurich'}),fact('end','time.clock_end',{time:'23:00',operator:'EQ',timezone:'Europe/Zurich'})]).facts;
 assert.equal(createLibrarianVisitWindow(facts,'Europe/Zurich','2026-10-15T18:07:00Z').expired,true);
});

const exactStart=(time='20:30')=>fact('start','time.clock_start',{time,operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[]);
const dinnerUntil=(end='22:00')=>profile([{...offer(),schedule:[{weekday:4,start:'18:00',end}]}]);
test('a start time without an end proves arrival availability, not service until midnight',()=>{
 const facts=request([date(),exactStart()]).facts;
 const visit=createLibrarianVisitWindow(facts,'Europe/Zurich');
 assert.deepEqual([visit.start,visit.end,visit.exact,visit.complete],[1230,1231,true,true]);
 assert.equal(search(request([meal(),date(),exactStart()]),[binding(1080,dinnerUntil())]).ranked[0]?.status,'CONFIRMED');
});
test('arrival at or after kitchen closing remains ineligible',()=>{
 for(const time of ['20:30','21:00']){
  const result=search(request([meal(),date(),exactStart(time)]),[binding(1081,dinnerUntil('20:30'))]);
  assert.equal(result.ranked.length,0);
  assert.ok(result.excluded.some(c=>c.failedFactIds.includes('start')));
 }
});
test('arrival inside an offer break is not rescued by venue opening',()=>{
 const data=dinnerUntil();data.offers[0].schedule=[{weekday:4,start:'18:00',end:'20:00'},{weekday:4,start:'21:00',end:'22:00'}];
 assert.equal(search(request([meal(),date(),exactStart()]),[binding(1082,data)]).ranked.length,0);
});
test('a requested end still requires the whole explicit visit interval',()=>{
 const end=fact('end','time.clock_end',{time:'22:30',operator:'EQ',timezone:'Europe/Zurich'},'REQUIRED',[]);
 const visit=createLibrarianVisitWindow(request([date(),exactStart(),end]).facts,'Europe/Zurich');
 assert.deepEqual([visit.start,visit.end],[1230,1350]);
 assert.equal(search(request([meal(),date(),exactStart(),end]),[binding(1083,dinnerUntil())]).ranked.length,0);
});
test('an explicit onsite duration cannot be silently reduced to arrival availability',()=>{
 const duration=fact('duration','time.duration',{amount:90,operator:'EQ',unit:'MINUTES',measurementScope:'VISIT',includes:['ACTIVITY']},'REQUIRED',[]);
 const visit=createLibrarianVisitWindow(request([date(),exactStart(),duration]).facts,'Europe/Zurich');
 assert.ok(visit.end-visit.start>=90);
 assert.equal(search(request([meal(),date(),exactStart(),duration]),[binding(1084,dinnerUntil('21:00'))]).ranked.length,0);
});
test('a flexible lower bound remains a search interval and a contradictory daypart stays unresolved',()=>{
 const lower={...exactStart('19:00'),value:{time:'19:00',operator:'GTE',timezone:'Europe/Zurich'}};
 const flexible=createLibrarianVisitWindow(request([date(),lower]).facts,'Europe/Zurich');
 assert.deepEqual([flexible.start,flexible.end,flexible.exact],[1140,1440,false]);
 const morning=fact('phase','time.day_phase',{phase:'MORNING',timezone:'Europe/Zurich'},'REQUIRED',[]);
 assert.equal(createLibrarianVisitWindow(request([date(),morning,exactStart()]).facts,'Europe/Zurich').complete,false);
});
test('an exact start just before midnight does not require an unrequested next-day visit',()=>{
 const data=profile([{...offer('drink','DRINKS',['inside'],[prop('food.drink','Bier')]),schedule:[{weekday:4,start:'18:00',end:'00:00'}]}]);
 const b=binding(1085,data);
 b.decisionProjection.facts.find(f=>f.key==='hours.regular').value=[{day:'THURSDAY',intervals:[{start:'18:00',end:'00:00'}]}];
 assert.equal(search(request([fact('drink','food.drink','Bier'),date(),exactStart('23:59')]),[b]).ranked[0]?.status,'CONFIRMED');
});
test('point arrival cannot bypass a separately proven kitchen closing or timezone mismatch',()=>{
 const kitchen=worldFact('hours.kitchen',[{day:'THURSDAY',intervals:[{start:'18:00',end:'20:00'}]}]);
 assert.equal(search(request([meal(),date(),exactStart()]),[binding(1086,dinnerUntil(),[kitchen])]).ranked.length,0);
 const wrongZone={...exactStart(),value:{time:'20:30',operator:'EQ',timezone:'UTC'}};
 assert.equal(createLibrarianVisitWindow(request([date(),wrongZone]).facts,'Europe/Zurich').complete,false);
});
test('conflicting exact starts and a stricter lower bound cannot move a point arrival',()=>{
 const other={...exactStart('21:00'),id:'other'};
 assert.equal(createLibrarianVisitWindow(request([date(),exactStart(),other]).facts,'Europe/Zurich').complete,false);
 const lower={...exactStart('21:00'),id:'lower',value:{time:'21:00',operator:'GTE',timezone:'Europe/Zurich'}};
 assert.equal(createLibrarianVisitWindow(request([date(),exactStart(),lower]).facts,'Europe/Zurich').complete,false);
});
test('a lone start earlier today remains expired after narrowing to arrival',()=>{
 assert.equal(createLibrarianVisitWindow(request([date(),exactStart()]).facts,'Europe/Zurich','2026-10-15T18:31:00Z').expired,true);
});

test('a reservation wish for the party applies to its meal, not a nonexistent group offer',()=>{
 const f={...optional(),subjectIds:['g1']};
 const result=search(request([meal(),f]),[binding(1019,p([prop('participation.booking','Empfohlen')]))]);
 assert.equal(result.ranked.length,1);
 assert.deepEqual(assessment(result,'booking').offerIds,['dinner']);
});

test('missing offer hours inherit venue hours with traceable provenance',()=>{
 const data=profile([{...offer(),schedule:[]}]);
 const world=parseProductWorldResolverBinding(binding(1021,data),'Basel');
 const visit=createLibrarianVisitWindow(request([date(),evening()]).facts,'Europe/Zurich');
 const result=librarianOfferAvailability(data.offers[0],world,visit);
 assert.equal(result.state,'MET');
 assert.equal(result.reason,'OFFER_HOURS_INHERITED_FROM_VENUE');
 assert.ok(world.operationalRules.filter(r=>r.key==='hours.regular').every(r=>result.hashes.includes(r.entryHash)));
});
test('an explicit offer calendar does not inherit an unlisted weekday',()=>{
 const data=profile([{...offer(),schedule:[{weekday:3,start:'11:00',end:'23:00'}]}]);
 const world=parseProductWorldResolverBinding(binding(1022,data),'Basel');
 const result=librarianOfferAvailability(data.offers[0],world,createLibrarianVisitWindow(request([date(),evening()]).facts,'Europe/Zurich'));
 assert.equal(result.state,'UNKNOWN');
 assert.equal(result.reason,'OFFER_WEEKDAY_UNKNOWN');
});
test('venue fallback cannot extend an explicit morning-only offer into the evening',()=>{
 const data=profile([{...offer(),schedule:[{weekday:4,start:'08:00',end:'10:00'}]}]);
 const world=parseProductWorldResolverBinding(binding(1023,data),'Basel');
 assert.equal(librarianOfferAvailability(data.offers[0],world,createLibrarianVisitWindow(request([date(),evening()]).facts,'Europe/Zurich')).state,'FAILED');
});
test('inherited hours cannot reopen a closed venue or replace unknown venue hours',()=>{
 const data=profile([{...offer(),schedule:[]}]);
 const b=binding(1024,data);
 const check=()=>librarianOfferAvailability(data.offers[0],parseProductWorldResolverBinding(b,'Basel'),createLibrarianVisitWindow(request([date(),evening()]).facts,'Europe/Zurich'));
 b.decisionProjection.facts=b.decisionProjection.facts.filter(f=>f.key!=='hours.regular');
 assert.equal(check().state,'UNKNOWN');
 b.decisionProjection.facts.push(worldFact('hours.regular',[{day:'THURSDAY',intervals:[]}]));
 assert.equal(check().state,'FAILED');
});
test('a linked indoor area uses venue hours when its activity has no calendar',()=>{
 const data=profile([{...offer('play','MOVEMENT_PLAY'),schedule:[]}],[area('inside')],'SPORT');
 const b=binding(1025,data);
 b.decisionProjection.facts=b.decisionProjection.facts.map(f=>f.key==='classification.place_types'?worldFact(f.key,['SPORTS_CENTRE']):f);
 const result=search(request([fact('play','experience.activity','Bewegungsspiel'),fact('inside','offer.area','indoor'),date()]),[b]);
 assert.equal(result.ranked.length,1);
 assert.deepEqual(result.ranked[0].areaIds,['inside']);
});
test('meal inheritance still respects a separate kitchen closure',()=>{
 const data=profile([{...offer(),schedule:[]}]);
 const b=binding(1026,data,[worldFact('hours.kitchen',[{day:'THURSDAY',intervals:[{start:'11:00',end:'16:00'}]}])]);
 const result=search(request([meal(),date(),evening()]),[b]);
 assert.equal(result.ranked.length,0);
 assert.ok(result.excluded[0].facts.some(f=>f.reason==='KITCHEN_CLOSED_AT_REQUESTED_TIME'));
});


test('child outings distinguish child menus from a documented family museum visit',()=>{
 const q=request([fact('children','condition.children','children_activity'),fact('inside','offer.area','indoor')]);
 const brunch=profile([offer('brunch','BRUNCH',['inside'],[prop('condition.children','Kinderangebote')])]);
 assert.equal(search(q,[binding(1100,brunch)]).ranked.length,0);
 brunch.offers[0].name='Kinderangebote';
 assert.equal(search(q,[binding(1100,brunch)]).ranked.length,0);
 const museum=profile([offer('exhibition','PERMANENT_EXHIBITION',['inside'],[prop('experience.activity','Ausstellung besuchen'),prop('participation.age_suitability','Alle Altersgruppen')])],[area('inside',[prop('atmosphere.character','familienfreundlich')])],'MUSEUM');
 const result=search(q,[binding(1101,museum)]);
 assert.equal(result.ranked.length,1);
 assert.deepEqual(candidate(result).facts.find(f=>f.factId==='children').offerIds,['exhibition']);
 const noAge=structuredClone(museum);noAge.offers[0].properties=noAge.offers[0].properties.filter(p=>p.key!=='participation.age_suitability');
 assert.equal(search(q,[binding(1102,noAge)]).ranked.length,0);
 const noFamily=structuredClone(museum);noFamily.areas[0].properties=[];
 assert.equal(search(q,[binding(1103,noFamily)]).ranked.length,1,'all ages needs no additional family label');
 const wrongArea=structuredClone(museum);wrongArea.areas[0].properties=[];wrongArea.areas.push(area('terrace',[prop('atmosphere.character','familienfreundlich')]));
 assert.equal(search(q,[binding(1104,wrongArea)]).ranked.length,1,'family atmosphere in another area is irrelevant to the offer age declaration');
 const adult=structuredClone(museum);adult.offers[0].properties.push(prop('participation.minimum_age',18));
 assert.equal(search(request([...q.raw.facts,fact('age','people.age',{amount:4,operator:'EQ',unit:'YEARS'},'CONTEXT',['p1'])]),[binding(1105,adult)]).ranked.length,0);
});
test('venue hours cannot erase structured recurring offer restrictions',()=>{
 const data=profile([{...offer('brunch','BRUNCH',['inside'],[prop('experience.activity','essen gehen',{conditions:{weekdays:[7],dayparts:['MORNING'],validFrom:null,validUntil:null,event:'Brunch'}})]),schedule:[]}]);
 const world=parseProductWorldResolverBinding(binding(1110,data),'Basel');
 const visit=createLibrarianVisitWindow(request([date()]).facts,'Europe/Zurich','2026-10-14T08:00:00Z');
 assert.equal(librarianOfferAvailability(data.offers[0],world,visit).state,'FAILED');
 assert.equal(librarianOfferAvailability(data.offers[0],world,visit).reason,'OFFER_ACTIVITY_OUTSIDE_CONDITIONS');
});
test('Basel region retains the real locality and does not erase a required exact destination',()=>{
 const q=request([fact('meal','food.meal','meal'),fact('inside','offer.area','indoor')]);
 const b=binding(1120,profile());b.decisionProjection.facts.find(f=>f.key==='location.locality').value='Muttenz';
 assert.equal(search(q,[b]).ranked.length,1);
 assert.throws(()=>parseProductWorldResolverBinding(b,'Basel'),/locality_invalid/);
 assert.equal(search(request([...q.raw.facts,fact('destination','location.destination','Basel')]),[b]).ranked.length,0);
 const unrelated=structuredClone(b);unrelated.decisionProjection.facts.find(f=>f.key==='location.locality').value='Zürich';
 assert.throws(()=>search(q,[unrelated]),/locality_invalid/);
});

test('SQL and runtime authorize the identical bounded region',async()=>{
 const {readFile}=await import('node:fs/promises');
 const {BASEL_DISCOVERY_LOCALITIES}=await import('../dist/product-librarian-geography.js');
 const sql=await readFile(new URL('../../../supabase/migrations/20261031090327_decision_regional_catalog_v1.sql',import.meta.url),'utf8');
 const declared=sql.match(/then array\[([^\]]+)\]::text\[\]/)[1].split(',').map(s=>s.slice(1,-1));
 assert.deepEqual(declared,BASEL_DISCOVERY_LOCALITIES);
});

test('an empty offer calendar inherits only within its documented activity daypart',()=>{
 const data=profile([{...offer('brunch','BRUNCH',['inside'],[prop('experience.activity','essen gehen',{conditions:{weekdays:[4],dayparts:['MORNING'],validFrom:null,validUntil:null,event:null}})]),schedule:[]}]);
 const world=parseProductWorldResolverBinding(binding(1111,data),'Basel');
 const visit=createLibrarianVisitWindow(request([date(),evening()]).facts,'Europe/Zurich','2026-10-14T08:00:00Z');
 assert.equal(librarianOfferAvailability(data.offers[0],world,visit).state,'FAILED');
});


test('an outdoor playground is read from its typed area or its explicit amenity, in one actual area',()=>{
 const q=request([fact('playground','offer.facility','playground'),fact('outside','offer.area','outdoor')]);
 const typed=profile([offer('play','MOVEMENT_PLAY',['playground'])],[{...area('playground'),kind:'PLAYGROUND'}],'OUTDOOR_NATURE');
 const result=search(q,[binding(1200,typed)]);assert.equal(result.ranked.length,1);assert.deepEqual(candidate(result).areaIds,['playground']);
 const amenity=profile([offer('play','MOVEMENT_PLAY',['garden'])],[{...area('garden',[prop('amenity.playground',true)]),kind:'OUTDOOR'}],'OUTDOOR_NATURE');
 assert.equal(search(q,[binding(1201,amenity)]).ranked.length,1);
 const absent=structuredClone(amenity);absent.areas[0].properties[0].value=false;assert.equal(search(q,[binding(1202,absent)]).ranked.length,0);
 const inside=structuredClone(typed);inside.areas[0].properties.push(prop('location.setting','drinnen'));inside.areas.push({...area('garden'),kind:'OUTDOOR'});inside.offers.push(offer('walk','WALK',['garden']));
 assert.equal(search(q,[binding(1203,inside)]).ranked.length,0,'outdoor elsewhere cannot relocate an indoor playground');
 const billiards=structuredClone(typed);billiards.offers[0].kind='OTHER';billiards.offers[0].name='Billard spielen';
 assert.equal(search(q,[binding(1204,billiards)]).ranked.length,0,'a legacy game-room area does not prove a playground');
 const unlocated=profile([offer('play','MOVEMENT_PLAY',['garden'])],[{...area('garden'),kind:'OUTDOOR'}],'OUTDOOR_NATURE');unlocated.properties.push(prop('offer.feature','Spielplatz'));
 assert.equal(search(q,[binding(1205,unlocated)]).ranked.length,0,'whole-venue facility presence does not locate it outdoors');
 const unknown=structuredClone(typed);unknown.areas[0].properties.push(prop('location.setting',null,{state:'UNKNOWN'}));
 assert.equal(search(q,[binding(1206,unknown)]).ranked.length,0);
});
test('a profile city is retrieval context while a genuinely required destination is retained',async()=>{
 const {librarianTargetCity}=await import('../dist/product-librarian-evaluator.js');
 const base={explicit:{targetCity:'Basel',targetCityRole:'SEARCH_CONTEXT'}};
 assert.equal(librarianTargetCity(base,request([fact('play','offer.facility','playground')])),'Basel');
 const elsewhere=request([fact('destination','location.destination','Zürich')]);
 assert.equal(librarianTargetCity(base,elsewhere),'Zurich');
 assert.throws(()=>librarianTargetCity({explicit:{targetCity:'Basel',targetCityRole:'REQUIRED_DESTINATION'}},elsewhere),/explicit_city_mismatch/);
 assert.throws(()=>librarianTargetCity({explicit:{targetCity:'Basel'}},elsewhere),/explicit_city_mismatch/);
});

test('a city-only retrieval cannot silently admit a neighboring locality',()=>{
 const b=binding(1210,profile());b.decisionProjection.facts.find(f=>f.key==='location.locality').value='Muttenz';
 assert.throws(()=>search(request([meal()]),[b],{authority:{city:'Basel',now:'2026-10-14T08:00:00Z',authorizedLocalities:['Basel']}}),/locality_invalid/);
 assert.throws(()=>search(request([meal()]),[binding(1211,profile())],{authority:{city:'Basel',now:'2026-10-14T08:00:00Z',authorizedLocalities:['Zürich']}}),/authority_region_invalid/);
});

test('known facility concepts share scoped evidence across model families without rewriting the request',async()=>{
 const {librarianFactPropertySourceKeys}=await import('../dist/product-librarian-language.js');
 for(const family of ['offer.kind','experience.activity','offer.facility','offer.feature']) for(const word of ['Spielplatz','playground']){
  const q=request([fact('play',family,word),fact('out','offer.area','outdoor')]);
  const original=JSON.stringify(q);
  const data=profile([offer('play','MOVEMENT_PLAY',['play'])],[{...area('play'),kind:'PLAYGROUND'}],'OUTDOOR_NATURE');
  const result=search(q,[binding(1300,data)]);
  assert.equal(result.ranked.length,1,`${family}: ${word}`);
  const evidence=assessment(result,'play');assert.equal(evidence.family,family);assert.equal(evidence.modality,'REQUIRED');assert.equal(evidence.state,'MET');
  assert.deepEqual(candidate(result).areaIds,['play']);assert.equal(JSON.stringify(q),original);
  assert.ok(librarianFactPropertySourceKeys(q.facts[0]).includes('amenity.playground'));
  assert.ok(result.evaluationPlan.requirements.find(r=>r.factId==='play').sourceKeys.includes('amenity.playground'));
  for(const [label,negative] of [
   ['indoor',{...data,areas:[{...data.areas[0],properties:[prop('location.setting','drinnen')]},{...area('garden'),kind:'OUTDOOR'}],offers:[...data.offers,offer('walk','WALK',['garden'])]}],
   ['billiards',{...data,offers:[{...data.offers[0],kind:'OTHER',name:'Billard spielen'}]}],
   ['unknown',{...data,areas:[{...data.areas[0],properties:[prop('location.setting',null,{state:'UNKNOWN'})]}]}],
   ['unlocated',{...data,areas:[{...area('garden'),kind:'OUTDOOR'}],properties:[prop('offer.feature','Spielplatz')],offers:[offer('play','MOVEMENT_PLAY',['garden'])]}],
  ]) assert.equal(search(q,[binding(1301,negative)]).ranked.length,0,`${family}: ${label}`);
 }
});
test('facility equivalence uses the canonical concept and explicit truth, not an open cross-family alias',()=>{
 const data=profile([offer('play','MOVEMENT_PLAY',['garden'])],[{...area('garden',[prop('amenity.playground',true)]),kind:'OUTDOOR'}],'OUTDOOR_NATURE');
 for(const key of ['offer.kind','experience.activity','offer.facility','offer.feature']){
  const q=request([fact('play',key,'Spielplatz'),fact('out','offer.area','outdoor')]);
  assert.equal(search(q,[binding(1302,data)]).ranked.length,1,key);
  for(const value of [false,null]){
   const absent=structuredClone(data);absent.areas[0].properties=[prop('amenity.playground',value,value===null?{state:'UNKNOWN'}:{})];
   assert.equal(search(q,[binding(1303,absent)]).ranked.length,0,`${key}: ${value}`);
  }
 }
 const toilet=structuredClone(data);toilet.areas[0].properties=[prop('amenity.toilet',true)];
 assert.equal(search(request([fact('wc','offer.kind','WC')]),[binding(1304,toilet)]).ranked.length,1);
 for(const value of ['Weinbar','Unbekanntes Spezialangebot'])
  assert.equal(search(request([fact('kind','offer.kind',value)]),[binding(1305,data)]).ranked.length,0,value);
});
test('the exact failed live Playground kind output reaches ranked presentation through the active product route',async()=>{
 const {readFileSync}=await import('node:fs');const {prepareLibrarianRequest,LUNA_LIBRARIAN_CONTRACT_VERSION}=await import('../dist/product-luna-librarian.js');
 const recorded=JSON.parse(readFileSync(new URL('./fixtures/playground-offer-kind-live.json',import.meta.url),'utf8'));
 const meaning=prepareLibrarianRequest({contractVersion:LUNA_LIBRARIAN_CONTRACT_VERSION,...recorded});
 assert.equal(meaning.facts[0].key,'offer.kind');assert.equal(meaning.facts[0].value.text,'Spielplatz');
 const data=profile([offer('play','MOVEMENT_PLAY',['play'])],[{...area('play'),kind:'PLAYGROUND'}],'OUTDOOR_NATURE');
 const result=await exercise({text:recorded.sourceText,meaning,catalog:[binding(1306,data)],explicit:{targetCity:'Basel',targetCityRole:'SEARCH_CONTEXT'}});
 assert.equal(result.status,200,JSON.stringify(result.diagnostics));
 const ranked=result.body.candidates.filter(c=>c.rank!==null);assert.equal(ranked.length,1,JSON.stringify(result.body));
 assert.deepEqual(ranked[0].unknownHardConstraints,[]);assert.deepEqual(ranked[0].failedHardConstraints,[]);
});

test('facility cross-family matching preserves exclusions, optional preferences and contradictory evidence',()=>{
 for(const family of ['offer.kind','experience.activity','offer.facility','offer.feature']){
  const data=profile([offer('dinner','DINNER',['garden'])],[{...area('garden',[prop('amenity.playground',true)]),kind:'OUTDOOR'}]);
  const noPlay=request([meal(),fact('play',family,'Spielplatz','EXCLUDED')]);
  assert.equal(search(noPlay,[binding(1310,data)]).ranked.length,0,family);
  const absent=structuredClone(data);absent.areas[0].properties=[prop('amenity.playground',false)];
  const excluded=search(noPlay,[binding(1311,absent)]);assert.equal(excluded.ranked.length,1,family);
  assert.equal(assessment(excluded,'play').modality,'EXCLUDED');
  const preferred=search(request([meal(),fact('play',family,'Spielplatz','PREFERRED')]),[binding(1312,absent)]);
  assert.equal(preferred.ranked.length,1,family);assert.equal(assessment(preferred,'play').modality,'PREFERRED');
  const conflict=profile([offer('play','MOVEMENT_PLAY',['play'])],[{...area('play',[prop('amenity.playground',false)]),kind:'PLAYGROUND'}],'OUTDOOR_NATURE');
  assert.equal(search(request([fact('play',family,'Spielplatz')]),[binding(1313,conflict)]).ranked.length,0,family);
 }
});
