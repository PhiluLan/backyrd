import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import test from "node:test";
const records = new Map();
const reports = [];
let storageUnavailable = false;
const storage = {setItem: async (key,value) => { if(storageUnavailable) throw Error("offline"); records.set(key,value); },getItem:async key=>records.get(key)??null};
const source=fs.readFileSync(new URL("../lib/decision/productDecisionDiagnostics.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
const m={exports:{}};
new Function("exports","require",compiled)(m.exports,name=>{
 if(name==="@react-native-async-storage/async-storage")return {__esModule:true,default:storage};
 if(name==="expo-updates")return {updateId:"12345678-1234-4234-8234-123456789012"};
 if(name==="../analytics")return {reportAnalyticsError:async report=>{reports.push(report);}};
 throw Error("unexpected import "+name);
});
const {classifyDecisionFailure,recordDecisionFailure,readLastDecisionFailure}=m.exports;
test("wrapped native transport errors retain status without response bodies or credentials",()=>{
 const http={name:"FunctionsHttpError",message:"private-query-and-token",context:{status:401,body:"private"}};
 const outer={name:"DecisionProductUnavailableError",code:"decision_single_route_unavailable",cause:http};
 assert.deepEqual(classifyDecisionFailure(outer,"LOAD"),{phase:"LOAD",code:"decision_transport_http_failure",errorName:"FunctionsHttpError",httpStatus:401});
 assert.equal(classifyDecisionFailure({...outer,cause:{name:"FunctionsFetchError",message:"secret URL"}},"LOAD").code,"decision_transport_network_failure");
 assert.equal(classifyDecisionFailure({...outer,code:"private query",cause:null},"LOAD").code,"decision_unexpected_client_error");
});
test("display validation and unexpected native errors stay distinguishable",()=>{
 assert.equal(classifyDecisionFailure(new Error("wohin_primary_binding_invalid"),"DISPLAY").code,"wohin_primary_binding_invalid");
 assert.equal(classifyDecisionFailure(new TypeError("private query"),"DISPLAY").errorName,"TypeError");
 const cycle={name:"Error"};cycle.cause=cycle;
 assert.equal(classifyDecisionFailure(cycle,"REQUEST").code,"decision_unexpected_client_error");
});
test("last failure and existing analytics carry only bounded technical fields",async()=>{
 const error={name:"DecisionProductUnavailableError",code:"decision_request_transport_timeout",cause:new Error("private search and token")};
 await recordDecisionFailure(error,"LOAD");
 const last=await readLastDecisionFailure();
 assert.equal(last.code,"decision_request_transport_timeout");
 assert.equal(last.updateId,"12345678-1234-4234-8234-123456789012");
 assert.equal(reports.at(-1).error.message,"decision_request_transport_timeout");
 assert.equal(JSON.stringify([...records]).includes("private"),false);
 assert.equal(JSON.stringify(reports).includes("private"),false);
 const key=[...records.keys()][0];
 records.set(key,JSON.stringify({...last,occurredAt:"2020-01-01T00:00:00.000Z"}));
 assert.equal(await readLastDecisionFailure(),null);
 records.set(key,"invalid json");assert.equal(await readLastDecisionFailure(),null);
 storageUnavailable=true;
 await assert.doesNotReject(recordDecisionFailure(error,"LOAD"));
});


test("server reference and status survive local diagnostics without storing an exception payload",async()=>{
 const error={name:'DecisionProductUnavailableError',code:'decision_nuknuk_output_invalid',httpStatus:502,referenceId:'11111111-1111-4111-8111-111111111111',message:'private prompt'};
 storageUnavailable=false;await recordDecisionFailure(error,'LOAD');assert.equal((await readLastDecisionFailure()).referenceId,error.referenceId);assert.equal(reports.at(-1).context.reference_id,error.referenceId);
 const summary=classifyDecisionFailure(error,'LOAD');assert.equal(summary.referenceId,error.referenceId);assert.equal(summary.httpStatus,502);
 assert.equal(classifyDecisionFailure({...error,referenceId:'private'},'LOAD').referenceId,undefined);
 assert.equal(JSON.stringify(summary).includes('private'),false);
});

const copyModule={exports:{}};
new Function('exports',ts.transpileModule(fs.readFileSync(new URL('../lib/userFacingError.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(copyModule.exports);
test('technical failures offer manual recovery and never blame a clear wish',()=>{
 const {decisionFailureRecovery,userFacingError}=copyModule.exports;
 for(const code of ['decision_nuknuk_unresolved','decision_nuknuk_output_invalid','decision_nuknuk_meaning_invalid']){
  const recovery=decisionFailureRecovery({code});assert.match(recovery.message,/verheddert/);assert.equal(recovery.action,'RETRY');assert.equal(recovery.label,'Noch einmal versuchen');
  assert.doesNotMatch(recovery.message,/präzis|konkret|Ergänze|nicht.*verstand/);
 }
 assert.match(userFacingError({code:'decision_nuknuk_busy'}),/viel los/);
 assert.match(userFacingError({code:'decision_request_timeout'}),/zu lange/);
 for(const code of ['decision_service_unavailable','decision_single_route_unavailable']) {
  const recovery=decisionFailureRecovery({code});assert.match(recovery.message,/Bei der Suche hat’s gerade gehakt/);assert.doesNotMatch(recovery.message,/NukNuk.*nicht erreichbar/);assert.equal(recovery.action,'RETRY');
 }
 const unsupported=decisionFailureRecovery({code:'decision_unsupported_capability'});assert.equal(unsupported.action,'EDIT');assert.equal(unsupported.label,'Wunsch anpassen');
 assert.equal(decisionFailureRecovery(new Error('untrusted random provider text')),null);
});


test('bounded result recovery failure keeps the wish without claiming a network outage',()=>{
 const recovery=copyModule.exports.decisionFailureRecovery({code:'decision_request_recovery_unavailable',cause:{name:'FunctionsFetchError'}});
 assert.match(recovery.message,/Ergebnis/);assert.doesNotMatch(recovery.message,/Prüfe dein Netz|Verbindung.*weg/);assert.equal(recovery.action,'RETRY');
});
