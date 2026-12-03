import { contentHash } from './canonical.js';
import { buildNuknukR10SearchRequest } from './nuknuk-r10-profile.js';
import { materializeNuknukTimeIntents, type NuknukTimeIntent } from './nuknuk-temporal.js';
import { validateNuknukCompactSearch } from './nuknuk-understanding.js';
import type { LibrarianReference } from './product-luna-librarian.js';

export const NUKNUK_R12_PROFILE = 'nuknuk.visit-time-fact@1' as const;
const key = 'time.visit_intent';
const weekdays = ['MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'] as const;
const months = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'] as const;
type Obj = Record<string,unknown>;
const obj = (v:unknown):v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
function fail(code:string):never { throw Error(`nuknuk_r12_${code}`); }

/** Typed meaning only. No full-query regex, invented quotation, or model date arithmetic. */
export function r12TimeOperation(value:unknown):NuknukTimeIntent {
  if (!obj(value) || typeof value.kind !== 'string') return fail('intent_invalid');
  const fields:Record<string,readonly string[]> = {NOW:['kind'],DAYS_FROM_TODAY:['kind','days'],MINUTES_FROM_NOW:['kind','minutes'],NEXT_WEEKDAY:['kind','weekday'],MONTH_NEXT_YEAR:['kind','month']};
  const expected=fields[value.kind];
  if (!expected || Object.keys(value).length!==expected.length || Object.keys(value).some(k=>!expected.includes(k))) return fail('intent_fields_invalid');
  if (value.kind==='NOW') return {kind:'NOW'};
  if (value.kind==='DAYS_FROM_TODAY' && Number.isSafeInteger(value.days) && Number(value.days)>=0 && Number(value.days)<=2) return {kind:'DAYS_FROM_TODAY',days:Number(value.days)};
  if (value.kind==='MINUTES_FROM_NOW' && Number.isSafeInteger(value.minutes) && Number(value.minutes)>0 && Number(value.minutes)<=10080) return {kind:'MINUTES_FROM_NOW',minutes:Number(value.minutes)};
  if (value.kind==='NEXT_WEEKDAY') {
    const index=weekdays.findIndex(day=>day===value.weekday);
    if(index>=0)return {kind:'NEXT_WEEKDAY',isoWeekday:index+1};
  }
  if (value.kind==='MONTH_NEXT_YEAR') {
    const index=months.findIndex(month=>month===value.month);
    if(index>=0)return {kind:'MONTH_OF_YEAR',month:index+1,yearOffset:1};
  }
  return fail('intent_parameter_invalid');
}

/** A dedicated fact is the explicit visit-time assertion. Context quotes stay context.
 * Unlike R11, R12 has no second list of generated foreign keys or quotation promise.
 * Semantic scope is judged by the model and tested using contextual/negative examples.
 */
export function resolveNuknukR12Search(raw:unknown,input:{query:string;reference:LibrarianReference}) {
  if(!obj(raw)||!obj(raw.meaning)||!Array.isArray(raw.meaning.facts)||'timeIntents'in raw)return fail('output_invalid');
  const selected=new Map<string,NuknukTimeIntent>();
  for(const row of raw.meaning.facts){
    if(!obj(row)||row.key!==key)continue;
    if(typeof row.id!=='string'||!row.id.trim()||selected.has(row.id)||!Array.isArray(row.subjectIds)||row.subjectIds.some(v=>typeof v!=='string')
      ||!['REQUIRED','PREFERRED'].includes(String(row.modality))||row.basis!=='EXPLICIT')return fail('visit_fact_invalid');
    selected.set(row.id,r12TimeOperation(row.value));
  }
  return materializeNuknukTimeIntents(raw,input,selected,NUKNUK_R12_PROFILE,true,true);
}
export function validateNuknukR12Search(raw:unknown,input:{query:string;reference:LibrarianReference}) {
  const resolved=resolveNuknukR12Search(raw,input);
  return {...resolved,search:validateNuknukCompactSearch(resolved.raw,input)};
}
const policy=`\nR12 BESUCHSZEIT ersetzt die bisherige relative Zeit-Arithmetik:
Gewünschte relative Besuchszeit als EINEN Fakt: key:"time.visit_intent", id, subjectIds, basis:"EXPLICIT", modality REQUIRED (bei weichem Wunsch PREFERRED).
value: {kind:"NOW"}; {kind:"DAYS_FROM_TODAY",days:0|1|2}; {kind:"MINUTES_FROM_NOW",minutes:90}; {kind:"NEXT_WEEKDAY",weekday:"TUESDAY"}; {kind:"MONTH_NEXT_YEAR",month:"FEBRUARY"}. Wochen-/Monatsnamen sind englische Schema-Enums, keine ISO-Zahlen. Zischtig=TUESDAY, Sunntig=SUNDAY.
Das Backend rechnet aus reference.now in Europe/Zurich. Für denselben relativen Besuch keine errechneten DATE/CLOCK-Fakten. Alle Fakten mit id/subjectIds, kein singleActivity. Keine timeIntents-Liste und kein Zeit-Zitat erforderlich.
Ohne relative Besuchszeit keinen time.visit_intent-Fakt. Anderer Termin oder aktueller Aufenthaltsort ist Kontext. Zeitbudget inklusive Weg bleibt time.duration LTE AVAILABLE_TOTAL mit TRAVEL/RETURN. Negierte Startzeit nicht als gewünschte Zeit ausgeben.
BESUCHSTEMPO: Ausdrücklich kurz/schnell essen oder "jetzt schnell noch etwas essen" zusätzlich als time.duration_quality mit value:{text:"short"}, modality:"CONTEXT", basis:"EXPLICIT" erhalten. Bei ausdrücklich entspannt/ausgedehntem Aufenthalt value:{text:"relaxed"}. Keine Minuten daraus erfinden. "Jetzt" bleibt daneben time.visit_intent NOW; Uhrzeiten und Zahlen-Dauern separat vollständig erhalten. subjectIds benennt die betroffene Essensaktivität; bei nur einer Aktivität darf es [] sein. Kein Tempo aus Begleitung ableiten: mit Frau/Partner/Freunden ist nicht automatisch romantisch, lang oder schnell. Schnell anreisen/suchen, ein kurzer Weg und eine ruhige/gemütliche Atmosphäre sind keine kurze Besuchsdauer. Negation und andere Aktivitäten beachten.
Heute Abend ist DAYS_FROM_TODAY 0 + EVENING, kein NOW. NOW nur bei ausdrücklich sofortigem Besuch. Zahlen-Dauern nur aus wirklich genannten Zahlen; zwei Stunden sind 120 Minuten.
`;

export function buildNuknukR12SearchRequest(input:{query:string;reference:LibrarianReference}) {
  const base=buildNuknukR10SearchRequest(input);
  const outputSchema=structuredClone(base.outputSchema) as Record<string,unknown>;
  const defs=outputSchema.$defs as Record<string,unknown>;
  const fact=defs.fact as {anyOf:unknown[]};
  if(!fact||!Array.isArray(fact.anyOf))throw Error('r12_fact_schema_changed');
  const variant=(kind:string,fields:Record<string,unknown>={})=>({type:'object',additionalProperties:false,properties:{kind:{type:'string',const:kind},...fields},required:['kind',...Object.keys(fields)]});
  fact.anyOf.push({type:'object',additionalProperties:false,properties:{id:{type:'string',minLength:1,maxLength:128},modality:{type:'string',enum:['REQUIRED','PREFERRED']},basis:{type:'string',const:'EXPLICIT'},subjectIds:{type:'array',items:{type:'string'}},key:{type:'string',const:key},value:{anyOf:[variant('NOW'),variant('DAYS_FROM_TODAY',{days:{type:'integer',minimum:0,maximum:2}}),variant('MINUTES_FROM_NOW',{minutes:{type:'integer',minimum:1,maximum:10080}}),variant('NEXT_WEEKDAY',{weekday:{type:'string',enum:weekdays}}),variant('MONTH_NEXT_YEAR',{month:{type:'string',enum:months}})]}},required:['id','modality','basis','subjectIds','key','value']});
  const instructions=base.instructions+policy;
  return {...base,instructions,outputSchema,identity:{...base.identity,profile:NUKNUK_R12_PROFILE,promptHash:contentHash(instructions),schemaHash:contentHash(outputSchema)}};
}
