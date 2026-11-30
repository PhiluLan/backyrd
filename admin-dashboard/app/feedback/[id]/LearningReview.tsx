'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { feedbackError, feedbackAvailabilityLabel, feedbackContextLabel, type FeedbackDetail } from '@/lib/productFeedback';
import { feedbackObject, feedbackCandidateNames, feedbackCandidateDescriptions, type FeedbackObject } from '../../../../packages/shared/src/decision-feedback';
import { decisionFeedbackUnderstanding } from '../../../../packages/shared/src/decision-feedback-presentation';
import styles from '../feedback.module.css';

const dispositions = { pending: 'Noch nicht freigeben', approved: 'Für Trainingskatalog freigeben', rejected: 'Kein Lernfall', ambiguous: 'Unklar – zurückhalten', changed_intent: 'Geänderter Wunsch – kein Verständnisfehler' };

export default function LearningReview({ id, children, fallbackContext }: { id: string; children: ReactNode; fallbackContext: FeedbackDetail['feedback']['decision_context'] }) {
  const [detail, setDetail] = useState<FeedbackObject | null>(null), [reload, setReload] = useState(0);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [query, setQuery] = useState(''), [reference, setReference] = useState(''), [target, setTarget] = useState('');
  const [group, setGroup] = useState(''), [note, setNote] = useState(''), [disposition, setDisposition] = useState('pending');
  const [semantics, setSemantics] = useState(false), [privacy, setPrivacy] = useState(false);
  const [loading, setLoading] = useState(true), [needsReload, setNeedsReload] = useState(false);
  const keepDraft = useRef(false);
  const [showAll, setShowAll] = useState(false);
  const [showReasons, setShowReasons] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const { data, error: rpcError } = await supabase.rpc('admin_product_feedback_learning_detail_v1', { p_id: id }).abortSignal(controller.signal);
        if (rpcError) throw rpcError;
        if (data === null) throw new Error('feedback_not_found');
        const parsed = feedbackObject(data);
        if (!Number.isSafeInteger(parsed.revision) || typeof parsed.training_allowed !== 'boolean'
          || typeof parsed.consent_active !== 'boolean' || !Array.isArray(parsed.history)) throw new Error('feedback_response_invalid');
        const snapshot = parsed.snapshot === null ? null : feedbackObject(parsed.snapshot);
        if (snapshot) feedbackCandidateNames(snapshot.candidates);
        const draft = parsed.package === null ? null : feedbackObject(parsed.package);
        if (controller.signal.aborted) return;
        setDetail(parsed); setNeedsReload(false);
        if (!keepDraft.current) {
          setQuery(String(draft?.query ?? snapshot?.query ?? ''));
          setReference(JSON.stringify(draft?.reference ?? snapshot?.reference ?? null, null, 2));
          setTarget(JSON.stringify(draft?.target ?? { meaning: snapshot?.meaning ?? null, moment: null }, null, 2));
          setGroup(String(draft?.scenario_group ?? '')); setDisposition(String(parsed.disposition));
        } else setNotice('Aktueller Stand geladen. Dein Entwurf bleibt erhalten. Vergleiche den Serverstand und bestätige die Prüfungen erneut.');
        keepDraft.current = false;
        setSemantics(false); setPrivacy(false);
      } catch (e) { if (!controller.signal.aborted) setError(feedbackError(e)); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [id, reload]);
  const snapshot = detail?.snapshot ? feedbackObject(detail.snapshot) : null;
  const eligible = !!detail?.training_allowed && !!detail?.consent_active && !!snapshot && !['changed_intent', 'unclear'].includes(String(detail?.kind));
  const understanding = snapshot ? decisionFeedbackUnderstanding(snapshot) : null;
  const changed = () => { setSemantics(false); setPrivacy(false); setNotice(''); };
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (busy || loading || needsReload || !detail) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const { data, error: authError } = await supabase.auth.getSession();
      if (authError || !data.session) throw new Error('authentication_required');
      const response = await fetch('/api/feedback/learning-review', { method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session.access_token}` },
        body: JSON.stringify({ id, revision: detail.revision, disposition, note,
          package: ['approved', 'pending'].includes(disposition) ? { query, reference: JSON.parse(reference), target: JSON.parse(target),
            scenario_group: group, semantics_reviewed: semantics, privacy_reviewed: privacy } : null }),
      });
      if (!response.ok) {
        if (response.status === 409) setNeedsReload(true);
        setError(response.status === 409 ? 'Inzwischen geändert. Deine Eingaben bleiben erhalten; lade zuerst den aktuellen Stand.' : 'Nicht gespeichert. Prüfe die Einwilligung, den vollständigen strukturierten Zielwert und beide Prüfungen.');
        return;
      }
      setNotice('Prüfung gespeichert. Ein späterer Export prüft Schema, Einwilligung und Gültigkeit erneut.');
      setNote(''); setLoading(true); setReload(n => n + 1);
    } catch { setError('Nicht gespeichert. Deine Eingaben bleiben erhalten. Prüfe die Verbindung und das JSON-Format.'); }
    finally { setBusy(false); }
  }
  return <>
    <section className={`bi-card ${styles.reviewSection}`}>
      <div className="bi-kicker">2 · Anfrage und Verständnis vergleichen</div><h2>Was wollte die Person – und was kam an?</h2>
      {!!error && <p role="alert">{error} <button className="bi-button" disabled={loading || busy} onClick={() => { keepDraft.current = detail !== null; setError(''); setLoading(true); setReload(n => n + 1); }}>Aktuellen Stand laden</button></p>}
      {loading && <p role="status">Die gespeicherte Suche wird geladen …</p>}
      {detail && !!detail.correction && <div className={styles.userCorrection}><h3>So hat die Person ihren Wunsch korrigiert</h3><p className={styles.message}>{String(detail.correction)}</p></div>}
      {snapshot ? <>
        <div className={styles.comparison}>
          <div><h3>Ursprüngliche Anfrage</h3><p className={styles.message}>{String(snapshot.query)}</p></div>
          <div><h3>So wurde sie verstanden</h3><ul className={styles.understanding}>{(showAll ? understanding?.lines : understanding?.lines.slice(0, 4))?.map((line, i) => <li key={i}>{line}</li>)}</ul>
            {(understanding?.lines.length ?? 0) > 4 && <button type="button" className={styles.textButton} onClick={() => setShowAll(v => !v)}>{showAll ? 'Weniger Angaben anzeigen' : `Alle ${understanding?.lines.length} Angaben ansehen`}</button>}
          </div>
        </div>
        <h3>Diese Orte wurden vorgeschlagen</h3>
        {typeof snapshot.clarification === 'string' && <p>Rückfrage: {snapshot.clarification}</p>}
        <ol className={styles.candidates}>{feedbackCandidateDescriptions(snapshot.candidates).map((candidate, i) => <li key={i}><strong>{candidate.name}</strong>{candidate.status.map((line, j) => <p className={styles.muted} key={j}>{line}</p>)}{showReasons && [...new Set(candidate.reasons)].map((line, j) => <p key={j}>{line}</p>)}</li>)}</ol>
        {!feedbackCandidateNames(snapshot.candidates).length && <p className={styles.muted}>Es wurden keine Vorschläge ausgeliefert.</p>}
        {!!feedbackCandidateNames(snapshot.candidates).length && <button type="button" className={styles.textButton} onClick={() => setShowReasons(v => !v)}>{showReasons ? 'Begründungen schliessen' : 'Begründungen ansehen'}</button>}
      </> : !loading && <>
        <p className={styles.muted}>{error ? 'Die ursprüngliche Suche konnte nicht geladen werden. Bitte erneut versuchen, bevor du das Verständnis beurteilst.' : 'Die ursprüngliche Anfrage und das genaue Verständnis sind nicht mehr verfügbar oder wurden nicht aufgezeichnet. Fehlende Angaben werden nicht rekonstruiert.'}</p>
        {fallbackContext && <details className={styles.disclosure}><summary>Gespeicherte Kurzfassung ansehen</summary>
          <p className={styles.muted}>Diese Kurzfassung ersetzt keine vollständige Verständnisprüfung.</p>
          <dl className={styles.meta}><dt>Ort</dt><dd>{fallbackContext.city || 'Nicht erfasst'}</dd><dt>Vorhaben</dt><dd>{feedbackContextLabel(fallbackContext.intent, 'intent')}</dd><dt>Tageszeit</dt><dd>{feedbackContextLabel(fallbackContext.day_phase, 'day_phase')}</dd></dl>
          <ul>{fallbackContext.ranked_candidates.map((c, i) => <li key={i}>{c.name || 'Name nicht erfasst'} · {feedbackAvailabilityLabel(c.availability)}</li>)}</ul>
        </details>}
      </>}
      {detail && <p className={styles.trainingNotice}>{!snapshot ? 'Ohne ursprüngliche Suche kann daraus kein Trainingsfall freigegeben werden.'
        : !detail.training_allowed || !detail.consent_active ? 'Für diese Rückmeldung liegt keine gültige Trainingsfreigabe vor. Du kannst sie trotzdem fachlich prüfen.'
        : detail.disposition === 'approved' ? 'Der Fall wurde für den Trainingskatalog freigegeben. Ein Training wurde dadurch nicht gestartet.'
        : eligible ? 'Die Person erlaubt die Nutzung fürs Training. Die separate Trainingsprüfung steht noch aus.'
        : 'Diese Rückmeldung kann geprüft werden, ist aber kein freigabefähiger Verständnis-Lernfall.'}</p>}
    </section>
    {children}
    {!!notice && <p className={styles.success} role="status">{notice}</p>}
    {detail && <details className={`bi-card ${styles.disclosure}`}>
      <summary>Expertenbereich: Trainingsfall vorbereiten und freigeben</summary>
      <p className={styles.muted}>Für die normale Feedback-Prüfung musst du hier nichts ausfüllen. Hier bereitet das ML-Team einen geprüften Lernfall für eine spätere Trainingsrunde vor. Es startet kein Training und ändert das Live-Modell nicht.</p>
      {snapshot && <details className={styles.disclosure}><summary>Originaldaten und Versionsbelege ansehen</summary><pre className={styles.technicalData}>{JSON.stringify(snapshot, null, 2)}</pre></details>}
      <form className={styles.form} onSubmit={save}>
        <p className={styles.muted}>Trainingsstatus: {dispositions[String(detail.disposition) as keyof typeof dispositions] ?? 'Nicht eingeordnet'} · Revision {String(detail.revision)}</p>
        {!!detail.package && <details><summary>Aktuell gespeicherten Lernfall vergleichen</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(detail.package, null, 2)}</pre></details>}
        <label>Entscheidung<select aria-label="Entscheidung" className="bi-select" value={disposition} disabled={busy || loading} onChange={e => setDisposition(e.target.value)}>{Object.entries(dispositions).map(([key, label]) => <option key={key} value={key} disabled={key === 'approved' && !eligible}>{label}</option>)}</select></label>
        <p className={styles.muted}>Der Nutzertext bleibt unverändert. Der folgende Zielwert ist die fachlich korrigierte und deidentifizierte Trainingsfassung. Geänderte Wünsche und unklare Anfragen werden nicht als Verständnisfehler trainiert.</p>
        <label>Deidentifizierte Trainingsanfrage<textarea aria-label="Deidentifizierte Trainingsanfrage" className="bi-textarea" value={query} maxLength={8000} disabled={busy || loading} onChange={e => { setQuery(e.target.value); changed(); }} /></label>
        <label>Zeitreferenz (now, timezone)<textarea aria-label="Zeitreferenz (now, timezone)" className="bi-textarea" value={reference} disabled={busy || loading} onChange={e => { setReference(e.target.value); changed(); }} /></label>
        <label>Korrigierter Zielwert (vollständiges meaning und moment)<textarea aria-label="Korrigierter Zielwert (vollständiges meaning und moment)" className="bi-textarea" rows={12} value={target} maxLength={60000} disabled={busy || loading} onChange={e => { setTarget(e.target.value); changed(); }} /></label>
        <label>Szenariogruppe für getrennte Trainings- und Testfälle<input aria-label="Szenariogruppe für getrennte Trainings- und Testfälle" className="bi-input" value={group} maxLength={100} disabled={busy || loading} onChange={e => { setGroup(e.target.value); changed(); }} /></label>
        <label className={styles.reviewCheck}><input type="checkbox" checked={semantics} disabled={busy || loading} onChange={e => setSemantics(e.target.checked)} /> Bedeutung und Relevanz nach menschlichem Bewertungsmaßstab geprüft</label>
        <label className={styles.reviewCheck}><input type="checkbox" checked={privacy} disabled={busy || loading} onChange={e => setPrivacy(e.target.checked)} /> Persönliche Angaben entfernt, Herkunft und Szenariogruppe geprüft</label>
        <label>Begründung<textarea aria-label="Begründung" className="bi-textarea" value={note} maxLength={2000} required disabled={busy || loading} onChange={e => setNote(e.target.value)} /></label>
        <button className="bi-button" disabled={busy || loading || needsReload || (disposition === 'approved' && (!eligible || !semantics || !privacy))}>{busy ? 'Wird gespeichert …' : 'Lernfall prüfen und speichern'}</button>
      </form>
      <h3>Trainings-Prüfverlauf</h3>{Array.isArray(detail.history) && detail.history.map((entry, i) => { const h = feedbackObject(entry); return <p key={i}>{String(h.created_at)} · Änderung {String(h.revision)} · {dispositions[String(h.disposition) as keyof typeof dispositions] ?? 'Nicht eingeordnet'} · {String(h.note)}</p>; })}
    </details>}
  </>;
}
