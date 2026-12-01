import { deepFreeze } from './canonical.js';
import type { LibrarianReference } from './product-luna-librarian.js';

export type NuknukTimeIntent =
  | { kind: 'NOW' }
  | { kind: 'MINUTES_FROM_NOW'; minutes: number }
  | { kind: 'DAYS_FROM_TODAY'; days: number }
  | { kind: 'NEXT_WEEKDAY'; isoWeekday: number }
  | { kind: 'MONTH_OF_YEAR'; month: number; yearOffset: number };
type JsonObject = Record<string, unknown>;
const obj = (v: unknown): v is JsonObject => !!v && typeof v === 'object' && !Array.isArray(v);
const fail = (code: string): never => { throw Error(`nuknuk_temporal_${code}`); };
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
