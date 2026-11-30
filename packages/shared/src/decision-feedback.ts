/** Wire validation shared by Mobile and Admin. These are captured facts, never a re-interpretation. */
export const decisionFeedbackKinds = {
  understanding: 'Wunsch falsch verstanden', recommendation: 'Vorschläge passen nicht',
  spot_data: 'Angaben zum Ort falsch', changed_intent: 'Mein Wunsch hat sich geändert',
  unclear: 'Meine Anfrage war unklar', other: 'Etwas anderes',
} as const;
export type DecisionFeedbackKind = keyof typeof decisionFeedbackKinds;
export type FeedbackJson = null | boolean | number | string | FeedbackJson[] | { [key: string]: FeedbackJson };
export type FeedbackObject = { [key: string]: FeedbackJson };
export function feedbackObject(value: unknown): FeedbackObject {
  let nodes = 0;
  function visit(v: unknown, depth: number): FeedbackJson {
    if (++nodes > 12000 || depth > 20) throw new Error('feedback_payload_invalid');
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'string' && v.length <= 16000) return v;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (Array.isArray(v) && v.length <= 1000) return v.map(x => visit(x, depth + 1));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, visit(x, depth + 1)]));
    throw new Error('feedback_payload_invalid');
  }
  const parsed = visit(value, 0);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('feedback_payload_invalid');
  return parsed;
}
function str(v: FeedbackJson | undefined): string { if (typeof v !== 'string') throw new Error('feedback_payload_invalid'); return v; }
export type DecisionFeedbackReceipt = {
  id: string; message: string | null; correction: string | null; kind: string | null;
  sentiment: string; createdAt: string; status: string; trainingAllowed: boolean;
};
export type DecisionFeedbackHistory = {
  decisionId: string; createdAt: string; expiresAt: string; snapshot: FeedbackObject; feedback: DecisionFeedbackReceipt[];
};
export function parseDecisionFeedbackPage(value: unknown): { historyEnabled: boolean; modelImprovementEnabled: boolean; rows: DecisionFeedbackHistory[] } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('feedback_payload_invalid');
  const v = value as Record<string, unknown>;
  if (typeof v.history_enabled !== 'boolean' || typeof v.model_improvement_enabled !== 'boolean') throw new Error('feedback_payload_invalid');
  const rows = parseDecisionFeedbackHistory(v.rows);
  if (!v.history_enabled && rows.length) throw new Error('feedback_history_without_consent');
  return { historyEnabled: v.history_enabled, modelImprovementEnabled: v.model_improvement_enabled, rows };
}
export function parseDecisionFeedbackHistory(value: unknown): DecisionFeedbackHistory[] {
  if (!Array.isArray(value) || value.length > 20) throw new Error('feedback_payload_invalid');
  return value.map(raw => {
    const v = feedbackObject(raw), snapshot = feedbackObject(v.snapshot);
    if (snapshot.version !== 1 || typeof snapshot.query !== 'string' || !Array.isArray(snapshot.candidates)
      || !Array.isArray(v.feedback) || v.feedback.length > 900) throw new Error('feedback_payload_invalid');
    feedbackCandidateNames(snapshot.candidates);
    if (!Number.isFinite(Date.parse(str(v.created_at))) || !Number.isFinite(Date.parse(str(v.expires_at)))) throw new Error('feedback_payload_invalid');
    return { decisionId: str(v.decision_id), createdAt: str(v.created_at), expiresAt: str(v.expires_at), snapshot,
      feedback: v.feedback.map(rawReceipt => {
        const f = feedbackObject(rawReceipt);
        if (typeof f.training_allowed !== 'boolean' || !['new', 'reviewing', 'done'].includes(str(f.review_status))) throw new Error('feedback_payload_invalid');
        return { id: str(f.id), message: f.message === null ? null : str(f.message),
          correction: f.correction === null ? null : str(f.correction), kind: f.kind === null ? null : str(f.kind),
          sentiment: str(f.sentiment), createdAt: str(f.created_at), status: str(f.review_status), trainingAllowed: f.training_allowed };
      }) };
  });
}
const labels: Record<string, string> = {
  targetCity: 'Suchort', primaryIntent: 'Vorhaben', secondaryIntent: 'Zusätzliches Vorhaben',
  now: 'Zeitpunkt der Anfrage',
  dateTime: 'Zeit', localDate: 'Datum', localTime: 'Uhrzeit', timezone: 'Zeitzone', dayPhase: 'Tageszeit',
  group: 'Gruppe', size: 'Personen', minimumAge: 'Mindestalter', adultPresent: 'Erwachsene dabei',
  companionType: 'Begleitung', budget: 'Budget', amount: 'Betrag / Anzahl', currency: 'Währung',
  softPreferences: 'Wünsche', hardConstraints: 'Pflichtbedingungen', unresolvedTerms: 'Ungeklärte Begriffe',
  entities: 'Personen und Bezüge', facts: 'Erkannte Angaben', key: 'Angabe', value: 'Wert',
  modality: 'Verbindlichkeit', subjectIds: 'Gilt für', basis: 'Grundlage', logic: 'Verknüpfung',
  bindings: 'Zuordnung', extensions: 'Weitere Angaben', uncertainties: 'Unsicherheiten',
  weatherConditions: 'Wetterbedingungen', location: 'Ort', date: 'Datum', time: 'Uhrzeit',
  occasion: 'Anlass', moods: 'Stimmung', stayDuration: 'Aufenthaltsdauer', locationAuthority: 'Standortbezug',
  authorizedCity: 'Freigegebener Suchraum', deviceCityUsed: 'Automatischer Standort verwendet', state: 'Stand',
  startAt: 'Beginn', endAt: 'Ende', durationMinutes: 'Dauer in Minuten',
  REQUIRED: 'Erforderlich', PREFERRED: 'Gewünscht', CONTEXT: 'Kontext', NOT_REQUIRED: 'Nicht erforderlich',
  FORBIDDEN: 'Ausgeschlossen', EXPLICIT: 'Ausdrücklich genannt', UNKNOWN: 'Unbekannt',
  KNOWN: 'Bekannt', NOT_CONFIGURED: 'Nicht eingerichtet', NOT_AVAILABLE: 'Nicht verfügbar', DENIED: 'Nicht freigegeben',
  EAT: 'Essen gehen', COFFEE: 'Kaffee trinken', DRINK: 'Etwas trinken', ACTIVITY: 'Etwas unternehmen',
  MORNING: 'Morgens', AFTERNOON: 'Nachmittags', EVENING: 'Abends', NIGHT: 'Nachts',
};
export function feedbackInterpretationLines(value: FeedbackJson | undefined): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['Nicht aufgezeichnet'];
  const fields = ['targetCity', 'primaryIntent', 'secondaryIntent', 'occasion', 'moods', 'dateTime', 'group', 'budget',
    'stayDuration', 'hardConstraints', 'softPreferences', 'unresolvedTerms', 'locationAuthority'];
  const projected = Object.fromEntries(fields.filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]]));
  return feedbackDisplayLines(projected);
}
/** No inferred defaults: absent data stays absent. Keep subject/modality/logic visible. */
export function feedbackDisplayLines(value: FeedbackJson | undefined): string[] {
  if (value === undefined || value === null) return ['Nicht aufgezeichnet'];
  const enumFields = new Set(['primaryIntent', 'secondaryIntent', 'dayPhase', 'state', 'modality', 'basis', 'kind', 'operator', 'scope', 'companionType', 'stayDuration']);
  function flatten(v: FeedbackJson, path: string, translateEnum = false): string[] {
    if (v === null) return [`${path}: nicht angegeben`];
    if (Array.isArray(v)) return v.length ? v.flatMap((x, i) => flatten(x, `${path} ${i + 1}`, translateEnum)) : [`${path}: keine Angaben`];
    if (typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => flatten(x, [path, labels[k] ?? k].filter(Boolean).join(' › '), enumFields.has(k)));
    return [`${path}: ${typeof v === 'boolean' ? (v ? 'Ja' : 'Nein') : (translateEnum && typeof v === 'string' ? labels[v] ?? v : String(v))}`];
  }
  return flatten(value, '');
}
export function feedbackCandidateNames(value: FeedbackJson | undefined): string[] {
  return feedbackCandidateDescriptions(value).map(candidate => candidate.name);
}
export function feedbackCandidateDescriptions(value: FeedbackJson | undefined): { name: string; status: string[]; reasons: string[] }[] {
  if (!Array.isArray(value)) return [];
  return value.map(c => {
    const candidate = feedbackObject(c), p = feedbackObject(candidate.presentation);
    const availability: Record<string, string> = { open: 'Öffnungszeit bestätigt', closed: 'Zur Wunschzeit geschlossen', unknown: 'Öffnungszeit nicht bestätigt', expired: 'Zeitangaben veraltet', disputed: 'Zeitangaben widersprüchlich' };
    const status = [];
    if (candidate.tier === 'UNCONFIRMED_FALLBACK') status.push('Noch unbestätigter Vorschlag');
    if (typeof candidate.actualAvailability === 'string' && availability[candidate.actualAvailability]) status.push(availability[candidate.actualAvailability]);
    const reasons = Array.isArray(candidate.reasons) ? candidate.reasons.map(raw => {
      const reason = feedbackObject(raw);
      if (typeof reason.confirmed !== 'boolean') throw new Error('feedback_payload_invalid');
      return `${reason.confirmed ? '' : 'Nicht bestätigt: '}${str(reason.statement)}`;
    }) : [];
    return { name: `${str(p.name)}${typeof p.locality === 'string' ? ` · ${p.locality}` : ''}`, status, reasons };
  });
}
