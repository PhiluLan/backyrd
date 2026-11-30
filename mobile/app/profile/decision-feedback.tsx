import React, { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScreenHeader } from '@/components/foundation/Screen';
import { StateView } from '@/components/foundation/StateView';
import { ProductText as Text, ProductTextInput as TextInput } from '@/components/foundation/AppText';
import { supabase } from '@/lib/supabase';
import { setMyConsent } from '@/lib/consent';
import { decisionFeedbackUnderstanding } from '../../../packages/shared/src/decision-feedback-presentation';
import { backyrdTheme as theme } from '@/theme/backyrd';
import { decisionFeedbackKinds, feedbackCandidateNames, feedbackCandidateDescriptions, parseDecisionFeedbackPage,
  type DecisionFeedbackHistory, type DecisionFeedbackKind } from '../../../packages/shared/src/decision-feedback';

const sentiments = { helpful: 'Richtig verstanden', almost: 'Teilweise verstanden', not_helpful: 'Falsch verstanden' } as const;
type Sentiment = keyof typeof sentiments;
const statusCopy: Record<string, string> = { new: 'Eingegangen', reviewing: 'Wird geprüft', done: 'Geprüft' };
const date = (v: string) => new Date(v).toLocaleString('de-CH');

export default function DecisionFeedbackScreen() {
  const router = useRouter();
  const [rows, setRows] = useState<DecisionFeedbackHistory[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showReasons, setShowReasons] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const feedbackTop = useRef(0);
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false), [consent, setConsent] = useState(false), [allowTraining, setAllowTraining] = useState(false);
  const [historyEnabled, setHistoryEnabled] = useState(false);
  const [sentiment, setSentiment] = useState<Sentiment | null>(null), [kind, setKind] = useState<DecisionFeedbackKind>('understanding');
  const [message, setMessage] = useState(''), [correction, setCorrection] = useState('');
  const inFlight = useRef(false), generation = useRef(0);
  const current = rows.find(r => r.decisionId === selected);
  const understanding = current ? decisionFeedbackUnderstanding(current.snapshot) : null;
  const load = useCallback(async (more = false) => {
    const run = ++generation.current;
    setLoading(true); setError('');
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) { router.replace('/auth/login'); return; }
      const cursor = more ? rows.at(-1) : undefined;
      const { data, error: rpcError } = await supabase.rpc('my_product_decision_feedback_history_v1', {
          p_before: cursor?.createdAt ?? null, p_before_id: cursor?.decisionId ?? null, p_decision_id: more ? null : selected,
        });
      if (rpcError) throw rpcError;
      const result = parseDecisionFeedbackPage(data), page = result.rows;
      if (generation.current !== run) return;
      setRows(old => !result.historyEnabled ? [] : selected && !more ? old.flatMap(row => row.decisionId === selected ? page : [row]) : more ? [...old, ...page.filter(r => !old.some(x => x.decisionId === r.decisionId))] : page);
      setConsent(result.modelImprovementEnabled); setHistoryEnabled(result.historyEnabled);
      if (!result.historyEnabled) { setSelected(null); setAllowTraining(false); }
      if (selected && !more && !page.length) { setSelected(null); setNotice('Diese Suche ist nicht mehr verfügbar oder die Aufbewahrungsfrist ist abgelaufen.'); }
      if (more && !page.length) setNotice('Keine weiteren Suchen in den letzten 30 Tagen.');
    } catch {
      if (generation.current === run) setError('Der Feedback-Verlauf konnte nicht geladen werden. Bitte versuche es erneut.');
    } finally { if (generation.current === run) setLoading(false); }
  }, [router, rows, selected]);
  // A fresh server read on return includes review progress and consent withdrawals.
  const initialLoad = useRef(load); initialLoad.current = load;
  useFocusEffect(useCallback(() => {
    void initialLoad.current();
    return () => { generation.current++; };
  }, []));

  async function mutate(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError(''); setNotice('');
    try { await action(); } catch {
      setError('Nicht gespeichert. Deine Eingaben bleiben erhalten. Bitte prüfe die Verbindung und versuche es erneut.');
    } finally { inFlight.current = false; setBusy(false); }
  }
  function open(row: DecisionFeedbackHistory) {
    scroll.current?.scrollTo({ y: 0, animated: false }); setShowDetails(false); setShowReasons(false); setSelected(row.decisionId); setMessage(''); setCorrection(''); setSentiment(null);
    setKind('understanding'); setAllowTraining(false); setError(''); setNotice('');
  }
  async function submit() {
    if (!current || !sentiment) return;
    const { data, error: rpcError } = await supabase.rpc('submit_product_decision_correction_v1', {
      p_decision_id: current.decisionId, p_sentiment: sentiment, p_kind: kind,
      p_message: message.trim(), p_correction: correction.trim(),
      p_training_allowed: consent && allowTraining && kind !== 'changed_intent' && kind !== 'unclear',
    });
    if (rpcError || typeof data !== 'string') throw rpcError ?? new Error('feedback_receipt_missing');
    setMessage(''); setCorrection(''); setAllowTraining(false);
    setNotice('Danke. Deine Rückmeldung ist gespeichert und wird geprüft.');
    await load();
  }
  const button = (label: string, onPress: () => void, active = false, disabled = false) => (
    <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: active, disabled }} disabled={disabled}
      onPress={onPress} style={[styles.button, active && styles.active, disabled && styles.disabled]}>
      <Text style={active ? styles.activeText : styles.text}>{label}</Text>
    </Pressable>
  );
  return <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
    <Stack.Screen options={{ headerShown: false }} />
    <ScreenHeader title={current ? 'Deine Suche prüfen' : 'NukNuk Feedback'} eyebrow="Beta · Dein Beitrag"
      subtitle={current ? "Vergleiche deine Anfrage mit dem, was erkannt wurde. Stimmt das für dich?" : "Wähle eine Suche und sag uns, was gepasst hat."}
      backLabel={selected ? 'Zurück zum Feedback-Verlauf' : 'Zurück zum Profil'}
      onBack={() => selected ? setSelected(null) : router.canGoBack() ? router.back() : router.replace('/profile')} />
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      {!!error && <StateView kind="error" title="Das hat nicht geklappt" message={error} actionLabel="Verlauf neu laden" onAction={() => void load()} />}
      {!!notice && <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text>}
      {loading && <StateView kind="loading" title="Deine Suchen werden geladen" />}
      {!current && !loading && !error && <View style={styles.card}>
        <Text style={styles.heading}>Freiwilliger Beta-Suchverlauf</Text>
        <Text style={styles.muted}>Speichere neue Suchanfragen, das erkannte Verständnis und die bereitgestellten Vorschläge für 30 Tage. Wenn du Feedback sendest, sieht das Admin-Team den zugehörigen Kontext. Abschalten löscht diese Suchprotokolle und offene Trainingsfreigaben. Modelltraining braucht eine zusätzliche Freigabe.</Text>
        <View style={styles.switchRow}><Text style={styles.text}>Beta-Suchverlauf erlauben</Text><Switch accessibilityLabel="Beta-Suchverlauf erlauben" disabled={busy} value={historyEnabled} onValueChange={value => void mutate(async () => {
          await setMyConsent('decision_feedback_history', value); if (!value) { setRows([]); setSelected(null); setAllowTraining(false); } await load();
          setNotice(value ? 'Deine nächsten Suchen erscheinen hier. Frühere Anfragen werden nicht nachträglich gespeichert.' : 'Suchprotokolle und offene Trainingsfreigaben wurden entfernt.');
        })} /></View>
      </View>}
      {!current && !loading && <>
        <Text style={styles.muted}>Hier erscheinen neue Suchen für 30 Tage. Ältere Anfragen werden nicht nachträglich rekonstruiert. Dies ist Feedback zur Suche, keine Bewertung eines Ortes.</Text>
        {!rows.length && !error && <StateView kind="empty" title="Noch keine Suchen aufgezeichnet" message={historyEnabled ? 'Nach deiner nächsten Wohin-Suche kannst du hier Verständnis und Vorschläge prüfen.' : 'Aktiviere den freiwilligen Beta-Suchverlauf, wenn du deine künftigen Suchen prüfen möchtest.'} />}
        {rows.map(row => <Pressable accessibilityRole="button" accessibilityLabel={`Suche prüfen: ${String(row.snapshot.query)}`} key={row.decisionId} style={styles.card} onPress={() => open(row)}>
          <Text style={styles.muted}>{date(row.createdAt)}</Text><Text style={styles.heading}>{String(row.snapshot.query)}</Text>
          <Text style={styles.muted}>{feedbackCandidateNames(row.snapshot.candidates).join(' · ') || 'Keine Vorschläge ausgeliefert'}</Text>
          <Text style={styles.notice}>{row.feedback.length ? `${row.feedback.length} Rückmeldung(en) · ${statusCopy[row.feedback[0].status]}` : 'Verständnis prüfen →'}</Text>
        </Pressable>)}
        {!!rows.length && button('Weitere Suchen laden', () => void load(true), false, busy || loading)}
      </>}
      {current && <>
        <View style={styles.card}><Text style={styles.heading}>Deine Anfrage</Text><Text style={styles.text}>{String(current.snapshot.query)}</Text><Text style={styles.muted}>{date(current.createdAt)}</Text></View>
        <View style={styles.card}><Text style={styles.heading}>So wurde deine Anfrage verstanden</Text>
          <Text style={styles.muted}>Das sind die gespeicherten Angaben zu deiner Suche. Vergleiche sie mit deinem Wunsch oben.</Text>
          {(showDetails ? understanding?.lines : understanding?.lines.slice(0, 4))?.map((line, i) => <Text key={i} style={styles.text}>{line}</Text>)}
          {(understanding?.lines.length ?? 0) > 4 && button(showDetails ? 'Weniger anzeigen' : `Alle ${understanding?.lines.length} Angaben ansehen`, () => setShowDetails(v => !v))}
        </View>
        <View style={styles.card}><Text style={styles.heading}>Diese Orte wurden dir vorgeschlagen</Text>
          {typeof current.snapshot.clarification === 'string' && <Text style={styles.text}>Rückfrage: {current.snapshot.clarification}</Text>}
          {feedbackCandidateDescriptions(current.snapshot.candidates).map((candidate, i) => <View key={i} style={{ gap: 4 }}>
            <Text style={styles.text}>{i + 1}. {candidate.name}</Text>
            {candidate.status.map((line, j) => <Text key={j} style={styles.muted}>{line}</Text>)}
            {showReasons && [...new Set(candidate.reasons)].map((line, j) => <Text key={j} style={styles.muted}>{line}</Text>)}
          </View>)}
          {!feedbackCandidateNames(current.snapshot.candidates).length && <Text style={styles.muted}>Keine Vorschläge ausgeliefert.</Text>}
          {!!feedbackCandidateNames(current.snapshot.candidates).length && button(showReasons ? 'Begründungen schliessen' : 'Begründungen ansehen', () => setShowReasons(v => !v))}
        </View>
        <View onLayout={event => { feedbackTop.current = event.nativeEvent.layout.y; }} style={styles.card}><Text style={styles.heading}>Stimmt das mit deinem Wunsch überein?</Text>
          {Object.entries(sentiments).map(([key, label]) => button(label, () => { setSentiment(key as Sentiment); if (key === 'helpful') setCorrection(''); }, sentiment === key, busy))}
          {!sentiment && <Text style={styles.muted}>Wähle zuerst eine Antwort. Wenn etwas fehlt oder falsch ist, kannst du es danach beschreiben.</Text>}
          {!!sentiment && <>
          {sentiment !== 'helpful' && <><Text style={styles.heading}>Worum geht es?</Text>
          {Object.entries(decisionFeedbackKinds).map(([key, label]) => button(label, () => setKind(key as DecisionFeedbackKind), kind === key, busy))}</>}
          <Text style={styles.text}>{sentiment === 'helpful' ? 'Möchtest du etwas ergänzen? (freiwillig)' : 'Was fehlt oder ist falsch?'}</Text>
          <TextInput accessibilityLabel="Dein detailliertes Feedback" editable={!busy} multiline maxLength={1000} value={message} onChangeText={setMessage} style={styles.input} placeholder="Beschreibe kurz, was richtig oder falsch war." placeholderTextColor={theme.color.textMuted} />
          {sentiment !== 'helpful' && <><Text style={styles.text}>Was hast du gemeint?</Text>
          <TextInput accessibilityLabel="Deine Korrektur" editable={!busy} multiline maxLength={2000} value={correction} onChangeText={setCorrection} style={styles.input} placeholder="Zum Beispiel: Zug ist der Suchort, keine Zugfahrt." placeholderTextColor={theme.color.textMuted} /></>}
          <Text style={styles.muted}>Bitte keine Namen, Kontaktdaten oder privaten Adressen eintragen. Dein Feedback funktioniert auch ohne Trainingsfreigabe.</Text>
          <Text style={styles.heading}>Freiwillig zum Training beitragen</Text>
          <Text style={styles.muted}>Freigegebene Anfragen und Korrekturen werden erst nach menschlicher Prüfung und Entfernung persönlicher Angaben für ein späteres Training verwendet. Widerruf sperrt künftige Trainings; bereits trainierte Modelle werden dadurch nicht automatisch zurückgesetzt.</Text>
          <View style={styles.switchRow}><Text style={styles.text}>Modellverbesserung erlauben</Text><Switch accessibilityLabel="Einwilligung zur Modellverbesserung" disabled={busy} value={consent} onValueChange={value => void mutate(async () => { await setMyConsent('model_improvement', value); setConsent(value); setAllowTraining(false); await load(); })} /></View>
          {consent && kind !== 'changed_intent' && kind !== 'unclear' && <View style={styles.switchRow}><Text style={styles.text}>Diese Rückmeldung freigeben</Text><Switch accessibilityLabel="Diese Rückmeldung zum Training freigeben" disabled={busy} value={allowTraining} onValueChange={setAllowTraining} /></View>}
          {button(busy ? 'Wird gespeichert …' : 'Feedback senden', () => void mutate(submit), true, busy || loading || !sentiment || (!message.trim() && !correction.trim() && sentiment !== 'helpful'))}
          </>}
        </View>
        {current.feedback.map(f => <View style={styles.card} key={f.id}>
          <Text style={styles.heading}>{statusCopy[f.status]} · {date(f.createdAt)}</Text>
          <Text style={styles.text}>{f.message || 'Ohne zusätzliche Nachricht'}</Text>
          {!!f.correction && <Text style={styles.text}>Deine Korrektur: {f.correction}</Text>}
          <Text style={styles.muted}>{f.trainingAllowed ? 'Für geprüftes Training freigegeben' : 'Keine Trainingsfreigabe'}</Text>
          {f.trainingAllowed && button('Trainingsfreigabe widerrufen', () => void mutate(async () => {
            const { error: rpcError } = await supabase.rpc('withdraw_product_feedback_training_v1', { p_id: f.id });
            if (rpcError) throw rpcError; await load(); setNotice('Die Freigabe für künftige Trainings wurde entfernt.');
          }), false, busy)}
        </View>)}
      </>}
    </ScrollView>
    {current && <View style={styles.footer}>
      {button('Feedback geben', () => scroll.current?.scrollTo({ y: feedbackTop.current, animated: true }), true)}
    </View>}
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.color.background },
  content: { padding: 20, paddingBottom: 100, gap: 16 },
  footer: { paddingHorizontal: 20, paddingVertical: 10, borderTopWidth: 1, borderTopColor: theme.color.border },
  card: { padding: 20, gap: 12, borderRadius: 24, backgroundColor: theme.color.surface, borderWidth: 1, borderColor: theme.color.border },
  heading: { color: theme.color.textPrimary, fontSize: 19, fontWeight: '700' },
  text: { color: theme.color.textPrimary, fontSize: 15, lineHeight: 22, flexShrink: 1 },
  muted: { color: theme.color.textSecondary, fontSize: 14, lineHeight: 21 },
  notice: { color: theme.color.pink, fontSize: 15, lineHeight: 22 },
  button: { minHeight: 48, padding: 14, borderRadius: 16, borderColor: theme.color.border, borderWidth: 1 },
  active: { backgroundColor: theme.color.pink }, activeText: { color: theme.color.onAccent, fontWeight: '700' },
  disabled: { opacity: 0.5 }, input: { minHeight: 100, textAlignVertical: 'top', padding: 14, borderRadius: 16, borderWidth: 1, borderColor: theme.color.border, color: theme.color.textPrimary },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
});
