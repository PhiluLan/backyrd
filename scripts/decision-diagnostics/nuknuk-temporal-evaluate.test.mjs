import test from 'node:test';
import assert from 'node:assert/strict';
import { temporalCases } from './nuknuk-temporal-cases.mjs';
import { evaluateTemporalAnswer, freezeEvaluation } from './nuknuk-temporal-evaluate.mjs';

const allCases = temporalCases();
const rows = allCases.filter(row => row.split === 'TEST');
const profile = { kind: 'r11', model: 'nuknuk-9b-r11' };
function record(target) {
  return { status: 200, response: { model: profile.model, choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(target) } }] } };
}

test('the frozen semantic rubric accepts the independently checked authored inventory', () => {
  assert.equal(rows.length, 144);
  for (const row of rows) assert.equal(evaluateTemporalAnswer(row, record(row.target), profile).ok, true, row.id);
});

test('a correct calendar does not excuse the wrong city or activity', () => {
  const row = rows.find(row => row.family === 'now');
  for (const [key, text] of [['location.destination', 'Bern'], ['food.drink', 'coffee']]) {
    const target = structuredClone(row.target);
    target.meaning.facts.find(fact => fact.key === key).value.text = text;
    assert.equal(evaluateTemporalAnswer(row, record(target), profile).ok, false);
  }
});

test('a source quote without the typed visit-time intent cannot stand in for now', () => {
  const row = rows.find(row => row.family === 'now');
  const target = structuredClone(row.target);
  target.timeIntents = [];
  assert.equal(evaluateTemporalAnswer(row, record(target), profile).ok, false);
});

test('wrong elapsed minutes and a missing return journey fail the focused rubric', () => {
  const row = rows.find(row => row.family === 'plus-90');
  const wrong = structuredClone(row.target);
  wrong.timeIntents[0].intent.minutes = 120;
  assert.equal(evaluateTemporalAnswer(row, record(wrong), profile).ok, false);
  const duration = rows.find(row => row.family === 'duration-not-delay');
  const incomplete = structuredClone(duration.target);
  incomplete.meaning.facts.find(fact => fact.key === 'time.duration').value.includes = ['TRAVEL'];
  assert.equal(evaluateTemporalAnswer(duration, record(incomplete), profile).ok, false);
});

test('truncated and different-model completions are never accepted', () => {
  const row = rows[0];
  const truncated = record(row.target);
  truncated.response.choices[0].finish_reason = 'length';
  assert.equal(evaluateTemporalAnswer(row, truncated, profile).ok, false);
  const different = record(row.target);
  different.response.model = 'nuknuk-9b-r10';
  assert.equal(evaluateTemporalAnswer(row, different, profile).ok, false);
});


test('the user-approved today default also applies to a pure duration budget', () => {
  const row = rows.find(row => row.family === 'duration-not-delay');
  const target = structuredClone(row.target);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(row.reference.now));
  const date = { id: 'defaultToday', key: 'time.date', value: { date: today, operator: 'EQ', timezone: 'Europe/Zurich' }, modality: 'REQUIRED', basis: 'INFERRED', subjectIds: [] };
  target.meaning.facts.push(date);
  assert.equal(evaluateTemporalAnswer(row, record(target), profile).ok, true);
  date.value.date = '2000-01-01';
  assert.equal(evaluateTemporalAnswer(row, record(target), profile).ok, false);
});


test('DEV preflight freezes the full inventory including both negative families', async () => {
  const { mkdtemp, writeFile, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = await mkdtemp(join(tmpdir(),'nuknuk-dev-'));
  try {
    const dev = allCases.filter(row=>row.split==='DEV');
    await writeFile(join(root,'dev-authored.jsonl'),dev.map(row=>JSON.stringify(row)).join('\n')+'\n');
    const out=join(root,'evaluation');
    assert.equal((await freezeEvaluation(root,null,out,'DEV')).cases,96);
    const cases=JSON.parse(await readFile(join(out,'cases.json'),'utf8'));
    assert.equal(cases.filter(row=>row.family==='duration-not-delay').length,6);
    assert.equal(cases.filter(row=>row.family==='negated-delay').length,6);
    assert.deepEqual([...new Set(cases.map(row=>row.locale))].sort(),['de','de-CH']);
    assert.equal(JSON.parse(await readFile(join(out,'r11-requests.json'),'utf8')).length,96);
    await writeFile(join(root,'dev-authored.jsonl'),dev.slice(0,16).map(row=>JSON.stringify(row)).join('\n')+'\n');
    await assert.rejects(freezeEvaluation(root,null,join(root,'partial'),'DEV'),/inventory_changed/);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('R13 DEV changes only the model alias and retains the R12 interface',async()=>{
 const {mkdtemp,writeFile,readFile,rm}=await import('node:fs/promises'),{tmpdir}=await import('node:os'),{join}=await import('node:path'),{repairCases}=await import('./nuknuk-r12-cases.mjs');
 const root=await mkdtemp(join(tmpdir(),'nuknuk-r13-freeze-'));
 try{
  const dev=repairCases().filter(r=>r.split==='DEV');await writeFile(join(root,'dev-authored.jsonl'),dev.map(r=>JSON.stringify(r)).join('\n')+'\n');
  const out=join(root,'evaluation');await freezeEvaluation(root,null,out,'DEV',{repair:true,candidateKind:'r13',modelSelection:'checkpoint268 a priori'});
  const freeze=JSON.parse(await readFile(join(out,'freeze.json'),'utf8')),before=JSON.parse(await readFile(join(out,'r10-requests.json'),'utf8')),after=JSON.parse(await readFile(join(out,'r13-requests.json'),'utf8'));
  assert.equal(freeze.candidateProtocol,'r12');assert.equal(freeze.candidateKind,'r13');assert.equal(freeze.maxCandidatePauseSeconds,3900);
  assert.equal(after.length,128);for(let i=0;i<128;i++){assert.equal(after[i].body.model,'nuknuk-9b-r13');assert.deepEqual({...after[i].body,model:'nuknuk-9b-r10'},before[i].body);}
 }finally{await rm(root,{recursive:true,force:true});}
});
