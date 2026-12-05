import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=readFileSync(new URL('../../supabase/functions/_shared/safety/orchestrator.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {orchestrate,detectLocalPolicy,isModerationResult,parseImageSymbolSignal}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const clean={flagged:false,categories:{harassment:false,sexual:false},category_scores:{harassment:.028,sexual:.381}};
for(const status of ['shadow','active']){
 for(const text of ['Alles schlampen und fotzen','Ihr seid Arschlöcher!','Diese Wichser','F.O.T.Z.E.N','f0tzen','F\u200botzen','S C H L A M P E N']){
  test(`${status}: missed German abuse requires human review: ${text}`,()=>{
   const d=orchestrate({result:clean,policy:{status},contentType:'review',textContent:text});
   assert.equal(d.caseStatus,'needs_review');assert.equal(d.finalAction,'allow_log');
   assert.ok(d.reasonCodes.includes('GERMAN_ABUSIVE_LANGUAGE'));assert.ok(d.reasonCodes.includes('HUMAN_CONTEXT_REQUIRED'));
  });
 }
}
for(const text of ['Das Essen war scheisse und viel zu teuer.','Unfreundlicher Service, nie wieder.','Schlamperei beim Abräumen.','Fotzenberger Strasse','Sehr enttäuschend, keine Empfehlung.','Keine Haustiere; Reservation erforderlich.']){
 test(`legitimate criticism/context not classified by substring: ${text}`,()=>{
  assert.equal(detectLocalPolicy(text).matched,false);
 });
}
test('quotation is routed for context, never automatically punished',()=>{
 const d=orchestrate({result:clean,policy:{status:'active'},contentType:'review',textContent:'Ich wurde als Fotze beschimpft.'});
 assert.equal(d.caseStatus,'needs_review');assert.equal(d.finalAction,'allow_log');
});
test('a local insult never masks a severe threat',()=>{
 const d=orchestrate({result:{flagged:true,categories:{'harassment/threatening':true},category_scores:{'harassment/threatening':.99}},policy:{status:'active'},contentType:'review',textContent:'Wichser'});
 assert.equal(d.category,'harassment_threatening');assert.equal(d.severity,5);assert.equal(d.caseStatus,'needs_review');
});
test('provider result requires real booleans and bounded finite scores',()=>{
 assert.equal(isModerationResult(clean),true);
 for(const value of [null,{},[],{...clean,flagged:'false'},{...clean,categories:{}},{...clean,category_scores:{}},{...clean,category_scores:{harassment:NaN}},{...clean,category_scores:{harassment:1.1}},{...clean,category_scores:{harassment:-1}}])assert.equal(isModerationResult(value),false);
});

for(const text of ['Ausländer erhalten keinen Zutritt. Dresscode ist gepflegt.','Dresscode: keine Muslime willkommen, wir bedienen keine Muslime.','Juden werden nicht bedient; keine Haustiere.'])test(`access-rule wording cannot suppress discrimination: ${text}`,()=>assert.equal(detectLocalPolicy(text).matched,true));
for(const text of ['Keine Haustiere. Rollstuhlfahrer sind herzlich willkommen.','Einlass ab 18 Jahren, geschlossene Gesellschaft.'])test(`legitimate admission context remains allowed: ${text}`,()=>assert.equal(detectLocalPolicy(text).matched,false));
test('educational symbol context does not become automatic misconduct',()=>{
 const d=orchestrate({result:{flagged:false,categories:{hate:false},category_scores:{hate:.001}},policy:{status:'active'},contentType:'moment',hasImages:true,imageSymbolSignal:{checked:true,matched:true,category:'hate_symbol',confidence:.99,symbols:[],context:'historical',reasonCodes:[]}});
 assert.equal(d.caseStatus,'decided');assert.equal(d.finalAction,'allow');
});

test('symbol classifier rejects missing, stringified and invalid clean evidence',()=>{
 const valid={matched:false,category:'none',confidence:.9,context:'none',symbols:[],reason_codes:[]};
 assert.equal(parseImageSymbolSignal(valid).checked,true);
 for(const value of [{},{...valid,matched:'false'},{...valid,confidence:NaN},{...valid,category:'invented'},{...valid,matched:true},{...valid,symbols:[{}]}])assert.equal(parseImageSymbolSignal(value),null);
});
