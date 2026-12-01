import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import ts from 'typescript';
const require=createRequire(import.meta.url);
const dir=await mkdtemp(join(tmpdir(),'authoring-focus-contract-'));
const base=new URL('../../packages/world-knowledge-authoring-ui/src/',import.meta.url);
const runtime=new URL('../../packages/world-knowledge-core/dist/browser-runtime.js',import.meta.url).href;
for(const file of ['experience-authoring.ts','experience-answer-guidance.ts','own-answer.ts','ExperienceProperties.tsx']) {
 let output=ts.transpileModule(await readFile(new URL(file,base),'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 output=output.replaceAll("'@backyrd/world-knowledge-core/browser'",JSON.stringify(runtime)).replaceAll('"react"',JSON.stringify(pathToFileURL(require.resolve('react')).href)).replaceAll('"./own-answer"','"./own-answer.mjs"').replaceAll('"@backyrd/world-knowledge-core/browser"',JSON.stringify(runtime)).replaceAll('"./experience-authoring"','"./experience-authoring.mjs"').replaceAll('"./experience-answer-guidance"','"./experience-answer-guidance.mjs"').replaceAll('"react/jsx-runtime"',JSON.stringify(pathToFileURL(require.resolve('react/jsx-runtime')).href));
 await writeFile(join(dir,file.replace(/\.tsx?$/,'.mjs')),output);
}
const {Properties:PropertiesComponent}=await import(pathToFileURL(join(dir,'ExperienceProperties.mjs')).href);
const {createElement}=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
// Run hooks through React, while retaining the element tree and real handlers
// used by the existing scope/identity assertions.
function Properties(props){let tree;function Capture(){tree=PropertiesComponent(props);return null;}renderToStaticMarkup(createElement(Capture));return tree;}
const conditions={weekdays:[],dayparts:[],event:null,validFrom:null,validUntil:null};
const property=(key,value)=>({key,label:null,state:'KNOWN',value,conditions});
function buttons(node,result=[]){
 if(!node||typeof node!=='object')return result;
 if(Array.isArray(node)){node.forEach(item=>buttons(item,result));return result;}
 if(node.type==='button')result.push(node);
 buttons(node.props?.children,result);return result;
}
test('registration and membership choices save on the offer and retain unrelated and conditional facts',()=>{
 for(const [key,group,value] of [['participation.group_access','Einzeln oder als Gruppe anmelden?','Einzelanmeldung möglich'],['participation.subscription','Mitgliedschaft oder Abo nötig?','Ohne Mitgliedschaft oder Abo']]){
  const saved=[property('time.duration',60),{...property(key,'Bedingte Sonderregel'),conditions:{...conditions,weekdays:[6]}}];
  let next;
  const render=values=>Properties({category:'MUSEUM',scope:'OFFER',offerKind:'WORKSHOP',group,values,onChange(value){next=value;}});
  const choice=buttons(render(saved)).find(b=>b.props.children===value);assert.ok(choice);
  choice.props.onClick();assert.deepEqual(next.slice(0,2),saved);assert.equal(next[2].key,key);assert.equal(next[2].value,value);
  assert.equal(buttons(render(next)).find(b=>b.props.children===value).props['aria-pressed'],true);
  assert.deepEqual(saved[1].conditions.weekdays,[6]);
 }
});
test('pool temperature editor offers water evidence and keeps a historical heating answer',()=>{
 const saved=[property('offer.temperature','Beheizt')];let next;
 const root=Properties({category:'SPORT',scope:'AREA',areaKind:'POOL_AREA',group:'Wassertemperatur',values:saved,onChange(value){next=value;}});
 const choice=buttons(root).find(b=>b.props.children==='Warmes Wasser');assert.ok(choice);choice.props.onClick();
 assert.equal(next.length,2);assert.equal(next[0].value,'Beheizt');assert.equal(next[1].value,'Warmes Wasser');
});
function rows(values,group='Typische Dauer',offerKind='OTHER') {
 const root=Properties({category:'RESTAURANT',scope:'OFFER',offerKind,group,values,onChange(){}});
 const result=[];
 function visit(node){if(!node||typeof node!=='object')return;if(Array.isArray(node)){node.forEach(visit);return;}if(node.props?.className==='wk-experience-property')result.push(node);visit(node.props?.children);}
 visit(root);return result;
}
test('blank numeric and named answers keep their React identity through first and later edits',()=>{
 for(const [group,kind,key,first,later] of [['Typische Dauer','OTHER','time.duration',3,30],['Gerichte und Spezialitäten','LUNCH','food.dish','P','Pad Thai']]) {
  const blank=rows([],group,kind);assert.equal(blank.length,1);
  assert.equal(rows([property(key,first)],group,kind)[0].key,blank[0].key);
  assert.equal(rows([property(key,later)],group,kind)[0].key,blank[0].key);
  assert.equal(rows([property(key,null)],group,kind)[0].key,blank[0].key);
 }
});
test('adding or removing another question does not replace existing inputs',()=>{
 const duration=property('time.duration',60),other=property('participation.minimum_age',4);
 assert.equal(rows([other,duration])[0].key,rows([duration])[0].key);
 assert.equal(rows([other])[0].key,rows([other,duration])[0].key);
});
test('multiple answers have distinct identities independent of unrelated global positions',()=>{
 const first=property('food.dish','Pad Thai'),second=property('food.dish','Pizza'),other=property('food.drink','Bier');
 const keys=rows([first,second],'Gerichte und Spezialitäten','LUNCH').map(row=>row.key);
 assert.equal(new Set(keys).size,2);
 assert.deepEqual(rows([other,first,second],'Gerichte und Spezialitäten','LUNCH').map(row=>row.key),keys);
});

function inputs(node,result=[]){
 if(!node||typeof node!=='object')return result;
 if(Array.isArray(node)){node.forEach(item=>inputs(item,result));return result;}
 if(node.type==='input')result.push(node);
 inputs(node.props?.children,result);return result;
}
test('editing an existing nonstandard formulation retains scope, conditions and every unrelated value',()=>{
 const scoped={...property('offer.feature','Besonderer Tisch'),conditions:{...conditions,weekdays:[6],event:'Workshop'}};
 // Conditional rows use the same editor; an unconditional legacy formulation
 // gets a directly editable input instead of a read-only blockquote.
 const original=[property('offer.feature','Besonderer Tisch'),property('participation.booking','Empfohlen'),{key:'custom.detail',label:'Hinweis',state:'KNOWN',value:'Unverändert',conditions:scoped.conditions}];
 let changed;
 const root=Properties({category:'MUSEUM',scope:'OFFER',offerKind:'PERMANENT_EXHIBITION',group:'Besondere Ausstattung',values:original,onChange(value){changed=value;}});
 const input=inputs(root).find(item=>item.props['aria-label']==='Besondere Ausstattung zusätzliche Formulierung 1');
 assert.ok(input,'stored structured fields remain editable outside their preferred new-entry scope');
 input.props.onChange({target:{value:'Besonderer Arbeitstisch'}});
 assert.deepEqual(changed,[{...original[0],value:'Besonderer Arbeitstisch'},...original.slice(1)]);
 assert.equal(original[0].value,'Besonderer Tisch');
});
test('free notes keep their label, value and conditions editable without replacing other facts',()=>{
 const original=[{key:'custom.detail',label:'Treffpunkt',state:'KNOWN',value:'Seiteneingang',conditions:{...conditions,weekdays:[2]}},property('participation.booking','Erforderlich')];
 let changed;
 const root=Properties({category:'MUSEUM',scope:'OFFER',offerKind:'WORKSHOP',group:'Zusätzliche Hinweise',values:original,onChange(value){changed=value;}});
 const controls=inputs(root);
 controls.find(item=>item.props['aria-label']==='Treffpunkt Formulierung').props.onChange({target:{value:'Linker Seiteneingang'}});
 assert.deepEqual(changed,[{...original[0],value:'Linker Seiteneingang'},original[1]]);
 controls.find(item=>item.props['aria-label']==='Hinweis 1 Bezeichnung').props.onChange({target:{value:'Eingang'}});
 assert.deepEqual(changed,[{...original[0],label:'Eingang'},original[1]]);
});

test('conditional formulations can be corrected without losing their exact validity',()=>{
 const original=[{...property('offer.feature','Beamer'),conditions:{...conditions,weekdays:[6],event:'Workshop',validFrom:'2026-11-01',validUntil:'2026-12-01'}}];
 let changed;
 const root=Properties({category:'MUSEUM',scope:'OFFER',offerKind:'WORKSHOP',group:'Besondere Ausstattung',values:original,onChange(value){changed=value;}});
 const input=inputs(root).find(item=>item.props['aria-label']==='Besondere Ausstattung bedingte Formulierung 1');
 assert.ok(input);
 input.props.onChange({target:{value:'Beamer mit Leinwand'}});
 assert.deepEqual(changed,[{...original[0],value:'Beamer mit Leinwand'}]);
});

test('a preset single answer replaces its own-text alternative without removing conditional or unrelated facts',()=>{
 const old=property('participation.booking','Nach telefonischer Absprache');
 const conditional={...property('participation.booking','Erforderlich'),conditions:{...conditions,weekdays:[6]}};
 const other=property('food.drink','Kaffee');let next;
 const tree=Properties({category:'RESTAURANT',scope:'OFFER',offerKind:'CAFE',group:'Reservation erforderlich?',values:[old,conditional,other],onChange(value){next=value;}});
 buttons(tree).find(button=>button.props.children==='Nicht erforderlich').props.onClick();
 assert.deepEqual(next,[conditional,other,property('participation.booking','Nicht erforderlich')]);
});
