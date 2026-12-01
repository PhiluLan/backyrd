import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildNuknukR12SearchRequest,validateNuknukR12Search,r12TimeOperation} from '../../packages/decision-vnext-core/dist/nuknuk-r12-profile.js';
import {orderForSchema} from '../../packages/decision-vnext-core/dist/nuknuk-understanding-learning.js';
const F=(id,key,value,modality='REQUIRED',subjectIds=[])=>({id,key,value:typeof value==='string'?{text:value}:value,modality,basis:'EXPLICIT',subjectIds});
export const FAMILIES=['weekday','days','now','delay','duration','destination','temperature','booking','guidance','negated-delay','context','same-place'];
const cities=['Solothurn','Riehen','Zug','Bern','Luzern','Basel','Olten','Aarau'];
const days=[['Mäntig','MONDAY'],['Ziistig','TUESDAY'],['Mittwuch','WEDNESDAY'],['Dunschtig','THURSDAY'],['Friitig','FRIDAY'],['Samschtig','SATURDAY'],['Sunndig','SUNDAY']];
const goals=[['Kaffi trinke','food.drink','coffee'],['es Bier trinke','food.drink','beer'],['Tee trinke','food.drink','tea'],['Zmittag esse','food.meal','lunch']];
const normalize=q=>q.normalize('NFKC').trim().toLocaleLowerCase('de-CH');
export function swissCases(split){
 const rows=[];const count=split==='TRAIN'?32:8;
 for(const family of FAMILIES)for(let i=0;i<count;i++){
  const city=cities[i%8],g=goals[Math.floor(i/8)%4],variant=Math.floor(i/8),dev=split==='DEV';
  const reference={now:new Date(Date.UTC((dev?2047:2037)+variant,[0,1,2,9,11][i%5],i%5===1?28:17,[0,11,22,23][i%4],[7,22,41,56][i%4])).toISOString(),timezone:'Europe/Zurich'};
  let query,operation=null,expected={},facts=[F('place','location.destination',city),F('goal',g[1],g[2])],meaning={facts};
  const wish=dev?`Hilf mer bi dere Suechi: z ${city} ${g[0]}`:`Mis Vorhabe isch z ${city} ${g[0]}`;
  if(family==='weekday'){
   const [word,weekday]=days[i%7];query=wish+`; de Bsuech isch ${dev?'für de nöchschte':'am nächschte'} ${word} vorgseh.`;
   operation={kind:'NEXT_WEEKDAY',weekday};
  }else if(family==='days'){
   const n=i%3,word=(variant%2?['hütt','morge','übermorge']:['hüt','morn','übermorn'])[n];
   query=wish+`; ${dev?'ich meine als Tag':'de Tag defür isch'} ${word}, d Uhrziit weiss i no nöd.`;operation={kind:'DAYS_FROM_TODAY',days:n};
  }else if(family==='now'){
   query=wish+`; ${dev?'ich wett sofort loslege':'es söll grad jetz losgoh'}.`;operation={kind:'NOW'};
  }else if(family==='delay'){
   const n=[90,120,180,30][i%4],word={90:'anderthalb Stund',120:'zwei Stund',180:'drü Stund',30:'ere halbe Stund'}[n];
   query=wish+`; ${dev?'de Start söll':'afange wett i'} in ${word} ${dev?'sii':'ab jetz'}.`;operation={kind:'MINUTES_FROM_NOW',minutes:n};
  }else if(family==='duration'){
   const n=[90,120,180,30][i%4],word={90:'anderthalb Stund',120:'zwei Stund',180:'drü Stund',30:'e halbi Stund'}[n];
   query=wish+`; ${dev?'alles zäme darf höchstens':'für alles zäme hani nume'} ${word} ${dev?'duure':'Ziit'}, samt Hi- und Rückwäg. De Start isch no offe.`;
   facts.push(F('duration','time.duration',{amount:n,operator:'LTE',unit:'MINUTES',measurementScope:'AVAILABLE_TOTAL',includes:['TRAVEL','ACTIVITY','RETURN']}));expected={durationMinutes:n,noVisitTime:true,noBudget:true};
  }else if(family==='destination'){
   const target=i%2?'Riehen':'Zug',spoken=i%2?'Rieche':'Zug';facts=[F('place','location.destination',target),F('goal',g[1],g[2])];meaning={facts};
   query=dev?`Mit em Zug fahr i zum ${g[0]} nach ${spoken}; ich chum us ${city}, das isch nume min Usgangsort.`:`Jetzt bini z ${city}. Zum ${g[0]} wett i aber z ${spoken} ane, mit em Zug. Wänn isch no offe.`;
   query+=` ${['Das isch min Wunsch.','So hani s vor.','Das wett i finde.','Dä Plan hani.'][variant]}`;expected={city:target,noVisitTime:true};
  }else if(family==='temperature'){
   const cool=i%2===0;query=(dev?`Für min Bsuech z ${city}`:`Für mini Suechi z ${city}`)+`: schwümme, s Wasser mues ${cool?'chüel':'warm'} sii. ${['Dinne oder dusse isch egal.','D Lage isch mer egal.','Dusse mues es nöd sii.','Dinne isch kei Muss.'][variant]}`;
   facts=[F('place','location.destination',city),F('goal','experience.activity','swimming'),F('temp','offer.temperature',cool?'cool_water':'warm_water')];meaning={facts};expected={temperature:cool?'cool_water':'warm_water',noArea:true};
  }else if(family==='booking'){
   const needed=i%2===0;query=wish+`; ${needed?(dev?'mir müend ohni Reservation chönne ine':'ohni vorher müesse reserviere'):(dev?'spontan ine chönne isch nöd nötig':'ohni Reservation isch kei Muss, reserviere wär okay')}.`;
   facts.push(F('booking','participation.booking','spontaneous',needed?'REQUIRED':'NOT_REQUIRED'));expected={booking:needed?'REQUIRED':'NOT_REQUIRED'};
  }else if(family==='guidance'){
   const guided=i%2===1;query=(dev?`Für ${city} suechi e Usstellig`:`E Usstellig wett i z ${city} bsueche`)+`, ${guided?'unbedingt mit ere Füehrig':'ganz uf eigeti Fuuscht, ohni Füehrig'}. ${['Bitte suech mer das.','So söll de Bsuech sii.','Das isch mer wichtig.','Dä Wunsch hani.'][variant]}`;
   facts=[F('place','location.destination',city),F('goal','experience.activity','exhibition'),F('format','participation.format',guided?'guided':'self_guided')];meaning={facts};expected={format:guided?'guided':'self_guided'};
  }else if(family==='negated-delay'){
   query=wish+`; ${dev?'söll jetzt afange':'ich wett grad loslege'}, nöd erscht i ${i%2?120:90} Minute.`;operation={kind:'NOW'};
  }else if(family==='context'){
   query=wish+`; ${dev?'de Tag isch no nöd abgmacht':'wänn mer gönd isch no offe'}. Jetzt bini grad z ${city==='Bern'?'Luzern':'Bern'}, das isch nume min Standort.`;expected={noVisitTime:true};
  }else{
   const same=i%2===0;query=(dev?`Suech mer z ${city}`:`Für ${city} wett i`)+` erscht e Usstellig und nachher ${same?'det am gliiche Ort ':''}${g[0]}.${same?'':' Für de zwöiti Teil derf de Ort au en andere sii.'}`;
   meaning={entities:[{id:'a1',kind:'ACTIVITY',label:'Ausstellung'},{id:'a2',kind:'ACTIVITY',label:g[0]}],facts:[F('place','location.destination',city),F('goal','experience.activity','exhibition','REQUIRED',['a1']),F('second',g[1],g[2],'REQUIRED',['a2'])],bindings:[{kind:'SEQUENCE',factIds:['goal','second']},...(same?[{kind:'SAME_PLACE',factIds:['goal','second']}]:[])]};expected={sequence:true,samePlace:same};
  }
  if(operation)meaning.facts.push(F('when','time.visit_intent',operation));
  const target={meaning},input={query,reference},p=buildNuknukR12SearchRequest(input),checked=validateNuknukR12Search(target,input);
  if(checked.search.requestState!=='EXECUTABLE')throw Error('r14_gold_invalid:'+family+':'+i+':'+checked.search.requestState);
  rows.push({id:`r14-${split.toLowerCase()}-${family}-${i}`,split,family,locale:'de-CH',scenarioGroup:`r14-${split.toLowerCase()}-${family}`,query,reference,r12TimeValue:operation,intent:operation?r12TimeOperation(operation):null,expectedTime:operation?checked.resolutions[0].result:null,expectations:expected,target:orderForSchema(target,p.outputSchema,p.outputSchema),messages:[{role:'system',content:p.instructions},{role:'user',content:p.input}],provenance:'R14_SWISS_CONTEXT_CONTRAST',source:'R14_SYNTHETIC_SWISS_LEXICON',independentHumanReview:false});
 }
 return rows;
}
export async function prepareSwiss(out,priorPackage,forbiddenFile){
 const targeted=swissCases('TRAIN'),dev=swissCases('DEV');
 const prior=(await readFile(resolve(priorPackage,'train-authored.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
 const replay=prior.filter(r=>r.source==='R13_R10_TRAIN_REPLAY');
 const retention=prior.filter(r=>r.source!=='R13_R10_TRAIN_REPLAY').filter((_,i)=>i%3===0).slice(0,128);
 if(replay.length!==128||retention.length!==128)throw Error('r14_replay_inventory');
 const train=[...targeted,...retention.map(r=>({...r,source:'R14_R13_TRAIN_RETENTION'})),...replay.map(r=>({...r,source:'R14_R10_TRAIN_REPLAY'}))];
 const seen=new Set();for(const row of [...train,...dev]){const q=normalize(row.query);if(seen.has(q))throw Error('r14_duplicate_query:'+row.id);seen.add(q);}
 const forbidden=new Set(JSON.parse(await readFile(forbiddenFile,'utf8')).map(normalize));
 if([...targeted,...dev].some(r=>forbidden.has(normalize(r.query))))throw Error('r14_new_query_overlap');
 await mkdir(out,{recursive:false});for(const[split,rows]of[['train',train],['dev',dev]])await writeFile(resolve(out,split+'-authored.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n',{flag:'wx'});
 await writeFile(resolve(out,'output-schema.json'),JSON.stringify(buildNuknukR12SearchRequest(targeted[0]).outputSchema,null,2)+'\n',{flag:'wx'});
 return {TRAIN:train.length,DEV:dev.length,targeted:targeted.length,replay:replay.length,retention:retention.length,independentHumanReview:false,testUploadedForTraining:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const[out,prior,forbidden]=process.argv.slice(2);console.log(JSON.stringify(await prepareSwiss(resolve(out),resolve(prior),resolve(forbidden))));}

// R15 continues R14. Within each context, only the tested word or modality changes.
// TRAIN/DEV/TEST use distinct sentence frames and reference years.
export function swissContinuationCases(split){
 if(!['TRAIN','DEV','TEST'].includes(split))throw Error('r15_split');
 const train=split==='TRAIN',test=split==='TEST',rows=[];
 const frames=train?['I sueche','Bitte find mer','I wett finde']:test?['Min Plan wär','Für de Bsuech suechi','Chasch mer öppis sueche']:['I sueche öppis Passends','Mini Suechi isch','Chasch mer das finde'];
 function add(family,context,variant,clause,extra=[],operation=null,expectations={},bindingMode=null){
  const city=cities[context%8],g=goals[Math.floor(context/8)%3],frame=frames[context%3];
  const reference={now:new Date(Date.UTC(train?2039:test?2051:2049,context%12,10+context%12,context%24,17)).toISOString(),timezone:'Europe/Zurich'};
  let facts=[F('place','location.destination',city),F('goal',g[1],g[2]),...extra],meaning={facts};
  let query=`${frame}: z ${city} ${g[0]}. ${clause}`;
  if(family==='temperature'){
   query=`${frame}: z ${city} schwümme. ${clause}`;
   facts=[F('place','location.destination',city),F('goal','experience.activity','swimming'),...extra];meaning={facts};
  }
  if(bindingMode!==null){
   query=`${frame}: z ${city} erscht e Usstellig bsueche und nachher ${g[0]}. ${clause}`;
   facts=[F('place','location.destination',city),F('goal','experience.activity','exhibition','REQUIRED',['a1']),F('second',g[1],g[2],'REQUIRED',['a2'])];
   meaning={entities:[{id:'a1',kind:'ACTIVITY',label:'Ausstellung'},{id:'a2',kind:'ACTIVITY',label:g[0]}],facts,bindings:[{kind:'SEQUENCE',factIds:['goal','second']},...(bindingMode?[{kind:'SAME_PLACE',factIds:['goal','second']}]:[])]};
  }
  query+=' '+['Bitte berücksichtig dä Wunsch.','So stell i mer das vor.','Das wett i als Angebot finde.','Dä Wunsch isch mer wichtig.'][Math.floor(context/8)];
  if(operation)facts.push(F('when','time.visit_intent',operation));
  const input={query,reference},p=buildNuknukR12SearchRequest(input),target={meaning},v=validateNuknukR12Search(target,input);
  if(v.search.requestState!=='EXECUTABLE')throw Error(`r15_gold_invalid:${family}:${context}:${variant}`);
  rows.push({id:`r15-${split.toLowerCase()}-${family}-${context}-${variant}`,split,family,locale:'de-CH',scenarioGroup:`r15-${split.toLowerCase()}-${family}-${context}`,contrastGroup:`r15-${split.toLowerCase()}-${family}-${context}`,query,reference,r12TimeValue:operation,intent:operation?r12TimeOperation(operation):null,expectedTime:operation?v.resolutions[0].result:null,expectations,target:orderForSchema(target,p.outputSchema,p.outputSchema),messages:[{role:'system',content:p.instructions},{role:'user',content:p.input}],provenance:'R15_BALANCED_SWISS_CONTRAST',source:'R15_SYNTHETIC_CONTEXT_PAIRS',independentHumanReview:false});
 }
 for(let c=0;c<(train?24:4);c++)for(const[word,weekday]of days){
  const phrase=train?`De nöchschti ${word} isch de Bsuechstag.`:test?`I meine de ${word}, wo als Nöchscht chunnt.`:`De Termin söll am nöchschte ${word} sii.`;
  add('weekday',c,weekday,phrase,[],{kind:'NEXT_WEEKDAY',weekday});
 }
 for(let c=0;c<(train?32:8);c++)for(const cool of [true,false]){
  const word=cool?'chüel':'warm';const clause=train?`S Wasser mues ${word} sii; de Bereich isch egal.`:test?`Mit Wasser, wo ${word} isch, bitte. Ob dinne oder dusse isch egal.`:`Wichtig isch: ${word} söll s Wasser sii; dinne oder dusse spielt kei Rolle.`;
  add('temperature',c,cool?'cool':'warm',clause,[F('temp','offer.temperature',cool?'cool_water':'warm_water')],null,{temperature:cool?'cool_water':'warm_water',noArea:true});
 }
 for(let c=0;c<(train?32:8);c++)for(const same of [true,false]){
  const clause=same?(train?'Beidi Sache müend am gliiche Ort sii.':test?'Für beides wett i am gliiche Ort bliibe.':'De zwöiti Teil mues det am gliiche Ort stattfinde.'):(train?'Beidi Sache dörfed au a verschiedene Ort sii.':test?'Für de zwöiti Teil derf i de Ort wächsle.':'Für de zwöiti Teil isch en andere Ort au okay.');
  add('same-place',c,same?'same':'free',clause,[],null,{sequence:true,samePlace:same},same);
 }
 for(let c=0;c<(train?16:6);c++)for(const required of [true,false]){
  const clause=required?(train?'Ohni Reservation ine chönne isch zwingend.':test?'I mues spontan ohni reserviere chönne ine.':'Mir müend ohni Vorreservation Zugang ha.'):(train?'Am liebschte ohni Reservation, aber es isch kei Muss.':test?'Spontan ine chönne wär schön, isch aber nöd zwingend.':'Ohni reserviere chönne ine wär mer lieber, zwingend isch es nöd.');
  const mode=required?'REQUIRED':'PREFERRED';add('booking',c,mode,clause,[F('booking','participation.booking','spontaneous',mode)],null,{booking:mode});
 }
 for(let c=0;c<(train?7:3);c++){
  const prefix=train?'Bitte beachte: ':test?'Für mini Suechi gilt: ':'Bi de Ziit isch wichtig: ';
  const variants=[
   ['now','De Bsuech söll jetz starte.',{kind:'NOW'},{}],
   ['delay90','Start in anderthalb Stund ab jetz.',{kind:'MINUTES_FROM_NOW',minutes:90},{}],
   ['delay120','Start in zwei Stund ab jetz.',{kind:'MINUTES_FROM_NOW',minutes:120},{}],
   ['total180','Drü Stund hani insgesamt Ziit, inklusiv Wäg; de Start isch offe.',null,{durationMinutes:180,noVisitTime:true,noBudget:true}],
   ['total90','Anderthalb Stund hani insgesamt Ziit, samt Hi- und Rückwäg; wänn mer startet isch offe.',null,{durationMinutes:90,noVisitTime:true,noBudget:true}],
   ['notdelay','Jetz grad starte, nöd erscht in anderthalb Stund.',{kind:'NOW'},{}],
   ['context','Jetzt hani nume de Wunsch formuliert; de Bsuechstag und d Uhrziit sind no offe.',null,{noVisitTime:true}],
   ['noise','Ob es luut isch, spielt kei Rolle. De Tag und d Uhrziit sind no offe.',null,{noVisitTime:true,openNoise:true}]
  ];
  for(const[id,clause,op,e]of variants){const extra=e.durationMinutes?[F('duration','time.duration',{amount:e.durationMinutes,operator:'LTE',unit:'MINUTES',measurementScope:'AVAILABLE_TOTAL',includes:['TRAVEL','ACTIVITY','RETURN']})]:[];add('time-boundary',c,id,prefix+clause,extra,op,e);}
 }
 const expected=train?384:96;if(rows.length!==expected)throw Error('r15_inventory');return rows;
}

export async function prepareSwissContinuation(out,priorPackage,forbiddenFile){
 const target=swissContinuationCases('TRAIN'),dev=swissContinuationCases('DEV'),test=swissContinuationCases('TEST');
 const old=(await readFile(resolve(priorPackage,'train-authored.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
 const retention=old.filter(r=>r.source==='R14_R13_TRAIN_RETENTION'),replay=old.filter(r=>r.source==='R14_R10_TRAIN_REPLAY');
 if(retention.length!==128||replay.length!==128)throw Error('r15_retention_inventory');
 const train=[...target,...retention.map(r=>({...r,source:'R15_R13_TRAIN_RETENTION'})),...replay.map(r=>({...r,source:'R15_R10_TRAIN_REPLAY'}))];
 const seen=new Set(),forbidden=new Set(JSON.parse(await readFile(forbiddenFile,'utf8')).map(normalize));
 for(const row of [...train,...dev,...test]){const q=normalize(row.query);if(seen.has(q))throw Error('r15_duplicate_query:'+row.id);seen.add(q);if(row.provenance==='R15_BALANCED_SWISS_CONTRAST'&&forbidden.has(q))throw Error('r15_exposed_query_overlap');}
 await mkdir(out,{recursive:false});
 for(const[split,rows]of[['train',train],['dev',dev],['test',test]])await writeFile(resolve(out,split+'-authored.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n',{flag:'wx'});
 await writeFile(resolve(out,'output-schema.json'),JSON.stringify(buildNuknukR12SearchRequest(target[0]).outputSchema,null,2)+'\n',{flag:'wx'});
 return{TRAIN:640,DEV:96,TEST_LOCAL_ONLY:96,targeted:384,independentHumanReview:false};
}
