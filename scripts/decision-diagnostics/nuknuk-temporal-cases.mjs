import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildNuknukR11SearchRequest, resolveNuknukTemporalOutput, validateNuknukR11Search } from '../../packages/decision-vnext-core/dist/nuknuk-temporal.js';
import { orderForSchema } from '../../packages/decision-vnext-core/dist/nuknuk-understanding-learning.js';
import { contentHash } from '../../packages/decision-vnext-core/dist/canonical.js';
const frames = {
 TRAIN: ['Für meine Pause suche ich in {city} einen Ort zum {goal}. Beginn: {quote}.','Für mini Pause suech ich z {city} öppis zum {goal}. Start: {quote}.','Bitte finde mir in {city} etwas zum {goal}; ich möchte {quote} anfangen.','Suech mer z {city} öppis zum {goal}; ich wett {quote} starte.','Zum {goal} brauche ich einen Vorschlag in {city}. Besuch: {quote}.','Zum {goal} bruch ich en Vorschlag z {city}. Bsuech: {quote}.','Ich plane {quote} einen Besuch zum {goal} in {city}.','Ich plane {quote} en Bsuech zum {goal} z {city}.'],
 DEV: ['Mein Ausflug führt mich zum {goal} nach {city}. Gewünschter Start: {quote}.','Mini Planig für {city}: {goal}. De Bsuech söll {quote} sii.'],
 TEST: ['Gesucht ist ein Platz zum {goal} in {city}; als Besuchszeit meine ich {quote}.','Für {city} hani folgende Wunsch: {goal}. Es söll {quote} losgoh.','Kannst du für meinen Besuch in {city} etwas zum {goal} finden? Termin: {quote}.'],
};
const families = ['now','next-weekday','plus-90','plus-120','days','month-next-year'];
const cities = ['Zug','Zürich','Bern','Basel','Aarau','Luzern','Riehen','Oensingen'];
const weekdays = ['Montag','Dienstag','Mittwoch','Donnerstag','Freitag','Samstag','Sonntag'];
const swiss = ['Mäntig','Zischtig','Mittwuch','Dunschtig','Friitig','Samschtig','Sunntig'];
function temporal(family,i,locale) {
 if(family==='now')return {quote:locale==='de'?'jetzt':'grad jetz',intent:{kind:'NOW'}};
 if(family==='next-weekday'){const n=i%7;return {quote:locale==='de'?`nächsten ${weekdays[n]}`:`am nächschte ${swiss[n]}`,intent:{kind:'NEXT_WEEKDAY',isoWeekday:n+1}};}
 if(family.startsWith('plus-')){const minutes=Number(family.slice(5));return {quote:locale==='de'?`in ${minutes} Minuten`:`i ${minutes} Minute`,intent:{kind:'MINUTES_FROM_NOW',minutes}};}
 if(family==='days'){const n=i%3;return {quote:(locale==='de'?['heute','morgen','übermorgen']:['hüt','morn','übermorn'])[n],intent:{kind:'DAYS_FROM_TODAY',days:n}};}
 const month=i%12+1,names=['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
 return {quote:locale==='de'?`im ${names[month-1]} nächstes Jahr`:`im ${names[month-1]} nächsts Johr`,intent:{kind:'MONTH_OF_YEAR',month,yearOffset:1}};
}
export function temporalCases(){
 const rows=[];
 for(const [split,count,baseYear] of [['TRAIN',56,2027],['DEV',14,2041],['TEST',20,2055]])for(const family of families)for(let i=0;i<count;i++){
  const frame=i%frames[split].length,locale=frame%2?'de-CH':'de',city=cities[Math.floor(i/frames[split].length)%cities.length];
  const t=temporal(family,i,locale),offer=i%3===0?'beer':i%3===1?'coffee':'lunch',goal={beer:'Bier trinken',coffee:'Kaffee trinken',lunch:'Mittagessen'}[offer];
  let query=frames[split][frame].replaceAll('{city}',city).replaceAll('{goal}',goal).replaceAll('{quote}',t.quote);
  // Distinct, source-relevant transport context; Zug remains the destination.
  if(i%17===0)query=`${locale==='de'?'Ich reise mit dem Zug an.':'Ich chum mit em Zug.'} ${query}`;
  const year=baseYear+Math.floor(i/8),months=[0,1,2,5,9,11],month=months[i%6],day=month===1?28:month===11?31:month===2?29:month===9?25:17;
  const minute=(split==='TRAIN'?[0,15,30,45]:split==='DEV'?[7,22]:[11,41,56])[i%(split==='TRAIN'?4:split==='DEV'?2:3)];
  const reference={now:new Date(Date.UTC(year,month,day,[0,4,11,17,22,23][i%6],minute)).toISOString(),timezone:'Europe/Zurich'};
  const meaning={facts:[{id:'place',key:'location.destination',value:{text:city},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]},
   {id:'goal',key:offer==='lunch'?'food.meal':'food.drink',value:{text:offer},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]},
   {id:'when',key:'time.original',value:{text:t.quote},modality:'CONTEXT',basis:'EXPLICIT',subjectIds:[]}]};
  if(i%17===0)meaning.facts.push({id:'travel',key:'travel.mode',value:{text:'train'},modality:'CONTEXT',basis:'EXPLICIT',subjectIds:[]});
  const target={meaning,timeIntents:[{factId:'when',intent:t.intent}]},input={query,reference};
  let resolved;try{resolved=validateNuknukR11Search(target,input);}catch(e){throw Error(`r11_gold_invalid:${split}:${family}:${i}:${JSON.stringify(target)}:${e.message}`);}
  if(resolved.search.requestState!=='EXECUTABLE')throw Error(`temporal_gold_not_executable:${split}:${family}:${i}:${resolved.search.requestState}`);
  const request=buildNuknukR11SearchRequest(input);
  rows.push({id:`r11-${split.toLowerCase()}-${family}-${i}`,split,family,locale,scenarioGroup:`r11-${split.toLowerCase()}-${family}-frame${Math.floor(frame/2)}`,
   query,reference,quote:t.quote,intent:t.intent,expectedTime:resolved.resolutions[0].result,target:orderForSchema(target,request.outputSchema,request.outputSchema),
   messages:[{role:'system',content:request.instructions},{role:'user',content:request.input}],
   provenance:'POST_R10_SOURCE_BOUND_TEMPORAL_INTENT',source:'R11_AUTHORED_TIME_INTENT',independentHumanReview:false});
 }
 for(const [split,count,year] of [['TRAIN',24,2035],['DEV',6,2046],['TEST',12,2061]])for(const family of ['duration-not-delay','negated-delay'])for(let i=0;i<count;i++){
  const locale=i%2?'de-CH':'de',city=cities[i%8],minutes=i%2?120:90;
  const lead={TRAIN:locale==='de'?`Für meine nächste Pause in ${city}`:`Für mini nöchsti Pause z ${city}`,DEV:locale==='de'?`Bei meinem Abstecher nach ${city}`:`Bim Abstächer nach ${city}`,TEST:locale==='de'?`Auf meinem Weg durch ${city}`:`Uf mim Wäg dur ${city}`}[split];
  const quote=locale==='de'?'jetzt':'grad jetz';
  let query=family==='duration-not-delay'?`${lead} möchte ich Kaffee trinken. Insgesamt habe ich ${minutes} Minuten Zeit inklusive Hin- und Rückweg.`
   :`${lead} möchte ich Kaffee trinken. Nicht in ${minutes} Minuten, sondern ${quote} anfangen.`;
  query+=['',' Danke für deine Hilfe.',' Kannst du mir dafür etwas empfehlen?'][Math.floor(i/8)];
  const reference={now:new Date(Date.UTC(year+Math.floor(i/8),i%12,17,20,i%2?41:13)).toISOString(),timezone:'Europe/Zurich'};
  const facts=[{id:'place',key:'location.destination',value:{text:city},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]},{id:'goal',key:'food.drink',value:{text:'coffee'},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]}];
  const intent=family==='negated-delay'?{kind:'NOW'}:null;
  if(intent)facts.push({id:'when',key:'time.original',value:{text:quote},modality:'CONTEXT',basis:'EXPLICIT',subjectIds:[]});
  else facts.push({id:'duration',key:'time.duration',value:{amount:minutes,operator:'LTE',unit:'MINUTES',measurementScope:'AVAILABLE_TOTAL',includes:['TRAVEL','RETURN']},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]});
  const target={meaning:{facts},timeIntents:intent?[{factId:'when',intent}]:[]},request=buildNuknukR11SearchRequest({query,reference});
  const checked=validateNuknukR11Search(target,{query,reference});if(checked.search.requestState!=='EXECUTABLE')throw Error('r11_contrast_not_executable');
  rows.push({id:`r11-${split.toLowerCase()}-${family}-${i}`,split,family,locale,scenarioGroup:`r11-${split.toLowerCase()}-${family}`,query,reference,intent,
   expectedTime:intent?checked.resolutions[0].result:null,durationMinutes:intent?null:minutes,target:orderForSchema(target,request.outputSchema,request.outputSchema),
   messages:[{role:'system',content:request.instructions},{role:'user',content:request.input}],provenance:'POST_R10_SOURCE_BOUND_TEMPORAL_INTENT',source:'R11_AUTHORED_TIME_INTENT',independentHumanReview:false});
 }
 const queries=new Map();for(const row of rows){const q=row.query.trim().toLocaleLowerCase('de-CH');if(queries.has(q))throw Error(`temporal_query_overlap:${row.id}:${queries.get(q)}`);queries.set(q,row.id);}
 return rows;
}
export async function prepareTemporalCases(output,replayPath){
 await mkdir(output,{recursive:false});
 const authored=temporalCases(),seen=new Set(authored.map(r=>r.query.trim().toLocaleLowerCase('de-CH')));
 const previous=(await readFile(replayPath,'utf8')).trim().split('\n').map(s=>JSON.parse(s));
 // Only previous TRAIN may be replayed. Absolute and relative temporal targets are excluded from replay.
 const candidates=previous.filter(r=>(r.split??'TRAIN')==='TRAIN'&&Array.isArray(r.target?.meaning?.facts)
  &&!r.target.meaning.facts.some(f=>f.key.startsWith('time.'))&&!seen.has(r.query.trim().toLocaleLowerCase('de-CH')));
 const replay=[];for(const r of candidates){const key=r.query.trim().toLocaleLowerCase('de-CH');if(seen.has(key))continue;
  const reference=r.reference??JSON.parse(/^NORMALIZATION_REFERENCE \(nur Rechenhilfe[^\n]*\n([^\n]+)/mu.exec(r.messages[0].content)?.[1]??'null')?.reference;
  if(!reference)throw Error('r11_replay_reference_missing');
  const target={...r.target,timeIntents:[]};
  try{validateNuknukR11Search(target,{query:r.query,reference});}catch{continue;}
  const request=buildNuknukR11SearchRequest({query:r.query,reference});replay.push({...r,reference,target:orderForSchema(target,request.outputSchema,request.outputSchema),id:`r11-replay-${r.id}`,split:'TRAIN',messages:[{role:'system',content:request.instructions},{role:'user',content:request.input}],source:'R11_PREVIOUS_TRAIN_REPLAY'});seen.add(key);if(replay.length===128)break;}
 if(replay.length!==128)throw Error('r11_non_temporal_replay_insufficient');
 for(const split of ['TRAIN','DEV','TEST']){
  const rows=[...authored.filter(r=>r.split===split),...(split==='TRAIN'?replay:[])];
  await writeFile(resolve(output,`${split.toLowerCase()}-authored.jsonl`),rows.map(r=>JSON.stringify(r)).join('\n')+'\n',{flag:'wx'});
 }
 const schema=buildNuknukR11SearchRequest(authored[0]).outputSchema;
 await writeFile(resolve(output,'output-schema.json'),JSON.stringify(schema,null,2)+'\n',{flag:'wx'});
 const receipt={kind:'R11_SOURCE_BOUND_TIME_DATA_PACKAGE',authored:{TRAIN:384,DEV:96,TEST:144},replayRows:128,counts:{TRAIN:512,DEV:96},testUploadedForTraining:false,independentHumanReview:false,productionActivation:false,
  sourceHashes:Object.fromEntries(['TRAIN','DEV','TEST'].map(split=>[split,contentHash(authored.filter(r=>r.split===split))]))};
 await writeFile(resolve(output,'authored-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});return receipt;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const [out,replay]=process.argv.slice(2);if(!out||!replay)throw Error('Usage: output-directory previous-train.jsonl');console.log(JSON.stringify(await prepareTemporalCases(resolve(out),resolve(replay))));}
