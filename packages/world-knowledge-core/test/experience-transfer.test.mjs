import test from 'node:test';
import assert from 'node:assert/strict';
import {experienceReuseSuggestions,reuseExperienceProperty,emptyExperienceProfile} from '../dist/index.js';
const known=value=>({knowledgeState:'KNOWN_VALUE',value});
const now='2026-10-14T12:00:00Z';
const profile=()=>({...emptyExperienceProfile('RESTAURANT'),offers:[{id:'dinner',kind:'DINNER',name:'Abendessen',areaIds:[],properties:[],prices:[],schedule:[],validFrom:null,validUntil:null}]});
test('existing cuisine and dishes are reusable without altering source answers',()=>{const answers={'offering.cuisines':known(['ITALIAN']),'offering.food_specialities':known(['PIZZA'])};const before=JSON.stringify(answers);const s=experienceReuseSuggestions(answers,now);assert.equal(s.length,2);assert.equal(s[0].property.value,'Italienisch');assert.equal(JSON.stringify(answers),before);});
test('unknown, malformed and expired source values are not suggested',()=>{const s=experienceReuseSuggestions({'offering.cuisines':{knowledgeState:'UNKNOWN',value:null},'amenity.features':known(['NOT_REAL']),'offering.food_specialities':{...known(['PIZZA']),validUntil:'2026-10-13'}},now);assert.deepEqual(s,[]);});
test('food reuse requires an actual compatible offer',()=>{const s=experienceReuseSuggestions({'offering.cuisines':known(['ITALIAN'])},now)[0];assert.throws(()=>reuseExperienceProperty(profile(),s,{scope:'SPOT',id:null}),/scope_invalid/);assert.throws(()=>reuseExperienceProperty(profile(),s,{scope:'OFFER',id:'missing'}),/target_invalid/);const next=reuseExperienceProperty(profile(),s,{scope:'OFFER',id:'dinner'});assert.equal(next.reviewed,false);assert.equal(next.properties.length,0);assert.equal(next.offers[0].properties[0].value,'Italienisch');});
test('reuse appends without overwriting and repeating it is idempotent',()=>{const s=experienceReuseSuggestions({'offering.cuisines':known(['ITALIAN'])},now)[0];const original=profile();const once=reuseExperienceProperty(original,s,{scope:'OFFER',id:'dinner'});const twice=reuseExperienceProperty(once,s,{scope:'OFFER',id:'dinner'});assert.deepEqual(once,twice);assert.equal(original.offers[0].properties.length,0);});
test('source validity is retained and boolean absence is not inferred from a missing amenity',()=>{const s=experienceReuseSuggestions({'amenity.features':{...known(['TOILET']),validFrom:'2026-10-01',validUntil:'2026-11-01'}},now);assert.equal(s.length,1);assert.equal(s[0].property.value,true);assert.equal(s[0].property.conditions.validUntil,'2026-11-01');assert.ok(!s.some(x=>x.property.key==='amenity.parking'));});

const commonConditions=()=>({dayparts:[],days:[],area:null,occasion:null,groupSize:null,ageContext:null,accompaniment:null,eventMode:null});
const commonPrice=(patch={})=>({purposes:['MEAL'],allOfferingsCovered:true,currency:'CHF',min:12.75,max:18.5,basis:'PER_PERSON',minimumAge:null,maximumAge:null,mandatoryFeesIncluded:false,conditions:commonConditions(),...patch});

test('common copy retains schedule intervals, price range, fees, ages, basis and representable conditions',async()=>{
 const {commonOfferValues,parseExperienceProfile}=await import('../dist/index.js');
 const answers={'hours.regular':known([{day:'MONDAY',intervals:[{start:'09:00',end:'12:00'},{start:'14:00',end:'18:00'}]},{day:'TUESDAY',intervals:[]}]),'operation.price_options':known([commonPrice({basis:'PER_PERSON_PER_NIGHT',purposes:['OVERNIGHT'],minimumAge:6,maximumAge:12,conditions:{...commonConditions(),days:['FRIDAY'],dayparts:['EVENING']}})])};
 const before=JSON.stringify(answers),result=commonOfferValues(answers,now);
 assert.deepEqual(result.schedule,[{weekday:1,start:'09:00',end:'12:00'},{weekday:1,start:'14:00',end:'18:00'}]);
 const p=result.prices[0].price;
 assert.deepEqual(p,{label:'Übernachtung',includes:'Übernachtung',currency:'CHF',min:12.75,max:18.5,basis:'PER_PERSON_NIGHT',minimumAge:6,maximumAge:12,mandatoryFeesIncluded:false,conditions:{weekdays:[5],dayparts:['EVENING'],event:null,validFrom:null,validUntil:null}});
 assert.equal(parseExperienceProfile({...profile(),reviewed:true,offers:[{...profile().offers[0],prices:[p],schedule:result.schedule}]}).offers[0].prices[0].basis,'PER_PERSON_NIGHT');
 assert.equal(JSON.stringify(answers),before);
 result.prices[0].price.conditions.weekdays.push(7);assert.equal(JSON.stringify(answers),before);
});

test('common copy rejects unknown, held, invalid, future and expired facts instead of inventing defaults',async()=>{
 const {commonOfferValues}=await import('../dist/index.js');
 for(const value of [{knowledgeState:'UNKNOWN',value:null},{...known([commonPrice()]),visibility:'SHADOW_HELD'},{...known([commonPrice()]),validUntil:'2026-10-13'},{...known([commonPrice()]),validFrom:'2026-10-15'},known([{not:'a price'}])])assert.deepEqual(commonOfferValues({'operation.price_options':value},now).prices,[]);
 assert.deepEqual(commonOfferValues({'hours.regular':known('not a schedule')},now).schedule,[]);
 assert.deepEqual(commonOfferValues({'hours.regular':{...known([{day:'MONDAY',intervals:[{start:'09:00',end:'18:00'}]}]),validUntil:'2026-10-20'}},now).schedule,[]);
 assert.deepEqual(commonOfferValues({'operation.price_options':known([commonPrice()])},'invalid').prices,[]);
});

test('prices with non-representable scope or conditions remain visible but cannot be copied silently',async()=>{
 const {commonOfferValues}=await import('../dist/index.js');
 for(const patch of [{allOfferingsCovered:false},...Object.entries({area:'Terrasse',occasion:'Ferien',groupSize:{min:2,max:4},ageContext:'CHILDREN',accompaniment:'ADULT',eventMode:'EVENT'}).map(([key,value])=>({conditions:{...commonConditions(),[key]:value}}))]){
  const result=commonOfferValues({'operation.price_options':known([commonPrice(patch)])},now);
  assert.equal(result.prices.length,1);assert.equal(result.prices[0].price,null);assert.ok(result.prices[0].unavailableReason);
 }
 const bounded=commonOfferValues({'operation.price_options':{...known([commonPrice()]),validUntil:'2026-10-20T10:00:00Z'}},now);
 assert.equal(bounded.prices[0].price,null,'a timestamp must not silently become a broader calendar date');
 const dateOnly=commonOfferValues({'operation.price_options':{...known([commonPrice()]),validFrom:'2026-10-01',validUntil:'2026-10-20'}},now);
 assert.equal(dateOnly.prices[0].price.conditions.validUntil,'2026-10-20');
});
