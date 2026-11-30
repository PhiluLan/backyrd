import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateNuknukTime as calculate, parseNuknukTimeIntent as parse, resolveNuknukTemporalOutput as resolve, validateNuknukR11Search as validate } from '../dist/nuknuk-temporal.js';
const ref = now => ({ now, timezone: 'Europe/Zurich' });
const input = (query='In 90 Minuten in Zug Kaffee trinken.',now='2026-11-30T22:30:00Z') => ({query,reference:ref(now)});
const raw = () => ({timeIntents:[{factId:'time',intent:{kind:'MINUTES_FROM_NOW',minutes:90}}],meaning:{entities:[],facts:[{id:'place',key:'location.destination',value:{text:'Zug'},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]},{id:'coffee',key:'food.drink',value:{text:'coffee'},modality:'REQUIRED',basis:'EXPLICIT',subjectIds:[]},{id:'time',key:'time.original',value:{text:'In 90 Minuten'},modality:'CONTEXT',basis:'EXPLICIT',subjectIds:[]} ]}});
test('elapsed minutes cross midnight and calendar year using local dates',()=>{
 assert.deepEqual(calculate({kind:'MINUTES_FROM_NOW',minutes:90},ref('2026-12-31T22:45:00Z')),{date:'2027-01-01',time:'01:15',timezone:'Europe/Zurich'});
 assert.equal(calculate({kind:'MINUTES_FROM_NOW',minutes:120},ref('2066-01-08T16:41:00Z')).time,'19:41');
});
test('elapsed arithmetic follows DST, rather than adding local wall-clock hours',()=>{
 assert.equal(calculate({kind:'MINUTES_FROM_NOW',minutes:90},ref('2026-03-29T00:30:00Z')).time,'04:00');
 assert.equal(calculate({kind:'MINUTES_FROM_NOW',minutes:30},ref('2026-10-25T00:30:00Z')).time,'02:00');
 assert.equal(calculate({kind:'MINUTES_FROM_NOW',minutes:90},ref('2026-10-25T00:30:00Z')).time,'03:00');
});
test('tomorrow is a local calendar day; next weekday is strictly future including same weekday',()=>{
 assert.equal(calculate(parse('übermorgen'),ref('2028-02-28T23:30:00Z')).date,'2028-03-02');
 assert.equal(calculate(parse('nächsten Sonntag'),ref('2026-11-29T12:00:00Z')).date,'2026-12-06');
 assert.equal(calculate(parse('nächsten Montag'),ref('2026-11-30T12:00:00Z')).date,'2026-12-07');
 assert.equal(calculate(parse('am nächschte Sunntig'),ref('2026-11-30T12:00:00Z')).date,'2026-12-06');
});
test('month next year preserves a complete month, including leap years',()=>{
 assert.deepEqual(calculate(parse('im Februar nächstes Jahr'),ref('2027-12-31T10:00:00Z')),{date:'2028-02-01',endDate:'2028-02-29',timezone:'Europe/Zurich'});
});
test('ambiguous, negated and duration-context fragments cannot become a start delay',()=>{
 for(const phrase of ['nicht jetzt','90 Minuten Zeit','bis zum Zug','morgen oder übermorgen','in etwa 90 Minuten','im Februar','nächsten Sonntagabend'])assert.throws(()=>parse(phrase));
 assert.equal(parse('i 120 Minute').minutes,120);
 assert.equal(parse('in anderthalb Stunden').minutes,90);
});
test('resolved facts preserve modality, scope and logical alternatives without changing source',()=>{
 const value=raw();value.meaning.logic={kind:'ANY',strength:'REQUIRED',children:[{kind:'FACT',factId:'time'},{kind:'FACT',factId:'coffee'}]};
 const original=JSON.stringify(value),out=resolve(value,input());assert.equal(JSON.stringify(value),original);
 assert.equal(out.raw.meaning.facts.find(f=>f.id==='time').value.date,'2026-12-01');
 assert.equal(out.raw.meaning.facts.find(f=>f.key==='time.clock_start').value.time,'01:00');
 assert.deepEqual(out.raw.meaning.logic.children[0],{kind:'ALL',children:[{kind:'FACT',factId:'time'},{kind:'FACT',factId:'r11Time3'}]});
});
test('source evidence, concrete conflicts and duplicate markers fail closed',()=>{
 const value=raw();value.meaning.facts[2].value.text='in 120 Minuten';assert.throws(()=>resolve(value,input()),/source_binding/);
 const sub=raw();sub.meaning.facts[2].value.text='morgen';assert.throws(()=>resolve(sub,input('übermorgen in Zug Kaffee trinken.')),/source_binding/);
 const conflict=raw();conflict.meaning.facts.push({id:'bad',key:'time.clock_start',value:{time:'23:00'},subjectIds:[]});assert.throws(()=>resolve(conflict,input()),/competing_calendar/);
 const excluded=raw();excluded.meaning.facts[2].modality='EXCLUDED';assert.throws(()=>resolve(excluded,input()),/source_binding/);
 const duplicate=raw();duplicate.meaning.facts.push({...duplicate.meaning.facts[2],id:'duplicate'});duplicate.timeIntents.push({factId:'duplicate',intent:{kind:'MINUTES_FROM_NOW',minutes:90}});assert.throws(()=>resolve(duplicate,input()),/competing_relative/);
});
test('canonical backend validates the resolved plan and missing time never invents an intent',()=>{
 const out=validate(raw(),input());assert.equal(out.search.requestState,'EXECUTABLE');
 const no=raw();no.meaning.facts=no.meaning.facts.slice(0,2);no.timeIntents=[];assert.equal(resolve(no,input()).resolutions.length,0);
});
test('reference is required; there is no fallback to the machine clock',()=>{
 assert.throws(()=>calculate({kind:'NOW'},ref('yesterday')),/reference_invalid/);
 assert.throws(()=>calculate({kind:'MINUTES_FROM_NOW',minutes:-90},ref('2026-11-30T12:00:00Z')),/intent_invalid/);
 assert.throws(()=>calculate({kind:'NOW'},{now:'2026-11-30T12:00:00Z',timezone:'UTC'}),/reference_invalid/);
});

test('a source quote alone never becomes a visit requirement, and an altered intent is rejected',()=>{
 const context=raw();context.timeIntents=[];
 const result=resolve(context,input());assert.equal(result.resolutions.length,0);
 assert.equal(result.raw.meaning.facts[2].modality,'CONTEXT');
 const wrong=raw();wrong.timeIntents[0].intent.minutes=120;assert.throws(()=>resolve(wrong,input()),/intent_source_mismatch/);
 const missing=raw();delete missing.timeIntents;assert.throws(()=>resolve(missing,input()),/intent_list_required/);
 const foreign=raw();foreign.timeIntents[0].factId='missing';assert.throws(()=>resolve(foreign,input()),/intent_fact_missing/);
 assert.throws(()=>calculate({kind:'NOW'},ref('2027-02-30T12:00:00Z')),/reference_invalid/);
});

test('R11 is an explicit profile and keeps the existing audience and dialogue boundary',async()=>{
 const {selectProductNuknuk}=await import('../dist/product-nuknuk-provider.js');
 const base={provider:'nuknuk-personal',actorUserId:'tester',personalUserId:'tester',searchProfile:'r11',query:'In 90 Minuten in Zug Kaffee trinken.'};
 assert.equal(selectProductNuknuk(base),true);
 assert.equal(selectProductNuknuk({...base,actorUserId:'other'}),false);
 assert.equal(selectProductNuknuk({...base,query:'Ein Café in Zug. Ergänzung: Lieber morgen.'}),false);
});
