/** R13/R14 use the same typed-time protocol and the existing product grading rubric. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {buildNuknukR12SearchRequest,validateNuknukR12Search} from '../../packages/decision-vnext-core/dist/nuknuk-r12-profile.js';
import {evaluateTemporalAnswer,evaluateRepairFacts} from './nuknuk-temporal-evaluate.mjs';
export const ALIASES={r13:'nuknuk-9b-swiss-compare-r13',r14:'nuknuk-9b-swiss-compare-r14',r15:'nuknuk-9b-swiss-compare-r15'};
export function evaluationRow(raw){
 if(raw.constraints)return {...raw,split:'DEV',id:'r14-regression-'+raw.id,previouslyExposed:true};
 const row=structuredClone(raw),facts=row.target.meaning.facts,e=row.expectations??{};
 const goal=facts.find(f=>['food.drink','food.meal','experience.activity','offer.kind'].includes(f.key));
 const second=facts.find(f=>f.id==='second');
 const constraints={goal:goal.value.text,city:facts.find(f=>f.key==='location.destination').value.text,noBudget:true,openNoise:true,noTemperature:!e.temperature,...e,
  ...(typeof e.format==='string'?{format:{value:e.format,modality:'REQUIRED'}}:{}),
  ...(second?{secondGoal:second.value.text}:{}),noMeal:!facts.some(f=>f.key==='food.meal'),noDrink:!facts.some(f=>f.key==='food.drink'),noRequiredDiet:true};
 row.constraints=constraints;
 row.durationMinutes=e.durationMinutes??null;
 if(row.intent||row.durationMinutes)delete row.expectations;else row.expectations=constraints;
 return row;
}
export function evaluateSwissComparison(row,record,kind){
 if(!Object.hasOwn(ALIASES,kind))throw Error('r14_comparison_kind_invalid');
 const base=evaluateTemporalAnswer(row,record,{kind:'r12',model:ALIASES[kind]});
 if(base.stage!=='SEMANTIC')return base;
 try{
  const plan=validateNuknukR12Search(JSON.parse(record.response.choices[0].message.content),row).search.plan;
  const constraintPlan=row.intent||row.durationMinutes?{...plan,facts:plan.facts.filter(f=>!f.key.startsWith('time.'))}:plan;
  const extra=evaluateRepairFacts({...row,expectations:row.constraints},constraintPlan);
  return {...base,ok:base.ok&&extra.ok,checks:{...(base.checks??{}),...extra.checks},calendar:base.calendar};
 }catch(error){return{id:row.id,ok:false,stage:'VALIDATION',error:error.message};}
}
export async function freezeSwissEvaluation(out,packageDir,previousCases,continuation=false){
 const kinds=continuation?['r14','r15']:['r13','r14'];
 const dev=(await readFile(resolve(packageDir,continuation?'test-authored.jsonl':'dev-authored.jsonl'),'utf8')).trim().split('\n').map(JSON.parse).map(evaluationRow);
 const previous=JSON.parse(await readFile(previousCases,'utf8'));
 const controls=previous.filter((_,i)=>i%5===0).map(evaluationRow);
 if(dev.length!==96||controls.length!==20)throw Error('r14_evaluation_inventory');
 const rows=[...dev,...controls];
 for(const row of rows)for(const kind of kinds){
  const result=evaluateSwissComparison(row,{status:200,response:{model:ALIASES[kind],choices:[{finish_reason:'stop',message:{content:JSON.stringify(row.target)}}]}},kind);
  if(!result.ok)throw Error('r14_gold_grading_failed:'+row.id+':'+JSON.stringify(result));
 }
 await mkdir(out,{recursive:false});await writeFile(resolve(out,'cases.json'),JSON.stringify(rows)+'\n',{flag:'wx'});
 for(const kind of kinds){
  const requests=rows.map(row=>{const p=buildNuknukR12SearchRequest(row);return{id:row.id,body:{model:ALIASES[kind],stream:false,temperature:0,max_tokens:2048,chat_template_kwargs:{enable_thinking:false},messages:[{role:'system',content:p.instructions},{role:'user',content:p.input}],response_format:{type:'json_schema',json_schema:{name:'nuknuk_compact_search',strict:true,schema:p.outputSchema}}}};});
  await writeFile(resolve(out,kind+'-requests.json'),JSON.stringify(requests)+'\n',{flag:'wx'});
 }
 const freeze={kind:continuation?'R15_SWISS_TEST_AND_EXPOSED_REGRESSION_V1':'R14_SWISS_DEV_AND_EXPOSED_REGRESSION_V1',cases:116,newSyntheticSwissDev:continuation?0:96,localHeldOutSyntheticTest:continuation?96:0,previouslyExposedRegressionCases:20,protocol:'r12',sameProtocolAndDecode:true,independentHumanReview:false,populationRepresentativeClaimed:false,training:false,productionActivation:false,casesSha256:createHash('sha256').update(await readFile(resolve(out,'cases.json'))).digest('hex')};
 await writeFile(resolve(out,'freeze.json'),JSON.stringify(freeze,null,2)+'\n',{flag:'wx'});return freeze;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const[out,p,c]=process.argv.slice(2);console.log(JSON.stringify(await freezeSwissEvaluation(resolve(out),resolve(p),resolve(c))));}
