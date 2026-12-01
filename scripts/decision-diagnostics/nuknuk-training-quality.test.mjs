import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTrainingQuality, pairedTail, QUALITY_POLICY } from './nuknuk-training-quality.mjs';

function phase(split) {
  const cases = QUALITY_POLICY.families.flatMap(family => Array.from({length: 4}, (_, i) => ({id: `${split}-${family}-${i}`, family, split, scenarioGroup: `${split}-${family}-${Math.floor(i/2)}`, query: `${split} ${family} case ${i}`, locale: i % 2 ? 'de-CH' : 'de'})));
  return {mode: 'FREE_GENERATION', transportErrors: {baseline:0,candidate:0}, holdoutStatus: split === 'TEST' ? 'FRESH_LOCKED' : 'DEV', cases,
    baseline: cases.map((c, i) => ({id: c.id, ok: i % 4 !== 0})), candidate: cases.map(c => ({id: c.id, ok: true}))};
}
function evidence() {
  return {dev: phase('DEV'), test: phase('TEST'), controls: {baseline: [{id:'control',status:'PASS'}], candidate: [{id:'control',status:'PASS'}]},
    latency: {baseline: {meanSeconds:10,p95Seconds:12}, candidate: {meanSeconds:10,p95Seconds:12}}};
}

test('paired evidence needs more than equal or noisy wins and losses', () => {
  assert.equal(pairedTail(0,0), 1);
  assert.ok(Math.abs(pairedTail(25,25) - 0.5561375863296085) < 1e-12);
  assert.ok(Math.abs(pairedTail(9,1) - 11/1024) < 1e-12);
  assert.ok(Math.abs(pairedTail(10,0) - 1/1024) < 1e-12);
});

test('complete fresh free-generation gain without regressions is eligible, never auto-activated', () => {
  const result = assessTrainingQuality(evidence());
  assert.equal(result.eligibleForPromotion, true);
  assert.equal(result.automaticActivation, false);
});

test('lower loss, absent DEV or a reused test never establishes improvement', () => {
  for (const modify of [e => {delete e.dev;}, e => {e.dev.mode='TEACHER_FORCED';}, e => {e.test.holdoutStatus='EXPOSED_REGRESSION';}]) {
    const input=evidence(); modify(input);
    assert.equal(assessTrainingQuality(input).eligibleForPromotion, false);
  }
});

test('equal score or a family regression blocks promotion despite other wins', () => {
  const equal=evidence(); equal.test.candidate=structuredClone(equal.test.baseline);
  assert.equal(assessTrainingQuality(equal).eligibleForPromotion, false);
  const regression=evidence(); regression.test.candidate.slice(0,4).forEach(r=>r.ok=false);
  assert.ok(assessTrainingQuality(regression).reasons.includes('TEST_FAMILY_REGRESSION:now'));
});

test('missing negatives, Swiss coverage, duplicates and partial responses fail closed', () => {
  for (const modify of [e=>{e.dev.cases=e.dev.cases.slice(0,16);},e=>{e.dev.cases.forEach(r=>r.locale='de');},e=>{e.test.candidate.pop();},e=>{e.test.candidate[1]=e.test.candidate[0];}]) {
    const input=evidence();modify(input);assert.equal(assessTrainingQuality(input).eligibleForPromotion,false);
  }
});

test('new control failures, unresolved review and excessive tail latency block promotion', () => {
  for(const modify of [e=>{e.controls.candidate[0].status='FAIL';},e=>{e.controls.candidate[0].status='REVIEW';},e=>{e.latency.candidate.p95Seconds=14;}]){
    const input=evidence();modify(input);assert.equal(assessTrainingQuality(input).eligibleForPromotion,false);
  }
});


test('transport failures and reusing a DEV query in TEST cannot establish a gain', () => {
  const failed=evidence(); failed.test.transportErrors.baseline=1;
  assert.equal(assessTrainingQuality(failed).eligibleForPromotion,false);
  const overlap=evidence(); overlap.test.cases[0].query=overlap.dev.cases[0].query;
  assert.ok(assessTrainingQuality(overlap).reasons.includes('DEV_TEST_OVERLAP'));
});


test('near variants do not count as independent evidence of improvement', () => {
  const input=evidence(); input.test.cases.forEach(row=>row.scenarioGroup='same-scenario');
  const result=assessTrainingQuality(input);
  assert.equal(result.test.scenarioImproved,1);
  assert.equal(result.test.pairedScenarioTailProbability,0.5);
  assert.equal(result.eligibleForPromotion,false);
});

test('the evidence builder rejects altered raw files before grading them', async () => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { contentHash } = await import('../../packages/decision-vnext-core/dist/canonical.js');
  const { buildTrainingEvidence } = await import('./nuknuk-training-quality.mjs');
  const root = await mkdtemp(join(tmpdir(), 'nuknuk-quality-'));
  try {
    const cases = phase('TEST').cases;
    await writeFile(join(root,'cases.json'),JSON.stringify(cases));
    await writeFile(join(root,'freeze.json'),JSON.stringify({casesHash:contentHash(cases)}));
    await writeFile(join(root,'r10-receipt.json'),JSON.stringify({completed:cases.length,requestsSha256:'changed',responsesSha256:'changed'}));
    await writeFile(join(root,'r10-requests.json'),'[]');
    await writeFile(join(root,'r10-responses.jsonl'),'');
    await assert.rejects(buildTrainingEvidence(null,root),/native_receipt_changed_or_incomplete/);
  } finally { await rm(root,{recursive:true,force:true}); }
});


test('a ceiling-level DEV tie does not prevent a genuine fresh TEST gain', () => {
  const input=evidence(); input.dev.baseline=structuredClone(input.dev.candidate);
  assert.equal(assessTrainingQuality(input).eligibleForPromotion,true);
});

test('R12 requires all fifteen DEV groups and cannot use DEV alone as release evidence',async()=>{
 const {REPAIR_QUALITY_POLICY,assessDevReadiness}=await import('./nuknuk-training-quality.mjs');
 const input={policyVersion:REPAIR_QUALITY_POLICY.version,dev:phase('DEV')};
 assert.equal(assessDevReadiness(input).testAllowed,false);
 for(const family of REPAIR_QUALITY_POLICY.families.slice(8))for(let i=0;i<2;i++){
  const row={id:`DEV-${family}-${i}`,family,split:'DEV',scenarioGroup:`DEV-${family}`,query:`DEV ${family} ${i}`,locale:i?'de-CH':'de'};
  input.dev.cases.push(row);input.dev.baseline.push({id:row.id,ok:false});input.dev.candidate.push({id:row.id,ok:true});
 }
 assert.equal(assessDevReadiness(input).testAllowed,true);
 assert.equal(assessDevReadiness(input).eligibleForPromotion,false);
 input.dev.candidate[1].ok=false;assert.equal(assessDevReadiness(input).testAllowed,true);
 input.dev.candidate[2].ok=false;assert.equal(assessDevReadiness(input).testAllowed,false);
 assert.equal(assessTrainingQuality(input).eligibleForPromotion,false);
});

test('continuation keeps parent gains and must fix all four CTO controls',async()=>{
 const {CONTINUATION_QUALITY_POLICY,assessDevReadiness}=await import('./nuknuk-training-quality.mjs');
 const e=evidence();e.policyVersion=CONTINUATION_QUALITY_POLICY.version;
 for(const phase of [e.dev,e.test])for(const family of CONTINUATION_QUALITY_POLICY.families.slice(8))for(let i=0;i<2;i++){
  const split=phase===e.dev?'DEV':'TEST',row={id:`${split}-${family}-${i}`,family,split,scenarioGroup:`${split}-${family}`,query:`${split} ${family} ${i}`,locale:i?'de-CH':'de'};phase.cases.push(row);phase.baseline.push({id:row.id,ok:false});phase.candidate.push({id:row.id,ok:true});
 }
 e.parentDev=structuredClone(e.dev);
 for(const id of CONTINUATION_QUALITY_POLICY.requiredControls){e.controls.baseline.push({id,status:'FAIL'});e.controls.candidate.push({id,status:'PASS'});}
 assert.equal(assessTrainingQuality(e).eligibleForPromotion,true);assert.equal(assessDevReadiness(e).testAllowed,true);
 const missing=structuredClone(e);delete missing.parentDev;assert.equal(assessDevReadiness(missing).testAllowed,false);
 const regression=structuredClone(e);regression.dev.candidate[1].ok=false;assert.ok(assessDevReadiness(regression).reasons.includes('DEV_PARENT_FAMILY_REGRESSION:now'));
 const unfixed=structuredClone(e);unfixed.controls.candidate.at(-1).status='FAIL';assert.ok(assessTrainingQuality(unfixed).reasons.includes('REQUIRED_CONTROL_NOT_FIXED:cto-10-sequence-same-place'));
});

test('R13 evidence reads its unchanged interface and pins the real parent receipt',async()=>{
 const {mkdtemp,mkdir,writeFile,readFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{createHash}=await import('node:crypto');
 const {repairCases}=await import('./nuknuk-r12-cases.mjs'),{contentHash}=await import('../../packages/decision-vnext-core/dist/canonical.js'),{buildTrainingEvidence}=await import('./nuknuk-training-quality.mjs');
 const base=await mkdtemp(join(tmpdir(),'nuknuk-fixture-evidence-')),parent=join(base,'parent'),current=join(base,'current'),row=repairCases().find(r=>r.split==='DEV'&&r.family==='plus-90'),cases=[row],hash=v=>createHash('sha256').update(v).digest('hex');
 async function native(root,kind,adapter){
  const body={model:'nuknuk-9b-'+kind},requests=JSON.stringify([{id:row.id,body}])+'\n',records=JSON.stringify({id:row.id,requestSha256:hash(JSON.stringify(body)),seconds:1,status:200,response:{model:body.model,choices:[{finish_reason:'stop',message:{content:JSON.stringify(row.target)}}]}})+'\n';
  await writeFile(join(root,kind+'-requests.json'),requests);await writeFile(join(root,kind+'-responses.jsonl'),records);await writeFile(join(root,kind+'-receipt.json'),JSON.stringify({fixture:true,completed:1,adapterSha256:adapter,requestsSha256:hash(requests),responsesSha256:hash(records)}));
 }
 try{
  for(const root of [parent,current]){await mkdir(root);await writeFile(join(root,'cases.json'),JSON.stringify(cases));}
  await writeFile(join(parent,'freeze.json'),JSON.stringify({casesHash:contentHash(cases),candidateKind:'r12',baselineProtocol:'r12',policyVersion:'nuknuk.training-quality@2'}));await native(parent,'r10','baseline-adapter');await native(parent,'r12','parent-adapter');
  await writeFile(join(current,'freeze.json'),JSON.stringify({casesHash:contentHash(cases),candidateKind:'r13',candidateProtocol:'r12',baselineProtocol:'r12',policyVersion:'nuknuk.training-quality@3',parentDevRoot:parent,parentDevKind:'r12',parentDevReceiptSha256:hash(await readFile(join(parent,'r12-receipt.json'))),parentDevAdapterSha256:'parent-adapter'}));await native(current,'r10','baseline-adapter');await native(current,'r13','child-adapter');
  const evidence=await buildTrainingEvidence(current,null);assert.equal(evidence.policyVersion,'nuknuk.training-quality@3');assert.equal(evidence.dev.candidate[0].ok,true);assert.equal(evidence.parentDev.candidate[0].ok,true);assert.equal(evidence.bindings['PARENT_DEV-r12'].adapterSha256,'parent-adapter');
  const receipt=JSON.parse(await readFile(join(parent,'r12-receipt.json'),'utf8'));await writeFile(join(parent,'r12-receipt.json'),JSON.stringify({...receipt,changed:true}));await assert.rejects(buildTrainingEvidence(current,null),/parent_dev_receipt_changed/);
 }finally{await rm(base,{recursive:true,force:true});}
});
