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

/** DEV-derived correction stage. TEST targets and queries remain untouched. */
export function correctionCases(){
 const rows=[];
 const goals=[{value:'beer',de:'Bier trinken',ch:'Bier trinke'},{value:'coffee',de:'Kaffee trinken',ch:'Kaffee trinke'},{value:'tea',de:'Tee trinken',ch:'Tee trinke'},{value:'lunch',de:'Mittagessen',ch:'Zmittag esse'}];
 function add(family,query,locale,facts,timeValue=null,durationMinutes=null,extra={}){
  const i=rows.length,sample=Number.parseInt(contentHash({query}).slice(-8),16),month=[0,1,2,9,11][Math.floor(sample/4)%5],ref={now:new Date(Date.UTC(2033+sample%4,month,month===1?28:month===11?31:17,[0,11,22,23][Math.floor(sample/20)%4],[11,41,56,55][Math.floor(sample/80)%4])).toISOString(),timezone:'Europe/Zurich'};
  const target={meaning:{facts,...extra.meaning}};if(timeValue)target.meaning.facts.push(F('when','time.visit_intent',timeValue));
  const checked=validateNuknukR12Search(target,{query,reference:ref});if(checked.search.requestState!=='EXECUTABLE')throw Error('r13_gold_invalid:'+i);
  const request=buildNuknukR12SearchRequest({query,reference:ref});
  rows.push({id:'r13-train-correction-'+i,split:'TRAIN',family,locale,scenarioGroup:'r13-train-'+family,query,reference:ref,intent:timeValue?r12TimeOperation(timeValue):null,r12TimeValue:timeValue,expectedTime:timeValue?checked.resolutions[0].result:null,durationMinutes,expectations:extra.expectations??null,target:orderForSchema(target,request.outputSchema,request.outputSchema),messages:[{role:'system',content:request.instructions},{role:'user',content:request.input}],provenance:'R13_TARGETED_CORRECTION',source:'R13_DEV_DERIVED_CONTRAST',...(extra.parentCaseId?{parentCaseId:extra.parentCaseId}:{})});
 }
 for(let day=0;day<3;day++)for(let language=0;language<2;language++)for(let frame=0;frame<4;frame++)for(let g=0;g<4;g++){
  const swiss=language===1,city=cities[(day+g+frame+language)%cities.length],goal=goals[g],word=(swiss?['hüt','morn','übermorn']:['heute','morgen','übermorgen'])[day],purpose=swiss?goal.ch:goal.de;
  const query=(swiss?[
   `Zum ${purpose} z ${city} meine ich ${word}, d Uhrziit isch no offe.`,
   `Min Uusflug nach ${city} zum ${purpose} söll ${word} sii.`,
   `Als Bsuechstag fürs ${purpose} z ${city} isch ${word} plant.`,
   `Ich wett z ${city} ${purpose}; mit em Tag meine ich ${word}, nöd en bestimmte Ziitpunkt.`
  ]:[
   `Zum ${purpose} in ${city} meine ich ${word}, die Uhrzeit ist noch offen.`,
   `Mein Ausflug nach ${city} zum ${purpose} soll ${word} stattfinden.`,
   `Als Besuchstag fürs ${purpose} in ${city} ist ${word} geplant.`,
   `Ich möchte in ${city} ${purpose}; als Tag meine ich ${word}, ohne einen bestimmten Beginn.`
  ])[frame];
  add('days',query,swiss?'de-CH':'de',[F('place','location.destination',city),goalFact(goal.value)],{kind:'DAYS_FROM_TODAY',days:day});
 }
 for(const minutes of [90,120])for(let mode=0;mode<2;mode++)for(let language=0;language<2;language++)for(let frame=0;frame<6;frame++){
  const swiss=language===1,city=cities[(frame+mode+language)%cities.length],goal=goals[(frame+mode)%4],purpose=swiss?goal.ch:goal.de;
  const query=mode===0?(swiss?[
   `Als Bsuechsziit fürs ${purpose} z ${city} stelle ich mer i ${minutes} Minute vor.`,
   `Z ${city} go ${purpose}: i ${minutes} Minute möcht i loslegge.`,
   `Für min Bsuech z ${city} zum ${purpose} hani en Start i ${minutes} Minute im Sinn.`,
   `Mini Bsuechsziit fürs ${purpose} z ${city} isch i ${minutes} Minute.`,
   `D Ziit vom Bsuech z ${city} fürs ${purpose} meine ich i ${minutes} Minute.`,
   `Bsueche wett i öppis zum ${purpose} z ${city} i ${minutes} Minute.`
  ]:[
   `Als Besuchszeit fürs ${purpose} in ${city} stelle ich mir in ${minutes} Minuten vor.`,
   `In ${city} zum ${purpose}: in ${minutes} Minuten möchte ich anfangen.`,
   `Für meinen Besuch in ${city} zum ${purpose} plane ich den Start in ${minutes} Minuten.`,
   `Meine Besuchszeit fürs ${purpose} in ${city} ist in ${minutes} Minuten.`,
   `Die Zeit meines Besuchs in ${city} fürs ${purpose} meine ich in ${minutes} Minuten.`,
   `Besuchen möchte ich etwas zum ${purpose} in ${city} in ${minutes} Minuten.`
  ])[frame]:(swiss?[
   `Mini Ziit fürs ${purpose} z ${city} isch insgesamt ${minutes} Minute inklusiv Hin- und Rückwäg.`,
   `Zum ${purpose} z ${city} hani ${minutes} Minute Ziit, alli Wäg scho mit drin.`,
   `Z ${city} ${purpose}; de ganz Uusflug inklusiv Aareis und Heimwäg darf ${minutes} Minute duure.`,
   `S Ziitbudget zum ${purpose} z ${city} isch ${minutes} Minute, mit Hin- und Rückfahrt.`,
   `Ich ha insgesamt ${minutes} Minute fürs ${purpose} z ${city}, inklusive Wäg hi und zrugg.`,
   `Mit allem drum und dra hani fürs ${purpose} z ${city} ${minutes} Minute; d Wäg zälled mit.`
  ]:[
   `Meine Zeit fürs ${purpose} in ${city} beträgt insgesamt ${minutes} Minuten inklusive Hin- und Rückweg.`,
   `Zum ${purpose} in ${city} habe ich ${minutes} Minuten Zeit, alle Wege schon eingerechnet.`,
   `In ${city} ${purpose}; der ganze Ausflug mit Anreise und Heimweg darf ${minutes} Minuten dauern.`,
   `Das Zeitbudget zum ${purpose} in ${city} beträgt ${minutes} Minuten mit Hin- und Rückfahrt.`,
   `Ich habe insgesamt ${minutes} Minuten fürs ${purpose} in ${city}, einschliesslich Weg hin und zurück.`,
   `Mit allem zusammen habe ich fürs ${purpose} in ${city} ${minutes} Minuten; die Wege zählen mit.`
  ])[frame];
  const facts=[F('place','location.destination',city),goalFact(goal.value)];if(mode===1)facts.push(F('duration','time.duration',{amount:minutes,operator:'LTE',unit:'MINUTES',measurementScope:'AVAILABLE_TOTAL',includes:['TRAVEL','ACTIVITY','RETURN']}));
  add(mode===0?'plus-'+minutes:'duration-not-delay',query,swiss?'de-CH':'de',facts,mode===0?{kind:'MINUTES_FROM_NOW',minutes}:null,mode===1?minutes:null);
 }
 for(let month=0;month<12;month++)for(let language=0;language<2;language++){
  const swiss=language===1,city=cities[(month+language)%cities.length],goal=goals[(month+language)%4];
  const query=swiss?`Ich plane z ${city} ${goal.ch}, und zwar im ${monthNames[month]} vom nächschte Johr.`:`Ich plane in ${city} ${goal.de}, und zwar im ${monthNames[month]} des nächsten Jahres.`;
  add('month-next-year',query,swiss?'de-CH':'de',[F('place','location.destination',city),goalFact(goal.value)],{kind:'MONTH_NEXT_YEAR',month:monthEnums[month]});
 }
 const intro=(swiss,city,v)=>(swiss?[
  `Für en Uusflug z ${city} bruuche mer das: `,`Mis Vorhabe z ${city} isch: `,`Bitte suech z ${city} öppis fürs Folgende: `,`Z ${city} söll de Bsuech so sii: `
 ]:[`Für einen Ausflug in ${city} brauchen wir Folgendes: `,`Mein Vorhaben in ${city} ist: `,`Bitte suche in ${city} etwas für Folgendes: `,`In ${city} soll der Besuch so sein: `])[v%4];
 for(let mode=0;mode<4;mode++)for(let language=0;language<2;language++)for(let v=0;v<4;v++){
  const swiss=language===1,city=cities[(mode+language+v)%cities.length],area=mode===1?{value:'outdoor',modality:'PREFERRED'}:mode===2?{value:'indoor',modality:'REQUIRED'}:null,temperature=v<2?'warm_water':v===2?'cool_water':null;
  const water=temperature?(swiss?` S Wasser mues ${temperature==='warm_water'?'warm':'chüel'} sii.`:` Das Wasser muss ${temperature==='warm_water'?'warm':'kühl'} sein.`):'';
  const areaText=(swiss?['',' Am liebschte dusse.',' Es mues dinne sii.',' Ob dinne oder dusse isch egal.']:['',' Am liebsten draussen.',' Es muss drinnen sein.',' Ob drinnen oder draussen ist egal.'])[mode];
  const query=intro(swiss,city,v)+(swiss?'schwümme.':'schwimmen.')+water+areaText;
  const facts=[F('place','location.destination',city),...(temperature?[F('temperature','offer.temperature',temperature)]:[]),F('goal','experience.activity','swimming')];if(area)facts.push(F('area','offer.area',area.value,area.modality));
  add('area-grounding',query,swiss?'de-CH':'de',facts,null,null,{expectations:{goal:'swimming',temperature,noTemperature:temperature===null,area}});
 }
 for(let mode=0;mode<3;mode++)for(let language=0;language<2;language++)for(let v=0;v<(mode===0?8:4);v++){
  const swiss=language===1,city=cities[(v+mode+language)%cities.length];
  let ending=(swiss?['erscht e Usstellig und direkt nachher am gliiche Ort Kaffee trinke.','erscht e Usstellig und nachher Kaffee trinke; de Ort darf en andere sii.','e Usstellig bsueche und Kaffee trinke am gliiche Ort, d Reihefolg isch frei.']:['erst eine Ausstellung und direkt danach am gleichen Ort Kaffee trinken.','erst eine Ausstellung und danach Kaffee trinken; der Ort darf ein anderer sein.','eine Ausstellung besuchen und Kaffee trinken am gleichen Ort, die Reihenfolge ist frei.'])[mode];
  if(mode===0&&v%4!==0)ending=swiss?['','erscht e Usstellig und nachher det Kaffee trinke.','e Usstellig bsueche und aaschlüssend det Kaffee trinke.','zersch e Usstellig aaluege und nachher genau det Kaffee trinke.'][v%4]:['','zuerst eine Ausstellung und danach dort Kaffee trinken.','eine Ausstellung besuchen und anschliessend dort Kaffee trinken.','erst eine Ausstellung ansehen und danach genau dort Kaffee trinken.'][v%4];
  const bindings=[];if(mode!==2)bindings.push({kind:'SEQUENCE',factIds:['goal','drink']});if(mode!==1)bindings.push({kind:'SAME_PLACE',factIds:['goal','drink']});if(v%2)bindings.reverse();
  add('sequence-same-place',intro(swiss,city,v)+ending,swiss?'de-CH':'de',[F('place','location.destination',city),F('goal','experience.activity','exhibition','REQUIRED',['a1']),F('drink','food.drink','coffee','REQUIRED',['a2'])],null,null,{meaning:{entities:[{id:'a1',kind:'ACTIVITY',label:'Ausstellung'},{id:'a2',kind:'ACTIVITY',label:'Kaffee'}],bindings},expectations:{goal:'exhibition',secondGoal:'coffee',sequence:mode!==2,samePlace:mode!==1}});
 }
 for(let mode=0;mode<4;mode++)for(let language=0;language<2;language++)for(let v=0;v<4;v++){
  const swiss=language===1,city=cities[(v+mode+language)%cities.length];const facts=[F('place','location.destination',city)];let expectations;
  if(mode===0&&v>=2){const value=v===2?'loud':'quiet',goal=v===2?'beer':'coffee',clause=swiss?(v===2?'Bier trinke; es mues luut sii.':'Kaffee trinke; es mues ruhig sii.'):(v===2?'Bier trinken; es muss laut sein.':'Kaffee trinken; es muss ruhig sein.');add('context-no-extra-demand',intro(swiss,city,v)+clause,swiss?'de-CH':'de',[F('place','location.destination',city),goalFact(goal),F('noise','atmosphere.noise',value)],null,null,{expectations:{goal,noise:{value,modality:'REQUIRED'}}});continue;}
  const clause=(swiss?[
   'is Museum go; s Sandwich bring i sälber mit und mues es dörfe esse.',
   'Schach spiele; luut isch au erlaubt und s Budget isch no offe.',
   'zu viert is Museum, zwei sind vegan; mir wänd det nüt esse, s Bier trinked mir erscht dehei.',
   'z viert in es Restaurant zum Esse; für zwei devo bruuche mer vegani Optione.'
  ]:[
   'ins Museum gehen; das Sandwich bringe ich selbst mit und muss es essen dürfen.',
   'Schach spielen; laut ist auch erlaubt und das Budget ist noch offen.',
   'zu viert ins Museum, zwei sind vegan; wir wollen dort nichts essen, das Bier trinken wir erst zuhause.',
   'zu viert in ein Restaurant zum Essen; für zwei davon brauchen wir vegane Optionen.'
  ])[mode];
  if(mode===0){facts.push(F('goal','offer.kind','MUSEUM'),F('permission','participation.permission','own_food'),F('foodContext','food.dish','sandwich','CONTEXT'));expectations={goal:'museum',ownFood:true,noMeal:true};}
  if(mode===1){facts.push(F('goal','experience.activity','chess'),F('noise','atmosphere.noise','loud','NOT_REQUIRED'));expectations={goal:'chess',openNoise:true,noBudget:true};}
  if(mode===2){facts.push(F('goal','offer.kind','MUSEUM'),F('count','people.count',{amount:4,operator:'EQ',unit:'PEOPLE'}),F('dietContext','food.diet','vegan','CONTEXT'),F('drinkContext','food.drink','beer','CONTEXT'),F('mealNotNeeded','food.meal','meal','NOT_REQUIRED'));expectations={goal:'museum',groupTotal:4,noMeal:true,noDrink:true,noRequiredDiet:true};}
  if(mode===3){facts.push(F('goal','offer.kind','RESTAURANT'),F('meal','food.meal','meal'),F('vegan','food.diet','vegan'),F('count','people.count',{amount:4,operator:'EQ',unit:'PEOPLE'}));expectations={goal:'restaurant',groupTotal:4,vegan:true};}
  add('context-no-extra-demand',intro(swiss,city,v)+clause,swiss?'de-CH':'de',facts,null,null,{expectations});
 }
 for(let language=0;language<2;language++)for(let v=0;v<4;v++){
  const swiss=language===1,current=v%2?'Zürich':'Zug',city=v%2?'Zug':'Zürich';
  const query=(swiss?[
   `Jetzt bini no z ${current}; min Kaffi-Bsuech söll aber z ${city} sii.`,
   `Mis Ziel zum Kaffi trinke isch ${city}, jetzt bini no z ${current}.`,
   `Jetzt wart i z ${current}; sueche wett i es Kaffi z ${city}.`,
   `Zum Kaffi trinke wett i z ${city}; jetzt bini no z ${current}, das isch nume min momentane Standort.`
  ]:[
   `Jetzt bin ich noch in ${current}; mein Kaffeebesuch soll aber in ${city} sein.`,
   `Mein Ziel zum Kaffeetrinken ist ${city}, jetzt bin ich noch in ${current}.`,
   `Jetzt warte ich in ${current}; suchen möchte ich ein Café in ${city}.`,
   `Zum Kaffeetrinken möchte ich nach ${city}; jetzt bin ich noch in ${current}, das ist nur mein momentaner Standort.`
  ])[v];
  add('location-intent',query,swiss?'de-CH':'de',[F('place','location.destination',city),goalFact(),F('currentContext','time.original','jetzt','CONTEXT')],null,null,{expectations:{goal:'coffee',city}});
 }
 for(let mode=0;mode<2;mode++)for(let language=0;language<2;language++)for(let v=0;v<4;v++){
  const swiss=language===1,city=cities[(mode+language+v)%cities.length];
  const clause=mode===0?(swiss?['Kaffee trinke, ohni vorher müesse reserviere.','Kaffee trinke, ohni dass mer müend reserviere.','Kaffee trinke; mir müend ohni Reservation chönne ine.','Kaffee trinke; spontane Zuegang ohni Reservation isch Pflicht.']:['Kaffee trinken, ohne vorher reservieren zu müssen.','Kaffee trinken, ohne dass wir reservieren müssen.','Kaffee trinken; wir müssen ohne Reservation hineinkommen können.','Kaffee trinken; spontaner Zugang ohne Reservation ist Pflicht.'])[v]:(swiss?['Kaffee trinke; spontan mues es nöd sii, reserviere isch okay.','Kaffee trinke; ohni Reservation isch kei Muss, mir chönd reserviere.','Kaffee trinke; spontane Zuegang isch nöd nötig.','Kaffee trinke; mer bruuched nöd zwingend spontan chönne ine.']:['Kaffee trinken; spontan muss es nicht sein, reservieren ist okay.','Kaffee trinken; ohne Reservation ist kein Muss, wir können reservieren.','Kaffee trinken; spontaner Zugang ist nicht nötig.','Kaffee trinken; wir brauchen keinen zwingend spontanen Zugang.'])[v];
  add('booking-polarity',intro(swiss,city,v)+clause,swiss?'de-CH':'de',[F('place','location.destination',city),goalFact(),F('booking','participation.booking','spontaneous',mode===0?'REQUIRED':'NOT_REQUIRED')],null,null,{expectations:{goal:'coffee',booking:mode===0?'REQUIRED':'NOT_REQUIRED'}});
 }
 for(let mode=0;mode<2;mode++)for(let language=0;language<2;language++)for(let v=0;v<2;v++){
  const swiss=language===1,city=cities[(mode+language+v)%cities.length],modality=mode===0?'REQUIRED':'PREFERRED';const clause=swiss?(mode===0?'e Usstellig ganz uf eigeti Fuuscht bsueche, ohni Füehrig.':'e Usstellig am liebschte uf eigeti Fuuscht bsueche.'):(mode===0?'eine Ausstellung ganz auf eigene Faust besuchen, ohne Führung.':'eine Ausstellung am liebsten auf eigene Faust besuchen.');
  add('guidance-polarity',intro(swiss,city,v)+clause,swiss?'de-CH':'de',[F('place','location.destination',city),F('goal','experience.activity','exhibition'),F('format','participation.format','self_guided',modality)],null,null,{expectations:{goal:'exhibition',format:{value:'self_guided',modality}}});
 }
 const groupsToTrain=[[2,[6,11]],[3,[5,12]],[4,[4,9]],[2,[8]]];
 for(const[adults,ages]of groupsToTrain)for(let language=0;language<2;language++)for(let v=0;v<2;v++){
  const swiss=language===1,city=cities[(adults+v+language)%cities.length],ageText=ages.join(' und ');const query=intro(swiss,city,v)+(swiss?`${adults} Erwachseni gönd mit ${ages.length===1?'eim Chind':ages.length+' Chind'} is Museum; ${ages.length===1?'s Chind isch':'d Chind sind'} ${ageText} Jahr alt.`:`${adults} Erwachsene gehen mit ${ages.length===1?'einem Kind':ages.length+' Kindern'} ins Museum; ${ages.length===1?'das Kind ist':'die Kinder sind'} ${ageText} Jahre alt.`);
  const entities=[{id:'g1',kind:'GROUP',label:'Gesamtgruppe',members:['ga',...ages.map((_,i)=>'c'+(i+1))]},{id:'ga',kind:'GROUP',label:'Erwachsene'},...ages.map((_,i)=>({id:'c'+(i+1),kind:'PERSON',label:'Kind'}))];
  const facts=[F('place','location.destination',city),F('goal','offer.kind','MUSEUM'),F('adultCount','people.count',{amount:adults,operator:'EQ',unit:'PEOPLE'},'REQUIRED',['ga']),F('adultRole','people.relationship','adult','CONTEXT',['ga'])];ages.forEach((age,i)=>facts.push(F('age'+i,'people.age',{amount:age,operator:'EQ',unit:'YEARS'},'CONTEXT',['c'+(i+1)]),F('child'+i,'people.relationship','child','CONTEXT',['c'+(i+1)])));
  add('group-age',query,swiss?'de-CH':'de',facts,null,null,{meaning:{entities},expectations:{goal:'museum',groupTotal:adults+ages.length,ages}});
 }
 if(rows.length!==312)throw Error('r13_correction_inventory');return rows;
}
export async function prepareCorrectionCases(out,r12Package,forbiddenQueriesFile){
 await mkdir(out,{recursive:false});const readRows=async name=>(await readFile(resolve(r12Package,name+'-authored.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
 const priorTrain=await readRows('train'),dev=await readRows('dev'),test=await readRows('test'),corrections=correctionCases();
 const retention=REPAIR_FAMILIES.filter(f=>!['days','plus-90','plus-120'].includes(f)).flatMap(f=>priorTrain.filter(r=>r.provenance==='R12_TARGETED_REPAIR'&&r.family===f).slice(0,8)).map(r=>({...r,source:'R13_R12_TRAIN_RETENTION'}));
 const replay=priorTrain.filter(r=>r.source==='R12_PREVIOUS_TRAIN_REPLAY').map(r=>({...r,source:'R13_R10_TRAIN_REPLAY'}));
 if(retention.length!==96||replay.length!==128)throw Error('r13_retention_inventory');
 const normalize=q=>q.normalize('NFKC').trim().toLocaleLowerCase('de-CH');
 const forbidden=new Set([...JSON.parse(await readFile(forbiddenQueriesFile,'utf8')),...priorTrain.map(r=>r.query),...dev.map(r=>r.query),...test.map(r=>r.query)].map(normalize));
 if(corrections.some(r=>forbidden.has(normalize(r.query))))throw Error('r13_correction_query_overlap');
 const train=[...corrections,...retention,...replay],all=[...train,...dev,...test];if(new Set(all.map(r=>r.id)).size!==all.length||new Set(all.map(r=>normalize(r.query))).size!==all.length)throw Error('r13_duplicate_or_split_overlap');
 for(const [split,rows]of [['train',train],['dev',dev],['test',test]])await writeFile(resolve(out,split+'-authored.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n',{flag:'wx'});
 await writeFile(resolve(out,'output-schema.json'),await readFile(resolve(r12Package,'output-schema.json')),{flag:'wx'});
 const receipt={kind:'R13_DEV_DERIVED_TYPED_CORRECTION',counts:{TRAIN:536,DEV:128,TEST:144},newCorrections:312,retentionFromR12Train:96,originalTrainReplay:128,expectedOracleChecks:366,previousQueriesChecked:forbidden.size,devUsedForSelection:true,candidateTestExposureBeforeThisRound:0,testTargetsUnchanged:true,testUploadedForTraining:false,independentHumanReview:false,productionActivation:false};
 await writeFile(resolve(out,'authored-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});return receipt;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const[out,replay,forbidden]=process.argv.slice(2);console.log(JSON.stringify(await prepareRepairCases(resolve(out),resolve(replay),resolve(forbidden))));}
