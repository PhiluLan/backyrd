import { contentHash, deepFreeze } from './canonical.js';
import { buildNuknukR10SearchRequest } from './nuknuk-r10-profile.js';
import { validateNuknukCompactSearch } from './nuknuk-understanding.js';
import type { LibrarianReference } from './product-luna-librarian.js';

export const NUKNUK_TEMPORAL_VERSION = 'nuknuk.source-bound-time-intent@1' as const;
export type NuknukTimeIntent =
  | { kind: 'NOW' }
  | { kind: 'MINUTES_FROM_NOW'; minutes: number }
  | { kind: 'DAYS_FROM_TODAY'; days: number }
  | { kind: 'NEXT_WEEKDAY'; isoWeekday: number }
  | { kind: 'MONTH_OF_YEAR'; month: number; yearOffset: number };
type JsonObject = Record<string, unknown>;
const obj = (v: unknown): v is JsonObject => !!v && typeof v === 'object' && !Array.isArray(v);
const fail = (code: string): never => { throw Error(`nuknuk_temporal_${code}`); };
const normalized = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('de-CH').replace(/ß/gu, 'ss').trim().replace(/\s+/gu, ' ');
const weekdays = ['montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag'];
const swissDays = ['mantig', 'zischtig', 'mittwuch', 'dunschtig', 'friitig', 'samschtig', 'sunntig'];
const months = ['januar', 'februar', 'marz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
/** Parses only a model-selected, source-bound temporal fragment. Never searches the full query for intent. */
export function parseNuknukTimeIntent(quote: string): NuknukTimeIntent {
  const value = normalized(quote);
  if (['jetzt', 'ab jetzt', 'sofort', 'jetz', 'ab jetz', 'grad jetzt', 'grad jetz'].includes(value)) return { kind: 'NOW' };
  const days: Record<string, number> = { heute: 0, hut: 0, hute: 0, morgen: 1, morn: 1, ubermorgen: 2, ubermorn: 2 };
  if (Object.hasOwn(days, value)) return { kind: 'DAYS_FROM_TODAY', days: days[value]! };
  const minute = /^(?:in|i) ([1-9][0-9]{0,3}) (?:minuten|minute|minuut|minuute|min)$/.exec(value);
  if (minute) return { kind: 'MINUTES_FROM_NOW', minutes: Number(minute[1]) };
  const hour = /^(?:in|i) ([1-9][0-9]?) (?:stunden|stunde|stund)$/.exec(value);
  if (hour) return { kind: 'MINUTES_FROM_NOW', minutes: Number(hour[1]) * 60 };
  if (['in anderthalb stunden', 'in eineinhalb stunden', 'in eineinhalb stunde', 'i anderthalb stund'].includes(value)) return { kind: 'MINUTES_FROM_NOW', minutes: 90 };
  const weekday = /^(?:am )?(?:nachsten|nachste|nachschte|nachschten|nachscht) ([a-z]+)$/.exec(value);
  if (weekday) {
    const index = Math.max(weekdays.indexOf(weekday[1]!), swissDays.indexOf(weekday[1]!));
    if (index >= 0) return { kind: 'NEXT_WEEKDAY', isoWeekday: index + 1 };
  }
  const month = /^im ([a-z]+) (?:nachstes jahr|nachsten jahres|im nachsten jahr|nachsts johr|im nachschte johr)$/.exec(value);
  if (month && months.includes(month[1]!)) return { kind: 'MONTH_OF_YEAR', month: months.indexOf(month[1]!) + 1, yearOffset: 1 };
  return fail('unsupported_fragment');
}
const localParts = (instant: number, timezone: string) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(instant));
  const part = (key: string) => parts.find(p => p.type === key)?.value ?? fail('reference_invalid');
  return { date: `${part('year')}-${part('month')}-${part('day')}`, time: `${part('hour')}:${part('minute')}` };
};
const dayNumber = (date: string) => Date.parse(`${date}T12:00:00Z`);
export type NuknukResolvedTime = { date: string; time?: string; endDate?: string; timezone: 'Europe/Zurich' };
/** Calendar days stay local dates. Minute offsets are elapsed durations, including DST transitions. */
export function calculateNuknukTime(intent: NuknukTimeIntent, reference: LibrarianReference): NuknukResolvedTime {
  const epoch = Date.parse(reference.now);
  if (reference.timezone !== 'Europe/Zurich' || !Number.isFinite(epoch)
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(reference.now)) return fail('reference_invalid');
  if (new Date(dayNumber(reference.now.slice(0, 10))).toISOString().slice(0, 10) !== reference.now.slice(0, 10)) return fail('reference_invalid');
  const local = localParts(epoch, reference.timezone), timezone = reference.timezone;
  const integer = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max || fail('intent_invalid');
  if (intent.kind === 'NOW') return { ...local, timezone };
  if (intent.kind === 'MINUTES_FROM_NOW') {
    integer(intent.minutes, 1, 10080);
    return { ...localParts(epoch + intent.minutes * 60000, timezone), timezone };
  }
  if (intent.kind === 'DAYS_FROM_TODAY') {
    integer(intent.days, -366, 366);
    return { date: new Date(dayNumber(local.date) + intent.days * 86400000).toISOString().slice(0, 10), timezone };
  }
  if (intent.kind === 'NEXT_WEEKDAY') {
    integer(intent.isoWeekday, 1, 7);
    const current = ((new Date(dayNumber(local.date)).getUTCDay() + 6) % 7) + 1;
    const days = (intent.isoWeekday - current + 7) % 7 || 7;
    return { date: new Date(dayNumber(local.date) + days * 86400000).toISOString().slice(0, 10), timezone };
  }
  if (intent.kind === 'MONTH_OF_YEAR') {
    integer(intent.month, 1, 12); integer(intent.yearOffset, 0, 3);
    const year = Number(local.date.slice(0, 4)) + intent.yearOffset;
    return { date: `${year}-${String(intent.month).padStart(2, '0')}-01`, endDate: new Date(Date.UTC(year, intent.month, 0, 12)).toISOString().slice(0, 10), timezone };
  }
  return fail('intent_invalid');
}
function sourceBound(query: string, quote: string): boolean {
  let from = 0;
  for (;;) {
    const index = query.indexOf(quote, from);
    if (index < 0) return false;
    const before = query.slice(0, index).at(-1) ?? '', after = query.slice(index + quote.length, index + quote.length + 1);
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
    from = index + 1;
  }
}
/** Resolve explicit time.original facts. Preserve scope/logic and reject conflicting concrete model times. */
export function resolveNuknukTemporalOutput(raw: unknown, input: { query: string; reference: LibrarianReference }) {
  if (!obj(raw) || !obj(raw.meaning) || !Array.isArray(raw.meaning.facts)) return fail('output_invalid');
  const original = raw.meaning.facts;
  if (!Array.isArray(raw.timeIntents) || raw.timeIntents.length > 8) return fail('intent_list_required');
  const selected = new Map<string, NuknukTimeIntent>();
  for (const row of raw.timeIntents) {
    if (!obj(row) || Object.keys(row).some(k => !['factId', 'intent'].includes(k)) || typeof row.factId !== 'string' || !obj(row.intent) || selected.has(row.factId)) return fail('intent_binding_invalid');
    selected.set(row.factId, row.intent as NuknukTimeIntent);
  }
  const markers = original.filter(f => obj(f) && typeof f.id === 'string' && selected.has(f.id));
  if (markers.length !== selected.size) return fail('intent_fact_missing');
  const { timeIntents: _intents, ...canonicalRaw } = raw;
  if (!markers.length) return {raw:canonicalRaw,resolutions:[],version:NUKNUK_TEMPORAL_VERSION};
  const quotes = new Map<string,string>();
  for (const marker of markers) {
    const f = marker as JsonObject;
    if (f.key !== 'time.original') return fail('intent_source_family_invalid');
    if (!obj(f.value) || typeof f.value.text !== 'string' || !f.value.text.trim() || f.value.text.length > 120
        || f.modality !== 'CONTEXT' || f.basis !== 'EXPLICIT' || !sourceBound(input.query, f.value.text)) return fail('source_binding_invalid');
    if (contentHash(parseNuknukTimeIntent(f.value.text)) !== contentHash(selected.get(f.id as string))) return fail('intent_source_mismatch');
    quotes.set(f.id as string,f.value.text);
  }
  const result = materializeNuknukTimeIntents(canonicalRaw,input,selected,NUKNUK_TEMPORAL_VERSION);
  return deepFreeze({...result,resolutions:result.resolutions.map(r=>({...r,quote:quotes.get(r.factId)!}))});
}

/** Shared typed calendar materialization. Callers validate their own semantic contract first. */
export function materializeNuknukTimeIntents(raw: unknown, input: {query:string;reference:LibrarianReference}, selected: ReadonlyMap<string,NuknukTimeIntent>, version:string, preservePreference=false, allowContextCalendar=false) {
  if (!obj(raw) || !obj(raw.meaning) || !Array.isArray(raw.meaning.facts)) return fail('output_invalid');
  const original = raw.meaning.facts;
  const markers = original.filter(f => obj(f) && typeof f.id === 'string' && selected.has(f.id));
  if (markers.length !== selected.size) return fail('intent_fact_missing');
  if (markers.length > 8) return fail('too_many_intents');
  if (!markers.length) return {raw,resolutions:[],version};
  if (original.some(f => !obj(f) || typeof f.id !== 'string' || !Array.isArray(f.subjectIds))) return fail('explicit_identifiers_required');
  const occupied = new Set(original.map(f => (f as JsonObject).id));
  const replacements = new Map<string, string[]>(), resolutions: { factId: string; intent: NuknukTimeIntent; result: NuknukResolvedTime }[] = [];
  const facts = original.flatMap((row, index) => {
    const f = row as JsonObject;
    if (typeof f.id !== 'string' || !selected.has(f.id)) return [f];
    const intent = selected.get(f.id)!;
    const result = calculateNuknukTime(intent, input.reference);
    const sameScope = (other: JsonObject) => JSON.stringify(other.subjectIds) === JSON.stringify(f.subjectIds)
      || !(other.subjectIds as unknown[]).length || !(f.subjectIds as unknown[]).length;
    if (original.some(other => obj(other) && other !== f && sameScope(other) && obj(other.value)
      && (!allowContextCalendar || !['CONTEXT','NOT_REQUIRED','EXCLUDED'].includes(String(other.modality)))
      && (typeof other.value.date === 'string' || result.time && typeof other.value.time === 'string'))) return fail('competing_calendar_facts');
    if (resolutions.some(r => JSON.stringify((original.find(v => obj(v) && v.id === r.factId) as JsonObject).subjectIds) === JSON.stringify(f.subjectIds))) return fail('competing_relative_intents');
    const id = f.id as string, extra = `r11Time${index + 1}`;
    if (occupied.has(extra)) return fail('identifier_collision');
    const modality = preservePreference && f.modality === 'PREFERRED' ? 'PREFERRED' : 'REQUIRED';
    const first = { ...f, modality, key: result.endDate ? 'time.date_start' : 'time.date', value: { date: result.date, operator: result.endDate ? 'GTE' : 'EQ', timezone: result.timezone } };
    const second = result.time ? { ...f, modality, id: extra, key: 'time.clock_start', value: { time: result.time, operator: 'EQ', timezone: result.timezone } }
      : result.endDate ? { ...f, modality, id: extra, key: 'time.date_end', value: { date: result.endDate, operator: 'LTE', timezone: result.timezone } } : null;
    replacements.set(id, second ? [id, extra] : [id]);
    resolutions.push({ factId: id, intent, result });
    return second ? [first, second] : [first];
  });
  function logic(v: unknown, depth = 0): unknown {
    if (depth > 24) return fail('logic_too_deep');
    if (!obj(v)) return v;
    if (v.kind === 'FACT' && typeof v.factId === 'string') {
      const ids = replacements.get(v.factId);
      return ids && ids.length > 1 ? { kind: 'ALL', children: ids.map(factId => ({ kind: 'FACT', factId })) } : v;
    }
    if (Array.isArray(v.children)) return { ...v, children: v.children.map(c => logic(c, depth + 1)) };
    if (Array.isArray(v.options)) return { ...v, options: v.options.map(c => logic(c, depth + 1)) };
    if (v.kind === 'IF') return { ...v, then: logic(v.then, depth + 1), else: logic(v.else, depth + 1) };
    return v;
  }
  const bindings = Array.isArray(raw.meaning.bindings) ? raw.meaning.bindings.map(b => obj(b) && Array.isArray(b.factIds)
    ? { ...b, factIds: b.factIds.flatMap(id => typeof id === 'string' ? replacements.get(id) ?? [id] : [id]) } : b) : raw.meaning.bindings;
  return deepFreeze({ raw: { ...raw, meaning: { ...raw.meaning, facts, ...(raw.meaning.logic === undefined ? {} : { logic: logic(raw.meaning.logic) }), ...(bindings === undefined ? {} : { bindings }) } }, resolutions, version });
}
const policy = `\nZEITABSICHT R11 — diese Regel ersetzt das Ausrechnen relativer Besuchszeiten durch das Sprachmodell:
Bei jetzt, heute/morgen/übermorgen, nächstem Wochentag, in X Minuten/Stunden oder im Monat nächstes Jahr:
Gib genau einen time.original-Fakt CONTEXT EXPLICIT mit value.text als wortgetreuem Zeitfragment aus der Anfrage aus.
Dazu ein timeIntents-Element {factId, intent}. intent: {kind:"NOW"} oder {kind:"MINUTES_FROM_NOW",minutes:90} oder {kind:"DAYS_FROM_TODAY",days:0|1|2} oder {kind:"NEXT_WEEKDAY",isoWeekday:1..7} oder {kind:"MONTH_OF_YEAR",month:1..12,yearOffset:1}.
Ohne relative Besuchszeit timeIntents:[] ausgeben. time.original allein ist nur ein Zitat, keine Besuchspflicht.
Immer explizite id und subjectIds für ALLE Fakten, kein singleActivity. Keine errechneten DATE/CLOCK-Fakten für denselben Zeitwunsch.
Das Backend rechnet aus reference.now und Europe/Zurich. Fehlende Zeitangaben erzeugen keinen time.original-Fakt.
Beispiel: «in 90 Minuten» -> time.original value:{text:"in 90 Minuten"}. «nächsten Sonntag» -> time.original value:{text:"nächsten Sonntag"}.
Nur die Besuchszeit auswählen. «90 Minuten Zeit haben» ist weiterhin time.duration, keine Startverzögerung. Fremde Termine bleiben Kontext.
Negierte, mehrdeutige oder zusammengesetzte unaufgelöste Zeitwünsche nicht zu einem bestätigten Termin vereinfachen. Geltungsbereiche und Zweige erhalten.
`;
export function buildNuknukR11SearchRequest(input: { query: string; reference: LibrarianReference }) {
  const base = buildNuknukR10SearchRequest(input), instructions = base.instructions + policy;
  const properties = (base.outputSchema as Record<string, unknown>).properties as Record<string, unknown>;
  const variant = (kind: string, fields: Record<string, unknown> = {}) => ({ type: 'object', additionalProperties: false, properties: { kind: { type: 'string', const: kind }, ...fields }, required: ['kind', ...Object.keys(fields)] });
  const integer = (minimum: number, maximum: number) => ({ type: 'integer', minimum, maximum });
  const outputSchema = { ...base.outputSchema, properties: { ...properties, timeIntents: { type: 'array', maxItems: 8, items: { type: 'object', additionalProperties: false,
    properties: { factId: { type: 'string', minLength: 1, maxLength: 128 }, intent: { anyOf: [variant('NOW'), variant('MINUTES_FROM_NOW', { minutes: integer(1, 10080) }), variant('DAYS_FROM_TODAY', { days: integer(0, 2) }), variant('NEXT_WEEKDAY', { isoWeekday: integer(1, 7) }), variant('MONTH_OF_YEAR', { month: integer(1, 12), yearOffset: { type: 'integer', const: 1 } })] } }, required: ['factId', 'intent'] } } }, required: [...(base.outputSchema.required as string[]), 'timeIntents'] };
  return { ...base, instructions, outputSchema, identity: { ...base.identity, profile: NUKNUK_TEMPORAL_VERSION, promptHash: contentHash(instructions), schemaHash: contentHash(outputSchema) } };
}
export function validateNuknukR11Search(raw: unknown, input: { query: string; reference: LibrarianReference }) {
  const resolved = resolveNuknukTemporalOutput(raw, input);
  return { ...resolved, search: validateNuknukCompactSearch(resolved.raw, input) };
}
