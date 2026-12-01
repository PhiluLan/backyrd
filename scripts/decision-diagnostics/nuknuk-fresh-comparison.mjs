import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {buildNuknukR10SearchRequest} from '../../packages/decision-vnext-core/dist/nuknuk-r10-profile.js';
import {buildNuknukR12SearchRequest,validateNuknukR12Search,r12TimeOperation} from '../../packages/decision-vnext-core/dist/nuknuk-r12-profile.js';
import {validateNuknukCompactSearch} from '../../packages/decision-vnext-core/dist/nuknuk-understanding.js';
import {orderForSchema} from '../../packages/decision-vnext-core/dist/nuknuk-understanding-learning.js';
import {evaluateTemporalAnswer,evaluateRepairFacts} from './nuknuk-temporal-evaluate.mjs';

export const ALIASES={r10:'nuknuk-9b-compare100-r10',r13:'nuknuk-9b-compare100-r13'};
const F=(id,key,value,modality='REQUIRED',subjectIds=[])=>({id,key,value:typeof value==='string'?{text:value}:value,modality,basis:'EXPLICIT',subjectIds});
const NOW={kind:'NOW'},D=days=>({kind:'DAYS_FROM_TODAY',days}),M=minutes=>({kind:'MINUTES_FROM_NOW',minutes}),W=weekday=>({kind:'NEXT_WEEKDAY',weekday}),Y=month=>({kind:'MONTH_NEXT_YEAR',month});
const entry=(query,city,goal,time=null,options={})=>({query,city,goal,time,options});
export function freshComparisonCases(){
 const seeds=[];const family=(name,rows)=>rows.forEach((row,i)=>seeds.push({...row,family:name,locale:i%2?'de-CH':'de'}));
 family('now',[
  entry('Bitte such mir jetzt in Aarau etwas zum Kaffeetrinken.','Aarau','coffee',NOW),
  entry('I wett grad z Solothurn es Bier go trinke.','Solothurn','beer',NOW),
  entry('Ich wäre sofort für ein Mittagessen in Bern bereit.','Bern','lunch',NOW),
  entry('Es söll jetz losgah: en Kafi z Rieche.','Riehen','coffee',NOW),
  entry('Zum Biertrinken in Luzern möchte ich ab jetzt los.','Luzern','beer',NOW),
  entry('Jetz grad z Zug z Mittag ässe wär guet.','Zug','lunch',NOW),
 ]);
 family('next-weekday',[
  entry('Für nächsten Montag suche ich in Baden ein Mittagessen.','Baden','lunch',W('MONDAY')),
  entry('Am nöchschte Zischtig wett i z Solothurn en Kafi näh.','Solothurn','coffee',W('TUESDAY')),
  entry('Ein Bier in Thun ist mein Wunsch für nächsten Mittwoch.','Thun','beer',W('WEDNESDAY')),
  entry('Nächschte Dunschtig söll de Kafi-Bsuech z Aarau sii.','Aarau','coffee',W('THURSDAY')),
  entry('Ich suche ein Mittagessen in Zürich für nächsten Freitag.','Zürich','lunch',W('FRIDAY')),
  entry('Nöchschte Samschtig möcht i z Olte es Bier trinke.','Olten','beer',W('SATURDAY')),
  entry('Nächsten Sonntag möchte ich in Riehen Kaffee trinken.','Riehen','coffee',W('SUNDAY')),
  entry('Für nöchschte Mäntig suech i öppis zum Zmittag ässe z Luzern.','Luzern','lunch',W('MONDAY')),
 ]);
 family('plus-90',[
  entry('Mein Kaffeebesuch in Winterthur soll in 90 Minuten anfangen.','Winterthur','coffee',M(90)),
  entry('I anderthalb Stund wett i z Bern es Bier trinke.','Bern','beer',M(90)),
  entry('In eineinhalb Stunden möchte ich in Zug mit dem Mittagessen beginnen.','Zug','lunch',M(90)),
  entry('De Start fürs Kafitrinke z Thun isch i 90 Minute.','Thun','coffee',M(90)),
  entry('Bitte plane den Beginn meines Bierbesuchs in Aarau 90 Minuten ab jetzt.','Aarau','beer',M(90)),
  entry('Z Rieche söll min Bsuech zum Zmittag ässe i anderthalb Stund starte.','Riehen','lunch',M(90)),
 ]);
 family('plus-120',[
  entry('In zwei Stunden will ich in Basel Kaffee trinken gehen.','Basel','coffee',M(120)),
  entry('I 120 Minute möcht i z Sursee mit em Zmittag starte.','Sursee','lunch',M(120)),
  entry('Der Besuch zum Biertrinken in Zürich beginnt für mich in 120 Minuten.','Zürich','beer',M(120)),
  entry('Für de Kafi z Oensinge meine ich en Start i zwei Stund.','Oensingen','coffee',M(120)),
  entry('Bitte finde ein Mittagessen in Luzern, zu dem ich in zwei Stunden kommen kann.','Luzern','lunch',M(120)),
  entry('Ab jetz no zwei Stund, denn wett i z Zug es Bier go trinke.','Zug','beer',M(120)),
 ]);
 family('days',[
  entry('Kaffee trinken in Olten, und zwar heute; eine Uhrzeit habe ich noch nicht.','Olten','coffee',D(0)),
  entry('Hüt wett i z Basel z Mittag ässe, d Uhrziit isch offe.','Basel','lunch',D(0)),
  entry('Für morgen hätte ich gern einen Bierbesuch in Baden.','Baden','beer',D(1)),
  entry('Morn sölls en Kafi z Rieche geh.','Riehen','coffee',D(1)),
  entry('Übermorgen möchte ich in Bern Mittag essen gehen.','Bern','lunch',D(2)),
  entry('Übermorn wett i z Winterthur es Bier trinke.','Winterthur','beer',D(2)),
  entry('Der gewünschte Tag fürs Kaffeetrinken in Zug ist übermorgen.','Zug','coffee',D(2)),
  entry('Zum Zmittag ässe z Aarau meine ich morn, nöd hüt.','Aarau','lunch',D(1)),
 ]);
 family('month-next-year',[
  entry('Im Februar nächsten Jahres möchte ich in Riehen Kaffee trinken.','Riehen','coffee',Y('FEBRUARY')),
  entry('Für de März nächschts Johr suech i en Zmittag z Bern.','Bern','lunch',Y('MARCH')),
  entry('Ein Bier in Basel soll es im Dezember nächsten Jahres werden.','Basel','beer',Y('DECEMBER')),
  entry('Min Kafi-Bsuech z Zug isch für de Februar im nöchschte Johr dänkt.','Zug','coffee',Y('FEBRUARY')),
  entry('Ich plane ein Mittagessen in Luzern im Juli nächsten Jahres.','Luzern','lunch',Y('JULY')),
  entry('Im Januar nächschts Johr wett i z Zürich es Bier trinke.','Zürich','beer',Y('JANUARY')),
 ]);
 family('duration-not-delay',[
  entry('Zum Kaffeetrinken nach Baden: Für den gesamten Ausflug samt Hin- und Rückweg bleiben mir 90 Minuten.','Baden','coffee',null,{duration:90}),
  entry('Z Bern es Bier trinke: Für Hiweg, Bsuech und Heiweg zäme hani zwei Stund.','Bern','beer',null,{duration:120}),
  entry('Für Mittagessen in Zug habe ich insgesamt eine Stunde inklusive Anreise und Rückkehr.','Zug','lunch',null,{duration:60}),
  entry('En Kafi z Olte; mit de ganze Reiserei und em Bsuech dörfs höchstens anderthalb Stund sii.','Olten','coffee',null,{duration:90}),
  entry('Bier trinken in Thun, mit maximal 120 Minuten für Hinweg, Aufenthalt und Rückweg zusammen.','Thun','beer',null,{duration:120}),
  entry('Für de Uusflug zum Zmittag z Aarau samt Hi- und Rückwäg hani alles zäme drü Stund.','Aarau','lunch',null,{duration:180}),
 ]);
 family('negated-delay',[
  entry('Kaffee in Zürich bitte sofort, nicht erst in 90 Minuten.','Zürich','coffee',NOW),
  entry('Z Zug es Bier trinke, nöd erscht i zwei Stund, sondern jetz.','Zug','beer',NOW),
  entry('Mit dem Mittagessen in Basel möchte ich jetzt anfangen; in zwei Stunden wäre zu spät.','Basel','lunch',NOW),
  entry('De Kafi z Solothurn söll grad jetz sii und nöd i anderthalb Stund.','Solothurn','coffee',NOW),
  entry('Nicht 120 Minuten warten: Ich will ab jetzt in Bern ein Bier trinken.','Bern','beer',NOW),
  entry('Fürs Zmittag ässe z Luzern meine ich sofort, sicher nöd erscht i 90 Minute.','Luzern','lunch',NOW),
 ]);
 family('booking-polarity',[
  entry('In Baden Kaffee trinken, ohne dass eine Voranmeldung nötig ist. Das muss spontan gehen.','Baden','coffee',null,{booking:'REQUIRED'}),
  entry('Zum Kafi z Rieche müemer ohni Reservation chöne ine. Gern dusse.','Riehen','coffee',null,{booking:'REQUIRED',area:{value:'outdoor',modality:'PREFERRED'}}),
  entry('Kaffee trinken in Aarau, möglichst ohne vorher zu reservieren.','Aarau','coffee',null,{booking:'PREFERRED'}),
  entry('Z Bern es Bier trinke, am liebschte spontan, aber es isch kei Muss.','Bern','beer',null,{booking:'PREFERRED'}),
  entry('Ein Mittagessen in Zürich; spontaner Zugang ist nicht nötig, ich kann vorher reservieren.','Zürich','lunch',null,{booking:'NOT_REQUIRED'}),
  entry('En Kafi z Zug: spontan mues es nöd gah, reserviere wär für mich okay.','Zug','coffee',null,{booking:'NOT_REQUIRED'}),
 ]);
 family('guidance-polarity',[
  entry('Eine Ausstellung in Luzern besuchen, ausdrücklich ohne geführte Tour.','Luzern','exhibition',null,{format:{value:'self_guided',modality:'REQUIRED'}}),
  entry('I wett mer z Basel e Usstellig selber aluege, ohni Füehrig.','Basel','exhibition',null,{format:{value:'self_guided',modality:'REQUIRED'}}),
  entry('Für eine Ausstellung in Bern ist mir eine Führung zwingend wichtig.','Bern','exhibition',null,{format:{value:'guided',modality:'REQUIRED'}}),
  entry('D Usstellig z Aarau wett i unbedingt mit ere Füehrig bsueche.','Aarau','exhibition',null,{format:{value:'guided',modality:'REQUIRED'}}),
  entry('Eine Ausstellung in Zürich ansehen; ob eine Führung angeboten wird, ist mir egal.','Zürich','exhibition',null,{format:{value:'guided',modality:'NOT_REQUIRED'}}),
  entry('E Usstellig z Thun, e Füehrig bruuche mer nöd zwingend.','Thun','exhibition',null,{format:{value:'guided',modality:'NOT_REQUIRED'}}),
 ]);
 family('area-grounding',[
  entry('In Luzern schwimmen gehen. Entscheidend ist warmes Wasser.','Luzern','swimming',null,{temperature:'warm_water'}),
  entry('Z Oensinge wett i schwümme; s Wasser söll warm sii.','Oensingen','swimming',null,{temperature:'warm_water'}),
  entry('Zum Schwimmen in Bern suche ich kühles Wasser und zwingend einen Innenbereich.','Bern','swimming',null,{temperature:'cool_water',area:{value:'indoor',modality:'REQUIRED'}}),
  entry('Schwümme z Solothurn, s Wasser mues chüel sii und dinne isch Pflicht.','Solothurn','swimming',null,{temperature:'cool_water',area:{value:'indoor',modality:'REQUIRED'}}),
  entry('Schwimmen in Zürich in warmem Wasser; draussen wäre schön, ist aber nicht zwingend.','Zürich','swimming',null,{temperature:'warm_water',area:{value:'outdoor',modality:'PREFERRED'}}),
  entry('Z Basel schwümme mit warmem Wasser, wenn möglich dusse, dinne wär au okay.','Basel','swimming',null,{temperature:'warm_water',area:{value:'outdoor',modality:'PREFERRED'}}),
 ]);
 family('sequence-same-place',[
  entry('In Aarau erst eine Ausstellung anschauen und anschliessend am gleichen Ort Kaffee trinken.','Aarau','exhibition',null,{secondGoal:'coffee',sequence:true,samePlace:true}),
  entry('Z Bern zerscht e Usstellig und denn grad det en Kafi näh.','Bern','exhibition',null,{secondGoal:'coffee',sequence:true,samePlace:true}),
  entry('In Luzern zuerst eine Ausstellung besuchen und danach Kaffee trinken; dafür darf ich den Ort wechseln.','Luzern','exhibition',null,{secondGoal:'coffee',sequence:true,samePlace:false}),
  entry('Z Zürich zerscht e Usstellig, denn en Kafi; für de Kafi derf ich woanders hi.','Zürich','exhibition',null,{secondGoal:'coffee',sequence:true,samePlace:false}),
  entry('Ausstellung und Kaffee in Basel müssen am selben Ort möglich sein, die Reihenfolge spielt keine Rolle.','Basel','exhibition',null,{secondGoal:'coffee',sequence:false,samePlace:true}),
  entry('Z Solothurn wett i e Usstellig und en Kafi am gliiche Ort; was zerscht chunnt isch egal.','Solothurn','exhibition',null,{secondGoal:'coffee',sequence:false,samePlace:true}),
 ]);
 family('location-intent',[
  entry('Ich fahre mit dem Zug nach Zug und möchte dort Kaffee trinken.','Zug','coffee'),
  entry('Mit em Zug gahni uf Zürich, det wett i es Bier trinke.','Zürich','beer'),
  entry('Gerade bin ich in Zürich. Mein gewünschtes Mittagessen ist aber in Zug.','Zug','lunch'),
  entry('Jetzt bini z Zug, de Kafi suech i aber z Zürich.','Zürich','coffee'),
  entry('Ich möchte in Riehen Kaffee trinken. Für die Anreise nehme ich den Zug.','Riehen','coffee'),
  entry('En Kafi z Rieche, hi chum i mit em Zug; en Bsuechstag hani no nöd gwählt.','Riehen','coffee'),
  entry('Mein Standort ist Bern; gesucht wird ein Bier in Baden, nicht in Bern.','Baden','beer'),
  entry('I bi z Luzern, zum Zmittag ässe wett i aber uf Aarau.','Aarau','lunch'),
 ]);
 family('group-age',[
  entry('Ein Museum in Zug für zwei Erwachsene und ein fünfjähriges Kind.','Zug','museum',null,{adults:2,ages:[5],groupTotal:3}),
  entry('Is Museum z Bern gönd 3 Erwachseni und es Chind vo 8 Jahr.','Bern','museum',null,{adults:3,ages:[8],groupTotal:4}),
  entry('Museum in Zürich für drei Erwachsene und zwei Kinder von vier und zehn Jahren.','Zürich','museum',null,{adults:3,ages:[4,10],groupTotal:5}),
  entry('Mir gönd z viert is Museum z Solothurn: 2 Erwachseni, zwei Chind vo 5 und 11 Jahr.','Solothurn','museum',null,{adults:2,ages:[5,11],groupTotal:4}),
  entry('Wir gehen zu zweit als Erwachsene ins Museum in Aarau. Die Kinder bleiben zu Hause.','Aarau','museum',null,{adults:2,ages:[],groupTotal:2}),
  entry('Z Luzern is Museum gönd nur mir zwei Erwachseni; üsi drü Chind chömed nöd mit.','Luzern','museum',null,{adults:2,ages:[],groupTotal:2}),
  entry('Wir sind vier, davon drei Erwachsene und ein Kind von neun Jahren, und suchen ein Museum in Basel.','Basel','museum',null,{adults:3,ages:[9],groupTotal:4}),
  entry('Fürs Museum z Olte sind mir 4 Persone: zwei Erwachseni und zwei Chind, 4 und 8 Jahr alt.','Olten','museum',null,{adults:2,ages:[4,8],groupTotal:4}),
 ]);
 family('context-no-extra-demand',[
  entry('Ein Museum in Bern, in dem ich mein mitgebrachtes Sandwich essen darf. Ein Essensangebot brauche ich nicht.','Bern','museum',null,{ownFood:true}),
  entry('Is Museum z Zug, mis Brot bring i selber mit und wett es det dörfe esse; öppis z chaufe bruuche mer nöd.','Zug','museum',null,{ownFood:true}),
  entry('Ich möchte in Baden Schach spielen. Lautstärke ist kein Ausschlusskriterium und das Budget ist noch offen.','Baden','chess'),
  entry('Schach spiele z Aarau; es derf luut sii und es Budget hani no nöd festgleit.','Aarau','chess'),
  entry('Wir möchten zu viert ins Museum in Zürich. Zwei sind vegan, essen wollen wir dort nichts; das Bier trinken wir erst zu Hause.','Zürich','museum',null,{groupTotal:4,irrelevantDiet:true,irrelevantDrink:true}),
  entry('Z viert is Museum z Basel. Zwei devo läbed vegan, z esse bruuche mer det nüt und s Bier gits dehei.','Basel','museum',null,{groupTotal:4,irrelevantDiet:true,irrelevantDrink:true}),
  entry('Ein Restaurant zum Essen in Luzern für vier Personen; vegane Gerichte müssen für unsere Gruppe verfügbar sein.','Luzern','restaurant',null,{groupTotal:4,vegan:true}),
  entry('Mir sind z viert und sueched z Rieche es Restaurant zum Esse mit vegane Gricht für üsi Gruppe.','Riehen','restaurant',null,{groupTotal:4,vegan:true}),
 ]);
 if(seeds.length!==100)throw Error('fresh_inventory');
 const refs=['2026-12-01T08:17:00.000Z','2026-12-31T22:45:00.000Z','2028-02-28T23:20:00.000Z','2027-03-27T23:45:00.000Z','2027-10-30T21:50:00.000Z','2027-05-17T11:30:00.000Z'];
 return seeds.map((seed,index)=>{
  const {query,city,goal,time,options:o}=seed;const hash=createHash('sha256').update(query).digest();
  const reference={now:refs[hash.readUInt32BE(0)%refs.length],timezone:'Europe/Zurich'};
  const food=goal==='lunch'||goal==='restaurant',drink=['coffee','beer'].includes(goal);
  const constraints={goal,city,noMeal:!food,noDrink:!drink&&!o.secondGoal,noRequiredDiet:!o.vegan,noBudget:true,openNoise:true,noTemperature:!o.temperature,...o};
  const facts=[F('place','location.destination',city)];
  facts.push(F('goal',drink?'food.drink':goal==='lunch'?'food.meal':['museum','restaurant'].includes(goal)?'offer.kind':'experience.activity',['museum','restaurant'].includes(goal)?goal.toUpperCase():goal,'REQUIRED',o.secondGoal?['a1']:[]));
  let entities,bindings;
  if(time)facts.push(F('visit','time.visit_intent',time));
  if(o.duration)facts.push(F('duration','time.duration',{amount:o.duration,operator:'LTE',unit:'MINUTES',measurementScope:'AVAILABLE_TOTAL',includes:['TRAVEL','ACTIVITY','RETURN']}));
  if(o.booking)facts.push(F('booking','participation.booking','spontaneous',o.booking));
  if(o.format)facts.push(F('format','participation.format',o.format.value,o.format.modality));
  if(o.temperature)facts.push(F('temperature','offer.temperature',o.temperature));
  if(o.area)facts.push(F('area','offer.area',o.area.value,o.area.modality));
  if(o.secondGoal){entities=[{id:'a1',kind:'ACTIVITY',label:'Ausstellung'},{id:'a2',kind:'ACTIVITY',label:'Kaffee'}];facts.push(F('second','food.drink',o.secondGoal,'REQUIRED',['a2']));bindings=[];if(o.sequence)bindings.push({kind:'SEQUENCE',factIds:['goal','second']});if(o.samePlace)bindings.push({kind:'SAME_PLACE',factIds:['goal','second']});}
  if(o.adults){if(o.groupTotal!==o.adults+o.ages.length)throw Error('fresh_group_arithmetic');entities=[{id:'g',kind:'GROUP',label:'Gesamtgruppe',members:['ga',...o.ages.map((_,i)=>'c'+i)]},{id:'ga',kind:'GROUP',label:'Erwachsene'},...o.ages.map((_,i)=>({id:'c'+i,kind:'PERSON',label:'Kind'}))];facts.push(F('adults','people.count',{amount:o.adults,operator:'EQ',unit:'PEOPLE'},'REQUIRED',['ga']),F('adultRole','people.relationship','adult','CONTEXT',['ga']));o.ages.forEach((age,i)=>facts.push(F('age'+i,'people.age',{amount:age,operator:'EQ',unit:'YEARS'},'CONTEXT',['c'+i]),F('child'+i,'people.relationship','child','CONTEXT',['c'+i])));}
  else if(o.groupTotal)facts.push(F('people','people.count',{amount:o.groupTotal,operator:'EQ',unit:'PEOPLE'}));
  if(o.ownFood)facts.push(F('permission','participation.permission','eigenes Essen erlaubt'));
  if(o.vegan)facts.push(F('vegan','food.diet','vegan'));
  if(o.irrelevantDiet)facts.push(F('dietContext','food.diet','vegan','CONTEXT'));
  if(o.irrelevantDrink)facts.push(F('drinkContext','food.drink','beer','CONTEXT'));
  const target={meaning:{...(entities?{entities}:{}),facts,...(bindings?{bindings}:{})}};
  const row={id:`fresh100-${String(index+1).padStart(3,'0')}`,split:'TEST',family:seed.family,locale:seed.locale,scenarioGroup:`fresh100-pair-${Math.floor(index/2)+1}`,query,reference,target,constraints,expectedTime:null,intent:time?r12TimeOperation(time):null,r12TimeValue:time,durationMinutes:o.duration??null,provenance:'HAND_AUTHORED_SYNTHETIC_FRESH100',independentHumanReview:false};
  let checked;try{checked=validateNuknukR12Search(target,row);}catch(error){throw Error(`fresh_gold_invalid:${row.id}:${error.message}`);}if(checked.search.requestState!=='EXECUTABLE')throw Error(`fresh_gold_invalid:${row.id}`);
  if(time)row.expectedTime=checked.resolutions[0].result;
  else if(!o.duration)row.expectations=constraints;
  const r10Facts=facts.filter(f=>f.key!=='time.visit_intent');
  if(time){const e=row.expectedTime;r10Facts.push(F('date','time.date',{date:e.date,operator:e.endDate?'GTE':'EQ',timezone:e.timezone}));if(e.endDate)r10Facts.push(F('dateEnd','time.date',{date:e.endDate,operator:'LTE',timezone:e.timezone}));if(e.time)r10Facts.push(F('clock','time.clock',{time:e.time,operator:'EQ',timezone:e.timezone}));}
  const oldTarget={meaning:{...target.meaning,facts:r10Facts}};if(validateNuknukCompactSearch(oldTarget,row).requestState!=='EXECUTABLE')throw Error(`fresh_r10_gold_invalid:${row.id}`);
  const request=buildNuknukR12SearchRequest(row),oldRequest=buildNuknukR10SearchRequest(row);
  row.target=orderForSchema(target,request.outputSchema,request.outputSchema);row.r10Target=orderForSchema(oldTarget,oldRequest.outputSchema,oldRequest.outputSchema);
  return row;
 });
}

export function evaluateFreshComparison(row,record,kind){
 const profile={kind:kind==='r10'?'r10':'r12',model:ALIASES[kind]};
 const base=evaluateTemporalAnswer(row,record,profile);if(base.stage!=='SEMANTIC')return base;
 try{
  const raw=JSON.parse(record.response.choices[0].message.content);
  const plan=kind==='r10'?validateNuknukCompactSearch(raw,row).plan:validateNuknukR12Search(raw,row).search.plan;
  const constraintPlan=row.intent||row.durationMinutes?{...plan,facts:plan.facts.filter(f=>!f.key.startsWith('time.'))}:plan;
  const extra=evaluateRepairFacts({...row,expectations:row.constraints},constraintPlan);
  return {...base,ok:base.ok&&extra.ok,checks:{...(base.checks??{}),...extra.checks},calendar:base.calendar};
 }catch(error){return {id:row.id,ok:false,stage:'VALIDATION',error:error.message};}
}

export async function freezeFreshComparison(out,forbiddenFile,warmupSource){
 const rows=freshComparisonCases(),normalize=q=>q.normalize('NFKC').trim().toLocaleLowerCase('de-CH');
 const forbidden=new Set(JSON.parse(await readFile(forbiddenFile,'utf8')).map(normalize));
 if(new Set(rows.map(r=>normalize(r.query))).size!==100||rows.some(r=>forbidden.has(normalize(r.query))))throw Error('fresh_query_overlap');
 for(const kind of ['r10','r13'])for(const row of rows){const target=kind==='r10'?row.r10Target:row.target;const score=evaluateFreshComparison(row,{status:200,response:{model:ALIASES[kind],choices:[{finish_reason:'stop',message:{content:JSON.stringify(target)}}]}},kind);if(!score.ok)throw Error(`fresh_gold_score:${kind}:${row.id}:${JSON.stringify(score)}`);}
 const warmup=JSON.parse((await readFile(warmupSource,'utf8')).trim().split('\n')[0]);if(warmup.split!=='TRAIN'||rows.some(r=>normalize(r.query)===normalize(warmup.query)))throw Error('train_only_warmup_required');
 await mkdir(out,{recursive:false});await writeFile(resolve(out,'cases.json'),JSON.stringify(rows)+'\n',{flag:'wx'});
 for(const kind of ['r10','r13']){
  const builder=kind==='r10'?buildNuknukR10SearchRequest:buildNuknukR12SearchRequest;
  const requests=rows.map(row=>{const p=builder(row);return {id:row.id,body:{model:ALIASES[kind],stream:false,temperature:0,max_tokens:2048,chat_template_kwargs:{enable_thinking:false},messages:[{role:'system',content:p.instructions},{role:'user',content:p.input}],response_format:{type:'json_schema',json_schema:{name:'nuknuk_compact_search',strict:true,schema:p.outputSchema}}}};});
  await writeFile(resolve(out,kind+'-requests.json'),JSON.stringify(requests)+'\n',{flag:'wx'});
  const p=builder(warmup);await writeFile(resolve(out,kind+'-warmup.json'),JSON.stringify({model:ALIASES[kind],stream:false,temperature:0,max_tokens:2048,chat_template_kwargs:{enable_thinking:false},messages:[{role:'system',content:p.instructions},{role:'user',content:p.input}],response_format:{type:'json_schema',json_schema:{name:'nuknuk_compact_search',strict:true,schema:p.outputSchema}}})+'\n',{flag:'wx'});
 }
 const freeze={kind:'FRESH100_PRODUCT_COMPARISON_V1',phase:'FRESH_TEST',mode:'FREE_GENERATION',holdoutStatus:'FRESH_LOCKED',cases:100,locales:{de:50,'de-CH':50},scenarioGroups:50,baselineProtocol:'r10',candidateProtocol:'r12',aliases:ALIASES,previousQueriesChecked:forbidden.size,casesSha256:createHash('sha256').update(await readFile(resolve(out,'cases.json'))).digest('hex'),modelSelection:'R10 live checkpoint128 versus R13 checkpoint268, selected before this test',devPrerequisiteWaivedForComparisonOnly:true,previousDevRegressionStillRecorded:true,promotionAuthorized:false,training:false,authorAwareOfEarlierDevFailures:true,independentHumanReview:false,populationRepresentativeClaimed:false};
 await writeFile(resolve(out,'freeze.json'),JSON.stringify(freeze,null,2)+'\n',{flag:'wx'});return freeze;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const[mode,a,b,c]=process.argv.slice(2);if(mode==='freeze')console.log(JSON.stringify(await freezeFreshComparison(resolve(a),resolve(b),resolve(c))));else throw Error('Usage: freeze output-directory forbidden-queries.json train-authored.jsonl');}
