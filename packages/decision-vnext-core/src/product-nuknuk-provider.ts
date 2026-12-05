import { buildNuknukR12SearchRequest, validateNuknukR12Search, resolveNuknukR12Search } from './nuknuk-r12-profile.js';
import { buildNuknukR10SearchRequest } from './nuknuk-r10-profile.js';
import { buildNuknukCompactSearchRequest, validateCompactTurn, validateNuknukCompactSearch } from './nuknuk-understanding.js';
import { DecisionProductError, type DecisionProductRuntimePorts } from './product-decision.js';
import { assertExplicitContext } from './product-luna-provider.js';
import { LibrarianContractError, type LibrarianRequest } from './product-luna-librarian.js';
import { applySimpleNuknukDialogue, buildNuknukDialogueUpdate, mergeNuknukDialogueUpdate, splitNuknukDialogue } from './nuknuk-dialogue.js';
import { librarianConcept } from '@backyrd/world-knowledge-core';
import { BASEL_DISCOVERY_LOCALITIES } from './product-librarian-geography.js';
import { validationFailure, type DecisionFailureCause } from './product-failure-diagnostics.js';
import { calculateNuknukTime } from './nuknuk-temporal.js';
import type { LibrarianReference } from './product-luna-librarian.js';

const MAX_RESPONSE_BYTES = 65_536;
const SIMPLE_SEARCH_TIMEOUT_MS = 6_000;
type SimpleCriterion = readonly [key: string, modality: 'REQUIRED' | 'PREFERRED' | 'CONTEXT', value: string];

/** Existing closed search grammar: every fragment must be consumed. Unknown
 * food, negation, conditions or another activity return to the model. */
function simpleMealVisitCriteria(text: string, reference: LibrarianReference): SimpleCriterion[] | null {
  const introductory = /^(?:ich (?:möchte|will)|wir (?:möchten|wollen)) /u;
  let rest = text.replace(introductory, ''), extended = rest !== text;
  let meal: string | null = null, day: string | null = null, phase: string | null = null, city: string | null = null;
  let clock: string | null = null, tempo: string | null = null, company: string | null = null, quality: string | null = null, atmosphere: string | null = null;
  let immediate = false, duration: number | null = null, onceMore = false;
  const cities = BASEL_DISCOVERY_LOCALITIES.join('|').toLocaleLowerCase('de-CH');
  const place = new RegExp(`^in (${cities})(?=$|[ ,])`, 'u');
  while (rest) {
    rest = rest.replace(/^[ ,]+/u, '');
    if (!rest) break;
    let match: RegExpExecArray | null;
    if ((match = /^(heute|morgen|übermorgen)(?: (abend))?(?=$|[ ,])/u.exec(rest))) {
      if (day || immediate) return null; day = match[1]!; phase = match[2] ? 'EVENING' : null;
    } else if ((match = /^(jetzt|sofort)(?=$|[ ,])/u.exec(rest))) {
      if (immediate || day || clock) return null; immediate = true; extended = true;
    } else if ((match = /^um (\d{1,2})(?::([0-5]\d))?(?: uhr)?(?=$|[ ,])/u.exec(rest))) {
      if (clock || immediate || Number(match[1]) > 23) return null;
      clock = `${match[1]!.padStart(2,'0')}:${match[2] ?? '00'}`; extended = true;
    } else if ((match = /^(zu abend essen|abendessen|etwas essen|was essen|essen(?: gehen)?)(?=$|[ ,])/u.exec(rest))) {
      if (meal) return null; meal = /abend/u.test(match[1]!) ? 'dinner' : 'meal'; extended ||= meal === 'dinner';
    } else if ((match = /^(schnell|kurz|entspannt|ausgedehnt)(?=$|[ ,])/u.exec(rest))) {
      if (tempo) return null; tempo = ['schnell','kurz'].includes(match[1]!) ? 'short' : match[1] === 'entspannt' ? 'relaxed' : 'long'; extended = true;
      if (match[1] === 'entspannt') { if (atmosphere) return null; atmosphere = 'relaxed'; }
    } else if ((match = /^(lecker|gemütlich)(?=$|[ ,])/u.exec(rest))) {
      if (match[1] === 'lecker') { if (quality) return null; quality = 'lecker'; }
      else { if (atmosphere) return null; atmosphere = 'cozy'; }
    } else if ((match = /^mit (meiner frau|meinem mann|meiner partnerin|meinem partner)(?=$|[ ,])/u.exec(rest))) {
      if (company) return null; company = match[1] === 'meiner frau' ? 'wife' : match[1] === 'meinem mann' ? 'husband' : 'partner'; extended = true;
    } else if ((match = place.exec(rest))) {
      if (city) return null; city = match[1]!;
    } else if ((match = /^wir haben (\d{1,4}|zwei|drei|ein|eine|einen|eins) (stunden?|minuten?) zeit(?=$|[ ,])/u.exec(rest))) {
      if (duration !== null) return null;
      const words: Readonly<Record<string,number>> = {zwei:2,drei:3,ein:1,eine:1,einen:1,eins:1};
      duration = (words[match[1]!] ?? Number(match[1])) * (match[2]!.startsWith('stunde') ? 60 : 1);
      if (!(duration > 0 && duration <= 1440)) return null; extended = true;
    } else if ((match = /^noch(?=$|[ ,])/u.exec(rest))) {
      if (onceMore) return null; onceMore = true;
    } else return null;
    rest = rest.slice(match[0].length);
  }
  if (!meal || !extended || !day && !immediate || clock && (!day || phase && Number(clock.slice(0,2)) < 13)) return null;
  const result: SimpleCriterion[] = [['food.meal','REQUIRED',meal]];
  if (city) result.push(['location.destination','REQUIRED',city]);
  if (immediate) { const time = calculateNuknukTime({kind:'NOW'},reference); result.push(['time.date','REQUIRED',time.date],['time.clock_start','REQUIRED',time.time!]); }
  if (day) result.push(['time.date','REQUIRED',calculateNuknukTime({kind:'DAYS_FROM_TODAY',days:day==='heute'?0:day==='morgen'?1:2},reference).date]);
  if (phase) result.push(['time.day_phase','REQUIRED',phase]);
  if (clock) result.push(['time.clock_start','REQUIRED',clock]);
  if (tempo) result.push(['time.duration_quality','CONTEXT',tempo]);
  if (company) result.push(['people.relationship','CONTEXT',company]);
  if (quality) result.push(['food.quality','PREFERRED',quality]);
  if (atmosphere) result.push(['atmosphere.character','PREFERRED',atmosphere]);
  if (duration !== null) result.push(['time.duration','REQUIRED',String(duration)]);
  return result;
}

/** Match the entire wish. An extra word may carry a constraint the short prompt does not cover. */
function simpleSearchCriteria(query: string, reference: LibrarianReference): SimpleCriterion[] | null {
  const text = query.normalize('NFC').trim().toLocaleLowerCase('de-CH').replace(/\s+/gu, ' ').replace(/[.?]$/u, '');
  const mealVisit = simpleMealVisitCriteria(text, reference);
  if (mealVisit) return mealVisit;
  const criteria: SimpleCriterion[] = [];
  // Closed whole-sentence grammar: never consume an unknown suffix as a city
  // or silently discard diet, negation, company, weather or another activity.
  const cities = BASEL_DISCOVERY_LOCALITIES.join('|').toLocaleLowerCase('de-CH');
  const meal = '(?:(?<quality>lecker )?essen(?: gehen)?|(?<cafe>(?:ein )?caf[eé])|(?<coffee>(?:(?:ein|einen) )?kaffee(?: trinken)?))';
  const when = '(?<day>heute|morgen|übermorgen)(?: (?<phase>morgen|vormittag|mittag|nachmittag|abend))?';
  const where = `in (?<city>${cities})`;
  const patterns = [
    `${meal}(?: ${when})?(?: ${where})?`, `${meal} ${where} ${when}`,
    `${when} ${meal}(?: ${where})?`, `${where} ${meal}(?: ${when})?`,
    `${when} ${where} ${meal}`, `${where} ${when} ${meal}`,
  ];
  const mealMatch = patterns.map(pattern => new RegExp(`^${pattern}$`, 'u').exec(text)).find(Boolean);
  if (mealMatch?.groups) {
    const {quality, day, phase, city, cafe, coffee} = mealMatch.groups;
    criteria.push(cafe ? ['offer.kind','REQUIRED','cafe'] : coffee ? ['food.drink','REQUIRED','coffee'] : ['food.meal','REQUIRED','meal']);
    if (quality) criteria.push(['food.quality', 'PREFERRED', 'lecker']);
    if (city) criteria.push(['location.destination', 'REQUIRED', city]);
    if (day) {
      const days = day === 'heute' ? 0 : day === 'morgen' ? 1 : 2;
      criteria.push(['time.date', 'REQUIRED', calculateNuknukTime({kind:'DAYS_FROM_TODAY', days}, reference).date]);
    }
    if (phase) {
      const phases: Record<string,string> = {morgen:'MORNING',vormittag:'MORNING',mittag:'MIDDAY',nachmittag:'AFTERNOON',abend:'EVENING',nacht:'NIGHT'};
      criteria.push(['time.day_phase', 'REQUIRED', phases[phase]!]);
    }
    return criteria;
  }
  const drinks = /^(?:(gemütlich) )?(?:(?:et)?was )?trinken(?: gehen)?( in basel)?$/u.exec(text);
  const coffee = /^(?:ein )?(?:(gemütliches) )?caf[eé]( in basel)?( für einen kaffee)?$/u.exec(text);
  const restaurant = /^(?:ein )?(?:(gemütliches) )?restaurant( in basel)?$/u.exec(text);
  if (drinks) criteria.push(['food.drink', 'REQUIRED', 'drinks']);
  else if (coffee) {
    criteria.push(['offer.kind', 'REQUIRED', 'cafe']);
    if (coffee[3]) criteria.push(['food.drink', 'REQUIRED', 'coffee']);
  } else if (restaurant) criteria.push(['offer.kind', 'REQUIRED', 'restaurant']);
  else return null;
  if (drinks?.[1] || coffee?.[1] || restaurant?.[1]) criteria.push(['atmosphere.character', 'PREFERRED', 'cozy']);
  if (drinks?.[2] || coffee?.[2] || restaurant?.[2]) criteria.push(['location.destination', 'REQUIRED', 'basel']);
  return criteria;
}

function deterministicSimpleMeaning(criteria: readonly SimpleCriterion[]): unknown {
  const textValue = (key: string, value: string) => key === 'atmosphere.character' && value === 'cozy' ? 'gemütlich'
    : key === 'offer.kind' && value === 'cafe' ? 'CAFE'
      : key === 'offer.kind' && value === 'restaurant' ? 'RESTAURANT'
        : key === 'location.destination' && value === 'basel' ? 'Basel' : value;
  return {
    singleActivity: true,
    meaning: {
      facts: criteria.map(([key, modality, value]) => ({
        key, modality, basis: 'EXPLICIT', value: key === 'time.date'
          ? {date:value, operator:'EQ', timezone:'Europe/Zurich'}
          : key === 'time.day_phase' ? {phase:value, timezone:'Europe/Zurich'}
            : key === 'time.clock_start' ? {time:value, operator:'EQ', timezone:'Europe/Zurich'}
              : key === 'time.duration' ? {amount:Number(value),operator:'LTE',unit:'MINUTES',measurementScope:'AVAILABLE_TOTAL',includes:['ACTIVITY']}
            : { text: textValue(key, value) },
      })),
    },
  };
}

function matchesSimpleCriteria(plan: LibrarianRequest, expected: readonly SimpleCriterion[]): boolean {
  if (plan.facts.length !== expected.length || plan.entities.length > 1 || plan.entities.some(e => e.kind !== 'ACTIVITY')
    || plan.bindings.length || plan.weatherConditions.length || plan.extensions.length || plan.raw.uncertainties.length) return false;
  const clauses = plan.logic.kind === 'ALL' ? plan.logic.children : [plan.logic];
  const duties = plan.facts.filter(fact => fact.modality !== 'CONTEXT');
  if (clauses.length !== duties.length || !duties.every(fact => clauses.some(c => c.kind === 'FACT' && c.factId === fact.id))) return false;
  return expected.every(([key, modality, value]) => plan.facts.some(fact => {
    if (fact.key !== key || fact.modality !== modality || fact.basis !== 'EXPLICIT') return false;
    if (key === 'time.date') return fact.value.kind === 'DATE' && fact.value.date === value
      && fact.value.operator === 'EQ' && fact.value.timezone === 'Europe/Zurich';
    if (key === 'time.day_phase') return fact.value.kind === 'DAY_PHASE' && fact.value.phase === value
      && fact.value.timezone === 'Europe/Zurich';
    if (key === 'time.clock_start') return fact.value.kind === 'CLOCK' && fact.value.time === value && fact.value.operator === 'EQ' && fact.value.timezone === 'Europe/Zurich';
    if (key === 'time.duration') return fact.value.kind === 'DURATION' && fact.value.amount === Number(value) && fact.value.operator === 'LTE'
      && fact.value.measurementScope === 'AVAILABLE_TOTAL' && fact.value.includes.length === 1 && fact.value.includes[0] === 'ACTIVITY';
    if (fact.value.kind !== 'TEXT') return false;
    const text = fact.value.text.trim().toLocaleLowerCase('de-CH');
    return (key === 'atmosphere.character' || key === 'food.drink' ? librarianConcept(text) : text) === value;
  }));
}
const purposeInstructions = `SUCHZIEL UND GEGENSTAND: Beginne mit dem eigentlichen Vorhaben. Was man anschauen, hören oder
kennenlernen möchte, beschreibt das Thema des Besuchs. Beispiel: «alte Druckmaschinen
anschauen» = experience.activity Ausstellung besuchen + experience.theme alte Druckmaschinen.
«Selber mit einer Druckmaschine arbeiten» verlangt dagegen eine Tätigkeit zum Mitmachen.
Wähle bei ausdrücklich genannter Ortsart zuerst den kanonischen Ortstyp: «Museum für
Kunsthandwerk» = offer.kind MUSEUM + experience.theme Kunsthandwerk. Wenn nur etwas über ein
Thema gesucht wird, darfst du eine passende Besuchsform ableiten; erfinde keine Ausstellung,
keinen konkreten Spot und keine Mitmachpflicht.
ORTSROLLE: «In X suche ich …» und «ich bin in X und möchte dort …» binden die Suche an X.
Gemeinde = location.destination, Quartier = location.area. Ein Ortsname mit «vorher»,
«wohnen», «kommen aus», «später treffen» oder als anderer Termin ist nur Kontext, sofern
die Aktivität nicht ausdrücklich dort stattfinden soll. Bei offenem Termin erfinde kein Datum.
«Im Dezember» ist eine Monatsangabe, kein beliebiger Tag im Dezember.
`;

class NuknukResponseError extends Error {
  constructor(readonly reason: string) { super(reason); }
}
function outputFailure(reason: string) {
  return new DecisionProductError('DECISION_NUKNUK_OUTPUT_INVALID', 502, 'Da hat sich NukNuk kurz verheddert. Probieren wir’s noch einmal?', { category: 'MODEL_OUTPUT', reason, providerStatus: null });
}

async function readModelResponse(response: Response): Promise<unknown> {
  if (!response.body) throw new NuknukResponseError('response_body_missing');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let text = '';
  const decode = (value?: Uint8Array, stream = false) => {
    try { return decoder.decode(value, { stream }); } catch { throw new NuknukResponseError('response_utf8_invalid'); }
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(text + decode()) as unknown;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) throw new NuknukResponseError('response_too_large');
      text += decode(value, true);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

const dialogueRouteInstructions = 'Du entscheidest nur, wie Backyrd eine Nachricht behandelt. FIRST_SEARCH: neuer Spot- oder Unternehmungswunsch ohne bisherigen Plan. UPDATE_SEARCH: gleiche Unternehmung wird konkretisiert oder eine Anforderung dieses Plans geändert. NEW_SEARCH: eigenständige neue Unternehmung oder anderer Anlass, auch wenn die vorherige Unternehmung ausfällt. Eine vollständige eigenständige Unternehmung mit anderem Anlass, Hauptangebot oder neuer Begleitung kann ein neuer Plan sein, auch wenn beide Vorhaben draussen stattfinden. OUT_OF_SCOPE: erkennbar fachfremde Aufgabe wie Übersetzung oder Textarbeit. Spot, Ort, Ausflug, Aktivität, Kultur und Vorschläge können Suchwünsche sein. Verwende nur route.';
const dialogueRouteLabels = ['FIRST_SEARCH', 'UPDATE_SEARCH', 'NEW_SEARCH', 'OUT_OF_SCOPE'] as const;
type DialogueRoute = typeof dialogueRouteLabels[number];

const dialogueRoutePrompt = {
  instructions: dialogueRouteInstructions,
  outputSchema: {type:'object',properties:{route:{type:'string',enum:dialogueRouteLabels}},required:['route'],additionalProperties:false},
};

const clarifiedDialogueInstructions = 'Prüfe, wer was erleben soll. Ein neuer vollständiger Wunsch über eine andere Gruppe oder eine eigene Unternehmung bedeutet NEW_SEARCH, selbst wenn Tag, Ort oder Kategorie gleich bleiben. Ein einzelner neuer Wunsch an die bestehende Unternehmung bleibt UPDATE_SEARCH. Änderungen am gewünschten Angebotsumfang, an der Uhrzeit oder an der Zusammensetzung der Besuchsgruppe können zum selben Vorhaben gehören. Ein anderer Termin ist nicht allein ein neuer Plan. Eine Antwort, die sich auf die Rückfrage oder bestehende Wahl bezieht, bleibt eine Änderung. Ein klar als eigenes zweites Vorhaben formulierter Wunsch öffnet einen neuen Plan.';

export async function classifyNuknukDialogue(currentWish: string, message: string,
  complete: (prompt: typeof dialogueRoutePrompt, userInput: string) => Promise<string>, clarify = false): Promise<DialogueRoute | null> {
  const prompt = clarify ? {...dialogueRoutePrompt, instructions: dialogueRouteInstructions + '\n' + clarifiedDialogueInstructions}
    : dialogueRoutePrompt;
  const raw: unknown = JSON.parse(await complete(prompt, JSON.stringify({currentWish, message})));
  if (!raw || typeof raw !== 'object' || !('route' in raw)) return null;
  return dialogueRouteLabels.find(label => label === raw.route) ?? null;
}

export function createDecisionProductNuknukProvider(input: {
  readonly endpoint: string;
  readonly apiKey: string;
  readonly model: string;
  readonly now?: () => Date;
  readonly fetchImpl?: typeof fetch;
  readonly routeDialogue?: boolean;
  readonly searchProfile?: 'r10' | 'r12';
  readonly clarifyDialogue?: boolean;
  readonly repairCompactMeaning?: boolean;
  readonly includePurposeInstructions?: boolean;
  readonly fastSimpleSearch?: boolean;
  readonly onModelCall?: (mode: 'full' | 'dialogue' | 'simple') => void;
  readonly onDialogue?: () => void;
  readonly onModelTiming?: (timing: {queueMs: number | null; inferenceMs: number | null}) => void;
}): NonNullable<DecisionProductRuntimePorts['understand']> {
  const endpoint = new URL(input.endpoint);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash
    || endpoint.pathname !== '/v1/chat/completions' || !input.apiKey.trim() || !/^[a-zA-Z0-9_.:-]{1,128}$/u.test(input.model)) {
    throw new Error('product_nuknuk_configuration_invalid');
  }
  const fetchImpl = input.fetchImpl ?? fetch;
  return async (request, _actor, signal) => {
    signal.throwIfAborted();
    const query = request.naturalLanguage;
    const reference = { now: (input.now?.() ?? new Date()).toISOString(), timezone: 'Europe/Zurich' as const };
    const { targetCityRole, ...explicit } = request.explicit;
    if (targetCityRole === 'SEARCH_CONTEXT') delete explicit.targetCity;
    // No actor, session, approximate device location or ranking history enters the inference service.
    const explicitContext = { group: explicit.group, dateTime: explicit.dateTime, budget: explicit.budget, targetCity: explicit.targetCity };
    const hasExplicitContext = Object.values(explicitContext).some(value => value != null);
    async function complete(prompt: {instructions: string; outputSchema: object}, userInput: string, mode: 'full' | 'dialogue' | 'simple' = 'full'): Promise<string> {
      const routing = mode === 'dialogue';
      const baseInstructions = hasExplicitContext && !routing
        ? prompt.instructions + '\nBehalte explizit gesetzte Suchangaben aus explicitContext. request bleibt der Nutzertext.'
        : prompt.instructions;
      const instructions = input.includePurposeInstructions && mode === 'full' && !prompt.instructions.includes("DIALOGAKTUALISIERUNG_")
        ? baseInstructions + "\n" + purposeInstructions : baseInstructions;
      const requestSignal = mode === 'simple' ? AbortSignal.any([signal,AbortSignal.timeout(SIMPLE_SEARCH_TIMEOUT_MS)]) : signal;
      const unavailable = (reason = 'provider_network', providerStatus: number | null = null) => new DecisionProductError('DECISION_UNAVAILABLE', 503, 'NukNuk ist gerade nicht erreichbar. Versuch es bitte später noch einmal.', { category: 'TRANSPORT', reason, providerStatus });
      const transportFailure = () => {
        signal.throwIfAborted();
        if (requestSignal.aborted) return new DecisionProductError('REQUEST_TIMEOUT', 504, 'NukNuk braucht gerade zu lange. Probieren wir’s noch einmal?', { category: 'TIMEOUT', reason: 'provider_timeout', providerStatus: null });
        return unavailable();
      };
      input.onModelCall?.(mode);
      let response: Response;
      try { response = await fetchImpl(endpoint, {
        method: 'POST', redirect: 'error', signal: requestSignal, cache: 'no-store',
        headers: { authorization: `Bearer ${input.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: input.model, temperature: 0, max_tokens: routing ? 96 : 2048, stream: false,
          chat_template_kwargs: { enable_thinking: false },
          messages: [
            { role: 'system', content: instructions },
            { role: 'user', content: userInput },
          ],
          response_format: { type: 'json_schema', json_schema: { name: routing ? 'backyrd_dialogue_route' : 'nuknuk_compact_search', strict: true, schema: prompt.outputSchema } },
        }),
      }); } catch { throw transportFailure(); }
      const milliseconds = (name: string) => {
        const raw = response.headers.get(name);
        return raw !== null && /^\d{1,8}$/u.test(raw) ? Number(raw) : null;
      };
      try { input.onModelTiming?.({queueMs:milliseconds('x-nuknuk-queue-ms'),inferenceMs:milliseconds('x-nuknuk-inference-ms')}); } catch { /* Observability must not change a Decision. */ }
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        if (response.status === 429) throw new DecisionProductError('DECISION_NUKNUK_BUSY', 429, 'Bei NukNuk ist gerade viel los. Versuch es gleich noch einmal.', { category: 'OVERLOAD', reason: 'capacity_exceeded', providerStatus: 429 });
        if (response.status === 504) throw new DecisionProductError('REQUEST_TIMEOUT', 504, 'NukNuk braucht gerade zu lange. Probieren wir’s noch einmal?', { category: 'TIMEOUT', reason: 'provider_timeout', providerStatus: 504 });
        throw unavailable('provider_http', response.status);
      }
      let raw: { model?: unknown; choices?: { finish_reason?: unknown; message?: { content?: unknown; refusal?: unknown } }[] } | null;
      try { raw = await readModelResponse(response) as typeof raw; } catch (error) {
        if (requestSignal.aborted || signal.aborted) throw transportFailure();
        if (error instanceof NuknukResponseError) throw outputFailure(error.reason);
        if (error instanceof SyntaxError) throw outputFailure('response_json_invalid');
        throw transportFailure();
      }
      requestSignal.throwIfAborted();
      const choice = Array.isArray(raw?.choices) && raw.choices.length === 1 ? raw.choices[0] : undefined;
      if (raw?.model !== input.model) throw outputFailure('model_identity_mismatch');
      if (!choice) throw outputFailure('choice_invalid');
      if (choice.message?.refusal) throw outputFailure('model_refusal');
      if (choice.finish_reason !== 'stop') throw outputFailure('output_incomplete');
      if (typeof choice.message?.content !== 'string') throw outputFailure('content_missing');
      return choice.message.content;
    }
    const dialogue = splitNuknukDialogue(query);
    if (input.searchProfile === 'r10' && dialogue) {
      throw new DecisionProductError('DECISION_UNSUPPORTED_CAPABILITY', 422, 'Diese Änderung können wir noch nicht zuverlässig berücksichtigen.', { category: 'UNSUPPORTED', reason: 'dialogue_profile_unsupported', providerStatus: null });
    }
    if (dialogue) input.onDialogue?.();
    const latestTurn = dialogue?.turns.at(-1);
    if (input.routeDialogue && dialogue && latestTurn) {
      const route = await classifyNuknukDialogue(dialogue.original, latestTurn.answer,
        (prompt, userInput) => complete(prompt, userInput, 'dialogue'), input.clarifyDialogue).catch(error => {
          if (error instanceof DecisionProductError) throw error;
          signal.throwIfAborted();
          throw outputFailure('dialogue_route_invalid');
        });
      if (route === null) throw outputFailure('dialogue_route_invalid');
      signal.throwIfAborted();
      if (route === 'NEW_SEARCH') {
        throw new DecisionProductError('DECISION_NUKNUK_NEW_PLAN', 422, 'Möchtest du für den neuen Plan suchen?');
      }
      if (route === 'OUT_OF_SCOPE') {
        throw new DecisionProductError('DECISION_NUKNUK_OFF_TOPIC', 422, 'NukNuk hilft dir bei der Suche nach passenden Orten und Erlebnissen.');
      }
    }
    const original = dialogue?.original ?? query;
    const prompt = (input.searchProfile === 'r12' ? buildNuknukR12SearchRequest : input.searchProfile === 'r10' ? buildNuknukR10SearchRequest : buildNuknukCompactSearchRequest)({ query:original, reference });
    const userInput = hasExplicitContext ? JSON.stringify({request:original, explicitContext}) : prompt.input;
    const interpret = (content: string) =>
      input.searchProfile === 'r12'
        ? validateNuknukR12Search(JSON.parse(content) as unknown, { query:original, reference }).search
        : validateNuknukCompactSearch(JSON.parse(content) as unknown, { query:original, reference });
    const simpleCriteria = input.fastSimpleSearch && (!dialogue || input.searchProfile === 'r12') && !Object.values(explicit).some(v => v != null && (!Array.isArray(v) || v.length > 0))
      && !request.alternativeRequested && !request.previouslyPresentedCandidateIds.length && !request.rejectedCandidateIds.length
      ? simpleSearchCriteria(original, reference) : null;
    let simpleResult: ReturnType<typeof validateNuknukCompactSearch> | undefined;
    if (simpleCriteria) {
      try {
        // The entire accepted grammar is anchored above. Building this tiny,
        // lossless meaning locally avoids a costly model invocation for the
        // most common beta searches while every unrecognised word still takes
        // the full NukNuk path.
        const simple = validateNuknukCompactSearch(deterministicSimpleMeaning(simpleCriteria), { query:original, reference });
        if (simple.requestState === 'EXECUTABLE' && simple.plan && !simple.clarification && !simple.clarificationIssue
          && matchesSimpleCriteria(simple.plan, simpleCriteria)) {
          assertExplicitContext(request, simple.plan);
          if (!dialogue) return simple.plan;
          simpleResult = simple;
        }
      } catch {
        signal.throwIfAborted();
      }
    }
    const raw = simpleResult ? null : await complete(prompt, userInput);
    let result;
    try {
      try {
        result = simpleResult ?? interpret(raw!);
      } catch (error) {
        if (!input.repairCompactMeaning) throw error;
        const defect = error instanceof Error && error.message === 'nuknuk_source_age_not_retained'
          ? 'Ein ausdrücklich genanntes Alter fehlt oder wurde verändert. Erhalte jedes genannte Personenalter als people.age CONTEXT mit EQ und YEARS an der zugehörigen Person.'
          : error instanceof Error && error.message === 'nuknuk_source_budget_contradicted'
          ? 'Eine Geldgrenze widerspricht dem Nutzertext oder fehlt. Numerische Grenzen gehören unter budget.maximum mit value {amount,operator,currency}, niemals als Text unter budget.qualitative. Erhalte Betrag, Währung, Richtung und Pflicht/Präferenz: unter LT, höchstens LTE, mindestens GTE, mehr als GT; möglichst/bevorzugt bleibt PREFERRED. Pro Person ist budget.scope mit value.scope PER_PERSON als CONTEXT, nicht budget.qualitative. Behalte den Bezug zum betroffenen Angebot.'
          : error instanceof Error && error.message === 'nuknuk_source_activity_exclusion_misscoped'
          ? 'Eine einfache Ablehnung der eigenen Tätigkeit fehlt oder wurde zum Standortverbot. Erhalte sie als experience.activity EXCLUDED. Zusätzliche Angebote am Ort allein sind kein Ausschluss; ein ausdrücklich genanntes Einrichtungsverbot bleibt offer.kind EXCLUDED.'
          : error instanceof Error && error.message === 'nuknuk_source_companion_not_retained'
          ? 'Eine ausdrücklich mitgebrachte Person fehlt in der Begleitung. Erhalte die gemeinsame Besuchsgruppe unter people.relationship CONTEXT; nicht als Geschenkempfänger oder vom Anbieter zu stellenden Partner umdeuten.'
          : error instanceof LibrarianContractError && error.code === 'duplicate_id'
          ? 'Jeder Fakt und jede Entity braucht eine eindeutige eigene ID. Erstelle alle Verweise konsistent neu aus dem Originalwunsch. Behalte insbesondere Personenalter, konkrete Besuchszeit und Bedingungen; nicht bloss doppelte IDs umbenennen.'
          : error instanceof LibrarianContractError && error.code === 'condition_unbound'
          ? 'Wetter nur übernehmen, falls es im Nutzerwunsch vorkommt. Verknüpfe echte Wenn-dann-Bedingungen mit den zugehörigen Alternativen.'
          : 'Achte auf getrennte Rollen für Suchort, Besuchszeit, Art des Angebots, eigene Tätigkeit und Inhalt zum Anschauen.';
        const repairPrompt = { ...prompt, instructions: prompt.instructions + '\n' + [
          'Erstelle die Suchübergabe einmal neu, direkt aus dem ursprünglichen Wunsch.',
          'Behalte ausdrücklich genannte Orte, Zeiten, Personen und Ausschlüsse. Erzwinge eine Vorliebe nicht als Pflicht.',
          defect,
        ].join(' ') };
        result = interpret(await complete(repairPrompt, userInput));
      }
      if (dialogue && 'searchMeaning' in result) {
        const strict = input.searchProfile === 'r12';
        const simpleUpdate = strict ? applySimpleNuknukDialogue(result.searchMeaning, dialogue.turns) : null;
        let newMeaning: unknown;
        if (simpleUpdate) newMeaning = simpleUpdate;
        else {
          const update = buildNuknukDialogueUpdate(prompt, result.searchMeaning, dialogue.turns, strict);
          const changes: unknown = JSON.parse(await complete(update, update.input));
          newMeaning = mergeNuknukDialogueUpdate(result.searchMeaning, changes, dialogue.turns, strict);
        }
        const resolved = input.searchProfile === 'r12' ? resolveNuknukR12Search(newMeaning, {query,reference}).raw : newMeaning;
        result = validateCompactTurn(resolved, {query,reference}, dialogue.turns.map(turn=>turn.answer).join('\n'));
      }
      if (result.plan) assertExplicitContext(request, result.plan);
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof DecisionProductError) throw error;
      const diagnostic: DecisionFailureCause = validationFailure(error);
      throw new DecisionProductError(diagnostic.category === 'SEMANTIC' ? 'DECISION_NUKNUK_MEANING_INVALID' : diagnostic.category === 'INTERNAL' ? 'DECISION_UNAVAILABLE' : 'DECISION_NUKNUK_OUTPUT_INVALID', diagnostic.category === 'INTERNAL' ? 503 : 502, 'Da hat sich NukNuk kurz verheddert. Probieren wir’s noch einmal?', diagnostic);
    }
    if (result.requestState !== 'EXECUTABLE' || !result.plan) {
      if (result.clarification && (result.requestState === 'NEEDS_CLARIFICATION' || !result.boundary
          || result.boundary === 'UNSUPPORTED_OUTDOOR_COMPONENT_SCOPE' || result.boundary === 'UNSUPPORTED_BOOKING_SCOPE')) {
        return { meaning: null, clarification: result.clarification.question };
      }
      if (result.requestState === 'UNSUPPORTED_CAPABILITY') throw new DecisionProductError('DECISION_UNSUPPORTED_CAPABILITY', 422,
        'Eine wichtige Bedingung können wir mit unseren Spotdaten noch nicht prüfen. Möchtest du deinen Wunsch anpassen?',
        { category: 'UNSUPPORTED', reason: result.boundary?.toLowerCase() ?? 'unsupported_capability', providerStatus: null });
      throw new DecisionProductError('DECISION_NUKNUK_OUTPUT_INVALID', 502, 'Da hat sich NukNuk kurz verheddert. Probieren wir’s noch einmal?',
        { category: 'CONTRACT', reason: 'meaning_not_executable', providerStatus: null });
    }
    return result.clarification ? { meaning: result.plan, clarification: result.clarification.question } : result.plan;
  };
}
