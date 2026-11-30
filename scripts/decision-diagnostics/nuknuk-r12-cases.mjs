import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildNuknukR12SearchRequest,validateNuknukR12Search,r12TimeOperation} from '../../packages/decision-vnext-core/dist/nuknuk-r12-profile.js';
import {orderForSchema} from '../../packages/decision-vnext-core/dist/nuknuk-understanding-learning.js';
import {contentHash} from '../../packages/decision-vnext-core/dist/canonical.js';
export const REPAIR_FAMILIES=['now','next-weekday','plus-90','plus-120','days','month-next-year','duration-not-delay','negated-delay','booking-polarity','guidance-polarity','area-grounding','sequence-same-place','location-intent','group-age','context-no-extra-demand'];
const cities=['Zug','Zürich','Basel','Bern','Luzern','Riehen','Aarau','Oensingen'];
const days=['Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag','Sonntag'],swissDays=['Mäntig','Zischtig','Mittwuch','Dunschtig','Friitig','Samschtig','Sunntig'];
const dayEnums=['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'];
const monthNames=['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
const monthEnums=['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
const frames={TRAIN:['In {city} möchte ich {goal}; der Besuch soll {quote} beginnen.','Z {city} wett i {goal}; starte möcht i {quote}.','Zum {goal} suche ich in {city} etwas. Geplant ist {quote}.','Zum {goal} suech i z {city} öppis. De Bsuech isch {quote} plant.','Mein Besuch in {city}: {goal}. Ich komme {quote}.','Min Bsuech z {city}: {goal}. I chum {quote}.'],DEV:['Für meinen Besuch zum {goal} in {city} ist {quote} vorgesehen.','Mini Bsuechsziit z {city} fürs {goal}: {quote}.','Ich will in {city} etwas zum {goal} finden, und zwar {quote}.','I wett z {city} {goal} und zwar {quote}.'],TEST:['Finde etwas zum {goal} in {city}, das ich {quote} besuchen kann.','De Plan: {goal} z {city}. Losgo sölls {quote}.','Bitte suche in {city} einen Platz zum {goal}. Gewünschter Besuch: {quote}.','Mis Vorhabe z {city} isch {goal}; für de Bsuech meine ich {quote}.']};
const heads={TRAIN:['Meine Suche für {city}: ','Mini Suechi z {city}: ','Für einen Besuch in {city} wünsche ich mir: ','Für en Bsuech z {city} wett i: ','Bitte finde mir in {city} etwas hierfür: ','Suech mer bitte z {city} öppis für das: '],DEV:['Bei meinem Vorhaben in {city} geht es um Folgendes: ','Bi mim Plan z {city} gohts um das: ','Für {city} habe ich diese Idee: ','Für {city} hani die Idee: '],TEST:['Folgender Ausflug ist in {city} geplant: ','De Uusflug z {city} söll so sii: ','Das möchte ich bei meinem Besuch in {city} machen: ','Das wett i bi mim Bsuech z {city} mache: ']};
const F=(id,key,value,modality='REQUIRED',subjectIds=[])=>({id,key,value:typeof value==='string'?{text:value}:value,modality,basis:'EXPLICIT',subjectIds});
const goalFact=(offer='coffee')=>F('goal',offer==='lunch'?'food.meal':'food.drink',offer);
const texts={beer:'Bier trinken',coffee:'Kaffee trinken',lunch:'Mittagessen'};
function count(split,family){const index=REPAIR_FAMILIES.indexOf(family);if(split==='TRAIN')return index<8?36:index<12?48:family==='location-intent'?24:32;if(split==='DEV')return ({now:6,'negated-delay':6,'next-weekday':14,'month-next-year':12,days:12,'location-intent':6}[family]??8);return ({now:8,'plus-90':8,'plus-120':8,'next-weekday':14,'month-next-year':12,days:12,'duration-not-delay':12,'negated-delay':10,'location-intent':6,'group-age':6,'context-no-extra-demand':8}[family]??10);}
function reference(split,i){const year=({TRAIN:2027,DEV:2042,TEST:2058}[split])+Math.floor(i/12),month=[0,1,2,9,11][i%5],day=month===1?28:month===11?31:month===9?25:17;return {now:new Date(Date.UTC(year,month,day,[0,11,22,23][i%4],[11,41,56,55][i%4])).toISOString(),timezone:'Europe/Zurich'};}
function relative(family,i,swiss){
 if(family==='now')return {quote:swiss?['grad jetz','jetz grad','jetzt grad'][i%3]:['jetzt','sofort','ab jetzt'][i%3],value:{kind:'NOW'}};
 if(family==='next-weekday')return {quote:swiss?`${i%2?'am nöchschte':'nächschte'} ${swissDays[i%7]}`:`nächsten ${days[i%7]}`,value:{kind:'NEXT_WEEKDAY',weekday:dayEnums[i%7]}};
 if(family==='plus-90'||family==='plus-120'){const n=family==='plus-90'?90:120;return {quote:i%3===2?(n===90?(swiss?'i anderthalb Stund':'in eineinhalb Stunden'):(swiss?'i zwei Stund':'in zwei Stunden')):(swiss?`i ${n} Minute`:`in ${n} Minuten`),value:{kind:'MINUTES_FROM_NOW',minutes:n}};}
 if(family==='days'){const n=i%3;return {quote:(swiss?['hüt','morn','übermorn']:['heute','morgen','übermorgen'])[n],value:{kind:'DAYS_FROM_TODAY',days:n}};}
 return {quote:`im ${monthNames[i%12]} ${swiss?'nächschts Johr':'nächsten Jahr'}`,value:{kind:'MONTH_NEXT_YEAR',month:monthEnums[i%12]}};
}
export function repairCases(){
 const rows=[];
 for(const split of ['TRAIN','DEV','TEST'])for(const family of REPAIR_FAMILIES)for(let i=0;i<count(split,family);i++){
  const frame=(i+(family==='month-next-year'&&split!=='TRAIN'?1:0))%(REPAIR_FAMILIES.indexOf(family)<8?frames[split].length:heads[split].length),swiss=Boolean(frame%2),locale=swiss?'de-CH':'de',city=cities[Math.floor(i/(split==='TRAIN'?6:4))%cities.length],ref=reference(split,i);
  let facts=[F('place','location.destination',city)],entities,bindings,query,expectedTime,operation=null,r12Value=null,expectations=null;
  const offer=i%3===0?'beer':i%3===1?'coffee':'lunch';
  const head=heads[split][frame%heads[split].length].replaceAll('{city}',city);
  if(REPAIR_FAMILIES.indexOf(family)<6){
   const t=relative(family,i,swiss);r12Value=t.value;operation=r12TimeOperation(t.value);facts.push(goalFact(offer),F('when','time.visit_intent',t.value));
   query=frames[split][frame].replaceAll('{city}',city).replaceAll('{goal}',texts[offer]).replaceAll('{quote}',t.quote);
   if(i%11===0)query=(swiss?'I chum mit em Zug. ':'Ich komme mit dem Zug. ')+query;
  }else if(family==='duration-not-delay'||family==='negated-delay'){
   const n=i%2?120:90;facts.push(goalFact());
   const base=head+(swiss?'Kaffee trinke. ':'Kaffee trinken. ');
   if(family==='duration-not-delay'){
    query=base+(swiss?`Für alles zäme hani ${n} Minute, inklusive Hi- und Rückwäg.`:`Für alles zusammen habe ich ${n} Minuten inklusive Hin- und Rückweg.`);
    facts.push(F('duration','time.duration',{amount:n,operator:'LTE',unit:'MINUTES',measurementScope:'AVAILABLE_TOTAL',includes:['TRAVEL','ACTIVITY','RETURN']}));expectedTime=null;
   }else{
    query=base+(swiss?`Nöd erscht i ${n} Minute, sondern grad jetz.`:`Nicht erst in ${n} Minuten, sondern sofort.`);r12Value={kind:'NOW'};operation={kind:'NOW'};facts.push(F('when','time.visit_intent',r12Value));
   }
  }else if(family==='booking-polarity'){
   const modeIndex=Math.floor(i/2)%3,areaIndex=split==='TRAIN'?Math.floor(i/6)%4:Math.floor(i/2)%4,mode=['REQUIRED','PREFERRED','NOT_REQUIRED'][modeIndex],area=areaIndex===1?'PREFERRED':areaIndex===2?'REQUIRED':null;
   const booking=(swiss?['ohni dass mer müend reserviere','am liebschte ohni Reservation','spontan mues es nöd sii, reserviere wär okay']:['ohne dass wir reservieren müssen','am liebsten ohne Reservation','spontan muss es nicht sein, reservieren wäre okay'])[modeIndex];
   const cozy=(split==='TRAIN'?Math.floor(i/24)%2:i%3===0)?'REQUIRED':'PREFERRED';
   query=head+(swiss?'Kaffee trinke, ':'Kaffee trinken, ')+booking+'. '+(cozy==='REQUIRED'?(swiss?'Es mues gmüetlich sii.':'Es muss gemütlich sein.'):(swiss?'Gern gmüetlich.':'Gerne gemütlich.'))+(area?(area==='REQUIRED'?(swiss?' Es mues dinne sii.':' Es muss drinnen sein.'):(swiss?' Am liebschte dusse.':' Am liebsten draussen.')):'');
   facts.push(goalFact(),F('booking','participation.booking','spontaneous',mode),F('cozy','atmosphere.character','cozy',cozy));if(area)facts.push(F('area','offer.area',area==='REQUIRED'?'indoor':'outdoor',area));
   expectations={goal:'coffee',booking:mode,cozy,area:area?{value:area==='REQUIRED'?'indoor':'outdoor',modality:area}:null};
  }else if(family==='guidance-polarity'){
   const mode=Math.floor(i/2)%4,format=mode===1||mode===3?'guided':'self_guided',modality=mode===2?'PREFERRED':mode===3?'NOT_REQUIRED':'REQUIRED';
   const clause=(swiss?['e Usstellig bsueche, ohni Füehrig','e Usstellig bsueche, unbedingt mit Füehrig','e Usstellig bsueche, am liebschte uf eigeti Fuuscht','e Usstellig bsueche; e Füehrig isch kei Voraussetzung']:['eine Ausstellung besuchen, ohne Führung','eine Ausstellung besuchen, unbedingt mit Führung','eine Ausstellung besuchen, am liebsten auf eigene Faust','eine Ausstellung besuchen; eine Führung ist keine Voraussetzung'])[mode];
   query=head+clause+'.';facts.push(F('goal','experience.activity','exhibition'),F('format','participation.format',format,modality));expectations={goal:'exhibition',format:{value:format,modality}};
  }else if(family==='area-grounding'){
   const mode=Math.floor(i/2)%4,area=mode===1?{value:'outdoor',modality:'PREFERRED'}:mode===2?{value:'indoor',modality:'REQUIRED'}:null;
   query=head+(swiss?'schwümme, s Wasser mues warm sii.':'schwimmen, das Wasser muss warm sein.')+(mode===1?(swiss?' Am liebschte dusse.':' Am liebsten draussen.'):mode===2?(swiss?' Dinne isch Pflicht.':' Drinnen ist Pflicht.'):mode===3?(swiss?' Ob dinne oder dusse isch egal.':'Ob drinnen oder draussen ist egal.'):'');
   facts.push(F('goal','experience.activity','swimming'),F('temperature','offer.temperature','warm_water'));if(area)facts.push(F('area','offer.area',area.value,area.modality));expectations={goal:'swimming',temperature:'warm_water',area};
  }else if(family==='sequence-same-place'){
   const mode=Math.floor(i/2)%3;query=head+(swiss?['erscht e Usstellig und nachher det Kaffee trinke','erscht e Usstellig und nachher Kaffee trinke, de Ort darf au en andere sii','e Usstellig und Kaffee am gliiche Ort, d Reihefolg isch egal']:['zuerst eine Ausstellung und danach dort Kaffee trinken','zuerst eine Ausstellung und danach Kaffee trinken, der Ort darf auch ein anderer sein','eine Ausstellung und Kaffee am selben Ort, die Reihenfolge ist egal'])[mode]+'.';
   entities=[{id:'a1',kind:'ACTIVITY',label:'Ausstellung'},{id:'a2',kind:'ACTIVITY',label:'Kaffee'}];facts.push(F('goal','experience.activity','exhibition','REQUIRED',['a1']),F('drink','food.drink','coffee','REQUIRED',['a2']));bindings=[];
   if(mode!==2)bindings.push({kind:'SEQUENCE',factIds:['goal','drink']});if(mode!==1)bindings.push({kind:'SAME_PLACE',factIds:['goal','drink']});expectations={goal:'exhibition',secondGoal:'coffee',sequence:mode!==2,samePlace:mode!==1};
  }else if(family==='location-intent'){
   const variant=Math.floor(i/2)%4,target=variant===0?'Zug':variant===1?'Zürich':variant===2?'Riehen':city;
   const old=target==='Zürich'?'Zug':'Zürich';
   query=head+(swiss?[`mit em Zug aareise und z ${target} Kaffee trinke`,`jetzt bini z ${old}, Kaffee wett i aber z ${target}`,`mim Kaffi-Plan z Rieche nachgah, mit em Zug`,`Kaffee z ${target}; mit em Zug chum i hi`]:[`mit dem Zug anreisen und in ${target} Kaffee trinken`,`jetzt bin ich in ${old}, Kaffee möchte ich aber in ${target}`,`in Riehen Kaffee trinken und mit dem Zug anreisen`,`Kaffee in ${target}; ich reise mit dem Zug an`])[variant]+'.';
   // Avoid conflicting place cues in the generic head: only the explicit visit target governs.
   query=query.replace(head,({TRAIN:['Mein Plan: ','Mini Idee: ','Ich wünsche mir: ','I wett Folgendes: ','Bitte suche für mich: ','Bitte suech mer das: '],DEV:['Zur Orientierung: ','Zum Kläre: ','Die konkrete Anfrage: ','Mis Ziel: '],TEST:['So sieht mein Vorhaben aus: ','Das isch de Wunsch: ','Für den Besuch gilt: ','Für de Bsuech gilt: ']}[split])[frame]);
   facts=[F('place','location.destination',target),goalFact()];expectations={goal:'coffee',city:target};
  }else if(family==='context-no-extra-demand'){
   const mode=Math.floor(i/2)%4;
   const clauses=swiss?['is Museum; mis Sandwich bring i mit und wett es dörfe esse','Schach spiele; s Budget isch no offe und luut isch okay','z viert is Museum; zwei devo sind vegan, z esse bruuched mir det nüt. S Bier git’s erscht dehei','z viert is Restaurant zum Esse, zwei devo sind vegan']:['ins Museum; mein Sandwich bringe ich mit und möchte es essen dürfen','Schach spielen; das Budget ist noch offen und laut ist okay','zu viert ins Museum; zwei davon sind vegan, essen brauchen wir dort nichts. Das Bier gibt es erst zuhause','zu viert in ein Restaurant zum Essen, zwei davon sind vegan'];
   query=head+clauses[mode]+'.';
   if(mode===0){facts.push(F('goal','offer.kind','MUSEUM'),F('permission','participation.permission','eigenes Essen erlaubt'));expectations={goal:'museum',ownFood:true,noMeal:true};}
   if(mode===1){facts.push(F('goal','experience.activity','chess'),F('noise','atmosphere.noise','quiet','NOT_REQUIRED'));expectations={goal:'chess',noBudget:true,openNoise:true};}
   if(mode===2){facts.push(F('goal','offer.kind','MUSEUM'),F('people','people.count',{amount:4,operator:'EQ',unit:'PEOPLE'}));expectations={goal:'museum',groupTotal:4,noMeal:true,noDrink:true,noRequiredDiet:true};}
   if(mode===3){facts.push(F('goal','offer.kind','RESTAURANT'),F('meal','food.meal','meal'),F('vegan','food.diet','vegan'),F('people','people.count',{amount:4,operator:'EQ',unit:'PEOPLE'}));expectations={goal:'restaurant',groupTotal:4,vegan:true};}
  }else{
   const adults=Math.floor(i/4)%3+2,two=Math.floor(i/2)%2===1,ages=two?[4+i%3,9+i%4]:[6+i%5],total=adults+ages.length;
   const ageText=ages.length===2?`${ages[0]} und ${ages[1]}`:String(ages[0]);
   query=head+(swiss?`${adults} Erwachseni und ${ages.length===1?'es Chind':'zwei Chind'}, ${ageText} Jahr alt, is Museum.`:`${adults} Erwachsene und ${ages.length===1?'ein Kind':'zwei Kinder'}, ${ageText} Jahre alt, ins Museum.`);
   entities=[{id:'g1',kind:'GROUP',label:'Gesamtgruppe',members:['ga',...ages.map((_,n)=>'c'+(n+1))]},{id:'ga',kind:'GROUP',label:'Erwachsene'},...ages.map((_,n)=>({id:'c'+(n+1),kind:'PERSON',label:'Kind'}))];
   facts.push(F('goal','offer.kind','MUSEUM'),F('adults','people.count',{amount:adults,operator:'EQ',unit:'PEOPLE'},'REQUIRED',['ga']),F('adultRole','people.relationship','adult','CONTEXT',['ga']));
   ages.forEach((age,n)=>{facts.push(F('age'+n,'people.age',{amount:age,operator:'EQ',unit:'YEARS'},'CONTEXT',['c'+(n+1)]),F('child'+n,'people.relationship','child','CONTEXT',['c'+(n+1)]));});expectations={goal:'museum',groupTotal:total,ages};
  }
  const target={meaning:{...(entities?{entities}:{}),facts,...(bindings?{bindings}:{})}};
  const validated=validateNuknukR12Search(target,{query,reference:ref});if(validated.search.requestState!=='EXECUTABLE')throw Error(`r12_gold_not_executable:${family}:${i}:${validated.search.requestState}`);
  if(operation)expectedTime=validated.resolutions[0].result;
  const request=buildNuknukR12SearchRequest({query,reference:ref});
  rows.push({id:`r12-${split.toLowerCase()}-${family}-${i}`,split,family,locale,scenarioGroup:`r12-${split.toLowerCase()}-${family}-frame${Math.floor(frame/2)}`,query,reference:ref,intent:operation,r12TimeValue:r12Value,expectedTime:expectedTime??null,durationMinutes:family==='duration-not-delay'?(i%2?120:90):null,expectations,target:orderForSchema(target,request.outputSchema,request.outputSchema),messages:[{role:'system',content:request.instructions},{role:'user',content:request.input}],provenance:'R12_TARGETED_REPAIR',independentHumanReview:false});
 }
 const queries=new Set();for(const row of rows){const key=row.query.normalize('NFKC').trim().toLocaleLowerCase('de-CH');if(queries.has(key))throw Error(`r12_duplicate_query:${row.id}`);queries.add(key);}
 return rows;
}
export async function prepareRepairCases(out,replayFile,forbiddenQueriesFile){
 await mkdir(out,{recursive:false});const authored=repairCases();
 const forbidden=new Set(JSON.parse(await readFile(forbiddenQueriesFile,'utf8')).map(q=>q.normalize('NFKC').trim().toLocaleLowerCase('de-CH')));
 if(authored.some(r=>forbidden.has(r.query.normalize('NFKC').trim().toLocaleLowerCase('de-CH'))))throw Error('r12_previous_query_overlap');
 const replay=(await readFile(replayFile,'utf8')).trim().split('\n').map(JSON.parse).filter(r=>r.source==='R11_PREVIOUS_TRAIN_REPLAY');if(replay.length!==128)throw Error('r12_replay_inventory');
 const converted=replay.map(row=>{
  if(row.split!=='TRAIN'||row.target.meaning.facts.some(f=>f.key.startsWith('time.')))throw Error('r12_train_only_replay_required');
  const {timeIntents:_old,...target}=row.target,request=buildNuknukR12SearchRequest(row);const checked=validateNuknukR12Search(target,row);if(checked.search.requestState!=='EXECUTABLE')throw Error('r12_replay_not_executable');
  return {...row,id:'r12-'+row.id,target:orderForSchema(target,request.outputSchema,request.outputSchema),messages:[{role:'system',content:request.instructions},{role:'user',content:request.input}],source:'R12_PREVIOUS_TRAIN_REPLAY'};
 });
 for(const split of ['TRAIN','DEV','TEST']){const rows=[...authored.filter(r=>r.split===split),...(split==='TRAIN'?converted:[])];await writeFile(resolve(out,split.toLowerCase()+'-authored.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n',{flag:'wx'});}
 await writeFile(resolve(out,'output-schema.json'),JSON.stringify(buildNuknukR12SearchRequest(authored[0]).outputSchema,null,2)+'\n',{flag:'wx'});
 const receipt={kind:'R12_TYPED_VISIT_AND_CTO_REPAIR',authored:{TRAIN:568,DEV:128,TEST:144},replayRows:128,counts:{TRAIN:696,DEV:128},families:REPAIR_FAMILIES,sourceHashes:Object.fromEntries(['TRAIN','DEV','TEST'].map(split=>[split,contentHash(authored.filter(r=>r.split===split))])),previousQueriesChecked:forbidden.size,testUploadedForTraining:false,independentHumanReview:false,productionActivation:false};
 await writeFile(resolve(out,'authored-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});return receipt;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const[out,replay,forbidden]=process.argv.slice(2);console.log(JSON.stringify(await prepareRepairCases(resolve(out),resolve(replay),resolve(forbidden))));}
