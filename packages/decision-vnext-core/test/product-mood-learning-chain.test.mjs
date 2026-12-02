import test from 'node:test';
import assert from 'node:assert/strict';
import { contentHash } from '../dist/canonical.js';
import { createDecisionProductRpcEvaluationProvider } from '../dist/product-decision-production-adapter.js';
import { buildDecisionProductExecution } from '../dist/product-decision.js';
import { communityMoodEvidence, communityTasteEvidence } from '../dist/product-community-moods.js';
import { binding, profile, offer, area, prop, meal, fact, request as meaningFor, authority, worldFact } from './librarian-matching-fixtures.mjs';

const hash=contentHash;
const actor={userId:'11111111-1111-4111-a111-111111111111',subjectBindingHash:hash('subject'),authenticationContextHash:hash('auth'),sessionBindingHash:hash('session'),sessionId:'22222222-2222-4222-a222-222222222222'};
const identity={releaseHash:hash('release'),artifactHash:hash('artifact'),sourceSetHash:hash('source'),controlGeneration:1};
const consent={contractVersion:'backyrd.user-intelligence.consent-envelope@1.0',purpose:'PERSONALIZED_RECOMMENDATIONS',state:'GRANTED',consentVersion:'v1',policyVersion:'v1',uxVersion:'v1',effectiveAt:'2026-10-01T00:00:00.000Z',captureContext:'ONBOARDING',allowedProcessing:['PERSONALIZATION_EVIDENCE','TRANSPARENCY','EXPORT','ERASURE'],lifecycleEffect:'ALLOW'};
const place=(n,extras=[])=>binding(n,profile([offer()],[area('inside',[prop('atmosphere.character','gemütlich')])]),extras);
const id=n=>place(n).decisionProjection.spotId;
const mood=(n,conceptKey='mood.cozy',communityScore=0.8,extra={})=>({spotId:id(n),conceptKey,communityScore,conceptContributors:4,eligibleContributors:5,rebuiltAt:'2026-10-14T07:00:00.000Z',...extra});
const taste=(concept='vibe.cozy',scope={kind:'GLOBAL',key:'global'},extra={})=>({nodeKey:hash({concept,scope}),concept,scope,affinity:0.8,confidence:0.8,knowledgeState:'POSITIVE',polarity:'POSITIVE',...extra});
async function run({facts=[meal()],catalog=[place(1),place(2)],moods=[],nodes=[],directSpot=[],granted=true,logic,vocabulary}={}){
 const meaning=meaningFor(facts,logic?{logic}:{});
 const request={contractVersion:'backyrd.decision-vnext.product-request@1.0',requestId:'new-case',idempotencyKey:'new-case',naturalLanguage:meaning.source.sourceText,explicit:{targetCity:'Basel'},alternativeRequested:false,previouslyPresentedCandidateIds:[],rejectedCandidateIds:[]};
 const rpc={async rpc(name,parameters){
  assert.equal(name,'backyrd_decision_vnext_product_context_v8');
  assert.equal(parameters.p_auth_user_id,actor.userId);
  assert.equal(parameters.p_include_events,false);
  assert.equal(JSON.stringify(parameters).includes(request.naturalLanguage),false);
  return {error:null,data:{contractVersion:'backyrd.decision-vnext.product-runtime-context@1.0',authorizedCity:'Basel',serverTime:authority.now,worldSnapshots:catalog,communityMoods:moods,communityMoodVocabulary:vocabulary,status:granted?'ACTIVE':'NO_CONSENT',consent:granted?consent:null,snapshot:granted?{snapshotId:'profile',snapshotHash:hash('profile'),nodes,directSpot}:null}};
 }};
 const evaluated=await createDecisionProductRpcEvaluationProvider(rpc,{meaningRequired:true}).evaluate({request,meaning,actor,identity,signal:new AbortController().signal});
 const execution=buildDecisionProductExecution({request,...evaluated,actor});
 return { ...evaluated, execution, response:execution.response, assessment:n=>evaluated.evaluation.candidates.find(c=>c.candidateId===id(n)) };
}
const cozy=()=>fact('mood','atmosphere.character','gemütlich','PREFERRED',[]);

test('community description improves equal candidates for an explicit mood, even without personal consent',async()=>{
 const baseline=await run({facts:[meal(),cozy()],granted:false});
 const target=baseline.response.candidates.at(-1).spotId;
 const n=target===id(1)?1:2;
 const result=await run({facts:[meal(),cozy()],moods:[mood(n)],granted:false});
 assert.equal(result.response.primaryCandidateId,target);
 assert.equal(result.projection.status,'NEUTRAL');
 assert.equal(result.execution.learningEvents.length,0);
 assert.equal(result.assessment(n).communityMood.fit,0.8);
 assert.deepEqual(result.assessment(n).confirmedHardConstraints,baseline.assessment(n).confirmedHardConstraints);
 assert.match(result.response.candidates[0].reasons.map(r=>r.statement).join(' '),/Gäste beschreiben/);
});
test('unrelated community moods are neutral without a mood wish or learned preference',async()=>{
 const a=await run(),b=await run({moods:[mood(1)]});
 assert.deepEqual(b.response.candidates.map(c=>c.spotId),a.response.candidates.map(c=>c.spotId));
 assert.equal(b.assessment(1).communityMood,undefined);
});
test('weak, invalid, future and duplicate community data degrade neutrally',async()=>{
 for(const moods of [[mood(1,'mood.cozy',1,{eligibleContributors:2})],[mood(1,'mood.cozy',1,{communityScore:1.5})],[mood(1,'mood.cozy',1,{rebuiltAt:'2027-01-01T00:00:00Z'})],[mood(1),mood(1)]]){
  const r=await run({facts:[meal(),cozy()],moods});
  assert.equal(r.assessment(1).communityMood,undefined);
  assert.ok(r.assessment(1).limitations.includes('COMMUNITY_MOOD_EVIDENCE_UNAVAILABLE'));
 }
});
test('loud does not silently become lively, and branches do not leak preferences',async()=>{
 const r=await run({facts:[meal(),fact('noise','atmosphere.noise','laut','PREFERRED',[])],moods:[mood(1,'mood.lively')]});
 assert.equal(r.assessment(1).communityMood,undefined);
 assert.deepEqual(communityTasteEvidence(id(1),communityMoodEvidence([mood(1,'mood.loud')],authority.now)).concepts,[]);
});
test('community evidence cannot repair a missing mandatory dish or opening time',async()=>{
 const facts=[meal(),cozy(),fact('dish','food.dish','Pizza')];
 const r=await run({facts,moods:[mood(1)]});
 assert.notEqual(r.assessment(1).tier,'ELIGIBLE_CONFIRMED');
 assert.equal(r.response.primaryCandidateId,null);
});
test('current favorite is used only with personal consent and does not change eligibility',async()=>{
 const baseline=await run();const last=baseline.response.candidates.at(-1).spotId;
 const relationship={relationshipId:'favorite',spotId:last,state:'SAVED',confidence:0.7};
 const active=await run({directSpot:[relationship]});
 assert.equal(active.response.primaryCandidateId,last);
 const withdrawn=await run({directSpot:[relationship],granted:false});
 assert.equal(withdrawn.response.primaryCandidateId,baseline.response.primaryCandidateId);
});
test('unknown personal hypotheses cannot become a ranking preference',async()=>{
 const r=await run({nodes:[taste('vibe.cozy',{kind:'GLOBAL',key:'global'},{knowledgeState:'UNKNOWN'})]});
 assert.equal(r.projection.taste.length,0);
 assert.equal(r.projection.status,'NEUTRAL');
});
test('community descriptions can match learned taste without teaching that taste',async()=>{
 const r=await run({nodes:[taste()],moods:[mood(1)]});
 assert.equal(r.response.primaryCandidateId,id(1));
 assert.equal(r.assessment(1).userTasteMatches[0].conceptId,'vibe.cozy');
 assert.equal(r.assessment(2).userTasteMatches.length,0);
 assert.equal(r.assessment(1).userIntelligenceAffectsEligibility,false);
});
test('place type and time scopes use the canonical learning keys and stay contextual',async()=>{
 const nodes=[taste('place_type.restaurant',{kind:'PLACE_TYPE',key:'restaurant'}),taste('place_type.restaurant',{kind:'CONTEXT',key:'time.evening'},{affinity:-0.7})];
 const daytime=await run({nodes});
 assert.equal(daytime.assessment(1).userTasteMatches.length,1);
 assert.ok(daytime.assessment(1).userTasteMatches[0].affinity>0);
 const evening=await run({nodes,facts:[meal(),fact('phase','time.day_phase',{phase:'EVENING',timezone:'Europe/Zurich'},'REQUIRED',[])]});
 assert.equal(evening.assessment(1).userTasteMatches.length,1);
 assert.ok(evening.assessment(1).userTasteMatches[0].affinity<0);
});
test('current explicit mood precedes an opposing learned taste preference',async()=>{
 const r=await run({facts:[meal(),cozy()],nodes:[taste('vibe.cozy',{kind:'GLOBAL',key:'global'},{affinity:-0.8})],moods:[mood(1)]});
 assert.equal(r.response.primaryCandidateId,id(1));
});

test('approved Swiss vocabulary works without a new model or guessed aliases',async()=>{
 const facts=[meal(),fact('mood','atmosphere.character','heimelig','PREFERRED',[])];
 const vocabulary=[{conceptKey:'mood.cozy',expression:'heimelig'}];
 const r=await run({facts,moods:[mood(1)],vocabulary});
 assert.equal(r.assessment(1).communityMood.fit,0.8);
 const removed=await run({facts,moods:[mood(1)],vocabulary:[]});
 assert.equal(removed.assessment(1).communityMood,undefined);
});
test('mood in an alternative cannot boost a different unselected plan',async()=>{
 const facts=[meal(),cozy(),fact('quiet','atmosphere.character','ruhig','PREFERRED',[])];
 const logic={kind:'ALL',children:[{kind:'FACT',factId:'meal'},{kind:'ANY',strength:'PREFERRED',children:[{kind:'FACT',factId:'mood'},{kind:'FACT',factId:'quiet'}]}]};
 const r=await run({facts,logic,moods:[mood(1)]});
 assert.equal(r.assessment(1).communityMood,undefined);
});
test('excluded and explicitly unnecessary moods do not produce a positive match',async()=>{
 for(const modality of ['EXCLUDED','NOT_REQUIRED']){
  const r=await run({facts:[meal(),fact('mood','atmosphere.character','gemütlich',modality,[])],moods:[mood(1)]});
  assert.equal(r.assessment(1).communityMood,undefined);
 }
});
test('a favorite cannot promote an incompatible venue above a suitable one',async()=>{
 const incompatible=binding(3,profile([],[],'MUSEUM'));
 const r=await run({catalog:[place(1),incompatible],directSpot:[{relationshipId:'favorite',spotId:id(3),state:'SAVED',confidence:1}]});
 assert.equal(r.response.primaryCandidateId,id(1));
 assert.notEqual(r.assessment(3).tier,'ELIGIBLE_CONFIRMED');
});

test('consented cold starts can collect their first evidence while ranking stays neutral',async()=>{
 const fresh=await run();
 assert.equal(fresh.projection.neutralReason,'COLD_START');
 assert.equal(fresh.projection.subjectBindingHash,actor.subjectBindingHash);
 assert.equal(fresh.response.personalization.state,'NEUTRAL');
 assert.equal(fresh.response.learning.mode,'CONSENT_BOUND_EVENTS');
 assert.equal(fresh.execution.learningEvents[0].eventType,'decision_requested');
 const declined=await run({granted:false});
 assert.equal(declined.response.learning.mode,'DISABLED_NEUTRAL');
 assert.equal(declined.execution.learningEvents.length,0);
});
