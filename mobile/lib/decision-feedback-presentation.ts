import type { FeedbackJson, FeedbackObject } from '../../packages/shared/src/decision-feedback';

const object = (v: FeedbackJson | undefined): FeedbackObject | null => v && typeof v === 'object' && !Array.isArray(v) ? v : null;
const text = (v: FeedbackJson | undefined): string => typeof v === 'string' ? v : '';
const rows = (v: FeedbackJson | undefined): FeedbackJson[] => Array.isArray(v) ? v : [];
const labels: Record<string, string> = {
  'experience.occasion': 'Anlass', 'experience.purpose': 'Zweck', 'experience.theme': 'Thema',
  'travel.mode': 'Anreise', 'participation.booking': 'Buchung', 'participation.format': 'Format',
  'participation.age_suitability': 'Geeignetes Alter', 'people.age_bounds': 'Altersgrenze',
  'participation.language': 'Sprache', 'participation.permission': 'Erlaubnis',
  'condition.children': 'Angebot für Kinder', 'people.pet': 'Haustier', 'people.mobility_aid': 'Mobilitätshilfe',
  'location.area': 'Gegend', 'location.proximity': 'Nähe', 'location.setting': 'Umgebung',
  'location.return': 'Rückweg', 'location.country': 'Land', 'route.length': 'Streckenlänge',
  'time.original': 'Zeitwunsch', 'time.window': 'Zeitfenster', 'time.weekday': 'Wochentag', 'time.timezone': 'Zeitzone',
  'budget.qualitative': 'Preiswunsch', 'budget.coverage': 'Im Budget enthalten', 'budget.cost_treatment': 'Umgang mit Kosten',
  'offer.quantity': 'Anzahl', 'offer.capacity': 'Kapazität', 'offer.dimension': 'Länge',
  'location.destination': 'Ort', 'location.origin': 'Ausgangspunkt', 'location.distance': 'Entfernung',
  'experience.activity': 'Unternehmung', 'offer.kind': 'Angebot', 'food.drink': 'Getränke',
  'food.meal': 'Mahlzeit', 'food.option': 'Verpflegung', 'food.dish': 'Speise', 'food.diet': 'Ernährung', 'food.cuisine': 'Küche',
  'offer.area': 'Bereich', 'offer.feature': 'Ausstattung', 'offer.facility': 'Einrichtung',
  'atmosphere.character': 'Atmosphäre', 'atmosphere.noise': 'Geräuschpegel', 'atmosphere.music': 'Musik',
  'people.count': 'Personenzahl', 'people.age': 'Alter', 'people.relationship': 'Begleitung',
  'time.date_start': 'Ab Datum', 'time.date_end': 'Bis Datum', 'time.clock_start': 'Beginn', 'time.clock_end': 'Ende', 'time.clock_bounds': 'Zeitgrenze', 'time.date': 'Datum', 'time.clock': 'Uhrzeit', 'time.start': 'Beginn', 'time.end': 'Ende',
  'time.day_phase': 'Tageszeit', 'time.duration': 'Dauer', 'budget.maximum': 'Budgetobergrenze',
  'budget.amount': 'Budget', 'budget.target': 'Gewünschtes Budget', 'budget.scope': 'Budget gilt',
  'participation.accessibility': 'Zugang', 'participation.reservation': 'Reservation', 'participation.partner': 'Teilnahme',
};
const words: Record<string, string> = {
  cozy: 'gemütlich', relaxed: 'entspannt', quiet: 'ruhig', romantic: 'romantisch', lively: 'lebhaft',
  beer: 'Bier', wine: 'Wein', cocktails: 'Cocktails', drinks: 'etwas trinken', coffee: 'Kaffee', tea: 'Tee',
  meal: 'Essen', dinner: 'Abendessen', lunch: 'Mittagessen', breakfast: 'Frühstück', brunch: 'Brunch', snacks: 'Snacks',
  restaurant: 'Restaurant', cafe: 'Café', bar: 'Bar', vegan: 'vegan', vegetarian: 'vegetarisch',
  indoor: 'drinnen', outdoor: 'draussen', terrace: 'Terrasse', step_free: 'stufenlos',
  adult_accompanied: 'mit erwachsener Begleitung', unaccompanied: 'ohne Begleitung',
  spontaneous: 'spontaner Zugang', no_reservation: 'ohne Reservation',
  MORNING: 'morgens', MIDDAY: 'mittags', AFTERNOON: 'nachmittags', EVENING: 'abends', NIGHT: 'nachts',
  PER_PERSON: 'pro Person', PER_CHILD: 'pro Kind', GROUP_TOTAL: 'für die ganze Gruppe', PER_ITEM: 'pro Stück',
  COMPONENT_TOTAL: 'für diesen Teil', UNSPECIFIED: 'Bezug nicht festgelegt',
  RAIN: 'Regen', DRY: 'trockenes Wetter', SNOW: 'Schnee', SUN: 'Sonne', HEAT: 'Hitze', COLD: 'Kälte',
  WIND: 'Wind', THUNDERSTORM: 'Gewitter', SUITABLE: 'geeignetes Wetter', UNSUITABLE: 'ungeeignetes Wetter', OTHER: 'anderes Wetter',
};
const word = (v: FeedbackJson | undefined) => words[text(v)] ?? words[text(v).toLowerCase()] ?? text(v).replaceAll('_', ' ');
const operators: Record<string, string> = { EQ: '', NEQ: 'nicht ', LT: 'unter ', LTE: 'höchstens ', GT: 'über ', GTE: 'mindestens ', APPROX: 'etwa ' };
function dateLabel(v: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : v;
}
function valueLabel(v: FeedbackObject): string {
  const prefix = operators[text(v.operator)] ?? '';
  if (typeof v.text === 'string') return word(v.text);
  if (typeof v.date === 'string') return prefix + dateLabel(v.date);
  if (typeof v.time === 'string') return `${prefix}${v.time} Uhr`;
  if (typeof v.phase === 'string') return word(v.phase);
  if (typeof v.scope === 'string') return word(v.scope);
  if (typeof v.amount === 'number') {
    const unit = typeof v.currency === 'string' ? v.currency : ({ PEOPLE: 'Personen', YEARS: 'Jahre', MINUTES: 'Minuten', METERS: 'Meter', ITEMS: 'Stück' }[text(v.unit)] ?? word(v.unit));
    const durationScope: Record<string, string> = { AVAILABLE_TOTAL: 'insgesamt verfügbar', ACTIVITY: 'für die Aktivität', WALKING: 'zu Fuss', TRAVEL: 'für die Fahrt', VISIT: 'für den Besuch' };
    const included: Record<string, string> = { ACTIVITY: 'Aktivität', TRAVEL: 'Anreise', RETURN: 'Rückweg', PAUSES: 'Pausen', CHECK_IN: 'Check-in' };
    const scope = durationScope[text(v.measurementScope)];
    const includes = rows(v.includes).map(x => included[text(x)] ?? word(x));
    return `${prefix}${v.amount}${unit ? ` ${unit}` : ''}${scope ? ` ${scope}` : ''}${includes.length ? `, inklusive ${includes.join(', ')}` : ''}`;
  }
  return 'Angabe nicht lesbar';
}

/** Render captured meaning, never parse the query or turn the legacy summary's defaults into facts. */
export function decisionFeedbackUnderstanding(snapshot: FeedbackObject): { lines: string[]; complete: boolean } {
  const meaning = object(snapshot.meaning), interpretation = object(snapshot.interpretation);
  if (!meaning || !Array.isArray(meaning.facts)) {
    const city = text(interpretation?.targetCity);
    return { lines: [...(city ? [`Suchort: ${city}`] : []), 'Das genaue Verständnis wurde für diese Suche nicht aufgezeichnet. Du kannst trotzdem die Vorschläge bewerten.'], complete: false };
  }
  const entities = new Map(rows(meaning.entities).flatMap(v => { const e = object(v); return e ? [[text(e.id), text(e.label)] as const] : []; }));
  const facts = new Map<string, string>();
  const qualify = (f: FeedbackObject, label: string) => {
    const scope = rows(f.subjectIds).map(id => entities.get(text(id)) || 'nicht zugeordnete Person oder Aktivität');
    const modality: Record<string, string> = { REQUIRED: 'Wichtig', PREFERRED: 'Wenn möglich', EXCLUDED: 'Ausgeschlossen', NOT_REQUIRED: 'Nicht erforderlich', CONTEXT: 'Kontext' };
    return `${modality[text(f.modality)] ?? 'Erkannt'}: ${label}${scope.length ? ` (für ${scope.join(', ')})` : ''}${f.basis === 'INFERRED' ? ' · abgeleitet' : ''}`;
  };
  for (const row of rows(meaning.facts)) {
    const f = object(row), v = object(f?.value); if (!f || !v) continue;
    const reference = typeof v.referenceEntityId === 'string' ? `, bezogen auf ${entities.get(v.referenceEntityId) || 'einen nicht zugeordneten Ort'}` : '';
    facts.set(text(f.id), qualify(f, `${labels[text(f.key)] ?? ({ food: 'Verpflegung', experience: 'Unternehmung', location: 'Ort', time: 'Zeit', budget: 'Kosten', people: 'Gruppe', offer: 'Angebot', atmosphere: 'Atmosphäre', participation: 'Teilnahme', condition: 'Bedingung' }[text(f.key).split('.')[0]] ?? 'Weitere Angabe')}: ${valueLabel(v)}${reference}`));
  }
  for (const row of rows(meaning.extensions)) {
    const f = object(row); if (f) facts.set(text(f.id), qualify(f, text(f.description)));
  }
  const weather = new Map(rows(meaning.weatherConditions).flatMap(row => {
    const w = object(row); return w ? [[text(w.id), word(w.state) + (text(w.detail) ? ` (${text(w.detail)})` : '')] as const] : [];
  }));
  const used = new Set<string>();
  function expression(value: FeedbackJson | undefined, depth = 0): string {
    const node = object(value); if (!node || depth > 24) return 'Zusammenhang nicht lesbar';
    if (node.kind === 'FACT') { const id = text(node.factId); used.add(id); return facts.get(id) ?? 'Angabe nicht lesbar'; }
    if (node.kind === 'IF') {
      const id = text(node.conditionFactId); used.add(id);
      return `Wenn ${weather.get(id) ?? facts.get(id) ?? 'die Bedingung zutrifft'}: (${expression(node.then, depth + 1)})${node.else ? `; sonst: (${expression(node.else, depth + 1)})` : ''}`;
    }
    const children = rows(node.kind === 'FALLBACK' ? node.options : node.children).map(c => expression(c, depth + 1));
    if (node.kind === 'ANY') return `${node.strength === 'PREFERRED' ? 'Wenn möglich eine dieser Optionen' : 'Eine dieser Optionen'}: ${children.map(s => `(${s})`).join(' ODER ')}`;
    if (node.kind === 'FALLBACK') return children.map(s => `(${s})`).join('; falls nicht möglich: ');
    return children.map(s => `(${s})`).join(' UND ');
  }
  const lines: string[] = [];
  // Top-level AND facts can be scanned separately; alternatives and conditions stay together.
  const logic = object(meaning.logic);
  if (logic?.kind === 'ALL') lines.push(...rows(logic.children).map(n => expression(n)));
  else if (logic) lines.push(expression(logic));
  for (const [id, line] of facts) if (!used.has(id)) lines.push(line);
  for (const row of rows(meaning.weatherConditions)) {
    const w = object(row); if (w && !used.has(text(w.id))) lines.push(`${w.role === 'CONDITIONAL' ? 'Wetterbedingung' : 'Wetterkontext'}: ${weather.get(text(w.id))}`);
  }
  for (const row of rows(meaning.bindings)) {
    const b = object(row); if (!b) continue;
    const relation = ({ SAME_PLACE: 'Am selben Ort', SIMULTANEOUS: 'Gleichzeitig', SEQUENCE: 'In dieser Reihenfolge' })[text(b.kind)];
    if (relation) lines.push(`${relation}: ${rows(b.factIds).map(id => facts.get(text(id)) ?? 'Angabe nicht lesbar').join(' / ')}`);
  }
  for (const row of rows(meaning.uncertainties)) { const u = object(row); if (u && text(u.description)) lines.push(`Noch unklar: ${text(u.description)}`); }
  const city = text(interpretation?.targetCity);
  if (city) lines.unshift(`Suchort: ${city}`);
  if (!lines.length) lines.push('Es wurden keine konkreten Wünsche aufgezeichnet.');
  return { lines: [...new Set(lines)], complete: true };
}
