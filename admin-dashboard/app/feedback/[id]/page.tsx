"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { dateTime } from "@/lib/intelligence";
import { feedbackError, feedbackKinds, feedbackStatuses, parseFeedbackDetail, reviewValidation, type FeedbackDetail, type FeedbackKind, type FeedbackStatus } from "@/lib/productFeedback";
import styles from "../feedback.module.css";
import LearningReview from './LearningReview';

export default function FeedbackDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <FeedbackDetailContent key={id} id={id} />;
}

function FeedbackDetailContent({ id }: { id: string }) {
  const [detail, setDetail] = useState<FeedbackDetail | null>(null), [refresh, setRefresh] = useState(0);
  const [status, setStatus] = useState<FeedbackStatus>("new"), [kind, setKind] = useState<FeedbackKind | "">("");
  const [note, setNote] = useState(""), [issueRef, setIssueRef] = useState("");
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const { data, error: rpcError } = await supabase.rpc("admin_product_feedback_detail_v1", { p_id: id }).abortSignal(controller.signal);
        if (rpcError) throw rpcError;
        const result = parseFeedbackDetail(data);
        if (controller.signal.aborted) return;
        setDetail(result); setStatus(result.feedback.review_status); setKind(result.feedback.issue_kind ?? "");
        setNote(result.feedback.internal_note); setIssueRef(result.feedback.issue_ref);
      } catch (failure) { if (!controller.signal.aborted) setError(feedbackError(failure)); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [id, refresh]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!detail || saving) return;
    const validation = reviewValidation(status, note, issueRef);
    if (validation) { setError(validation); return; }
    setSaving(true); setError(""); setNotice("");
    try {
      const { data, error: rpcError } = await supabase.rpc("admin_review_product_feedback_v1", {
        p_id: id, p_expected_revision: detail.feedback.review_revision, p_status: status,
        p_kind: kind || null, p_note: note.trim(), p_issue_ref: issueRef.trim(),
      });
      if (rpcError) throw rpcError;
      if (typeof data !== "number" || !Number.isSafeInteger(data)) throw new Error("feedback_receipt_missing");
      setNotice("Prüfung gespeichert. Für ein Modelltraining bleibt eine separate fachliche Freigabe erforderlich.");
      setLoading(true);
      setRefresh(value => value + 1);
    } catch (failure) { setError(feedbackError(failure)); }
    finally { setSaving(false); }
  }
  const f = detail?.feedback;
  return <div className="bi-page">
    <Link className="bi-back" href="/feedback">← Zum Feedback-Eingang</Link>
    <header className="bi-header"><div><div className="bi-eyebrow">Produktqualität</div><h1>Feedback prüfen</h1><p>Lies die Rückmeldung, vergleiche die Suche und halte fest, was als Nächstes passiert.</p></div></header>
    {error && <div className="bi-error" role="alert">{error}<div className={styles.actions}><button className="bi-button" disabled={loading || saving} onClick={() => { setLoading(true); setError(""); setDetail(null); setNotice(""); setRefresh(v => v + 1); }}>Aktuellen Stand laden · Eingaben verwerfen</button></div></div>}
    {notice && <p className={styles.success} role="status">{notice}</p>}
    {loading && <div className="bi-state" role="status">Rückmeldung wird geladen …</div>}
    {f && !loading && <>
      <section className={`bi-card ${styles.reviewSection}`}>
        <div className="bi-kicker">1 · Rückmeldung lesen</div>
        <div className={styles.sectionHeading}><h2>{f.sentiment === "helpful" ? "Positive Rückmeldung" : f.sentiment === "almost" ? "Teilweise passend" : "Etwas hat nicht gepasst"}</h2><span className="bi-badge">{feedbackStatuses[f.review_status]}</span></div>
        <p className={styles.muted}>{dateTime(f.created_at)}</p>
        <p className={styles.message}>{f.message || "Die Rückmeldung enthält keinen zusätzlichen Kommentar."}</p>
      </section>
      <LearningReview id={id} fallbackContext={f.decision_context}>
        <section className={`bi-card ${styles.reviewSection}`}>
          <div className="bi-kicker">3 · Nächsten Schritt festhalten</div><h2>Was machen wir mit dieser Rückmeldung?</h2>
          <p className={styles.muted}>{f.sentiment === 'helpful'
            ? 'Prüfe, ob Anfrage und Verständnis zusammenpassen. Wenn alles stimmt, kannst du die Rückmeldung mit einer kurzen Notiz abschliessen.'
            : 'Beschreibe kurz, was falsch war und was stattdessen gemeint ist. Lass den Fall in Prüfung, solange eine Klärung oder Korrektur fehlt.'}</p>
          <form className={styles.form} onSubmit={save}>
            <label>Wie geht es weiter?<select aria-label="Status" className="bi-select" value={status} disabled={saving} onChange={e => setStatus(e.target.value as FeedbackStatus)}>
              <option value="new">Noch offen lassen</option><option value="reviewing">Weiter prüfen oder korrigieren</option><option value="done">Prüfung abschliessen</option>
            </select></label>
            <label>Dein Prüfergebnis<textarea aria-label="Dein Prüfergebnis" className="bi-textarea" maxLength={2000} value={note} disabled={saving} onChange={e => setNote(e.target.value)} placeholder={f.sentiment === 'helpful' ? 'Zum Beispiel: Ort, Zeit und Wunsch wurden richtig verstanden.' : 'Was war falsch? Was wäre richtig? Was ist noch zu klären?'} /></label>
            <p className={styles.muted}>Zum Abschliessen ist eine kurze Begründung erforderlich. Diese Prüfung allein gibt noch keinen Fall für das Modelltraining frei.</p>
            <details className={styles.disclosure}><summary>Optional: Thema zuordnen</summary><div className={styles.form}>
              <label>Thema<select aria-label="Woran lag es?" className="bi-select" value={kind} disabled={saving} onChange={e => setKind(e.target.value as FeedbackKind | "")}><option value="">Keine Zuordnung</option>{Object.entries(feedbackKinds).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
              <label>Thema oder Ticket<input className="bi-input" maxLength={120} value={issueRef} disabled={saving} onChange={e => setIssueRef(e.target.value)} placeholder="Zum Beispiel: Ortsverständnis" /></label>
              <small className={styles.muted}>Fälle mit demselben Thema lassen sich im Feedback-Eingang gemeinsam finden.</small>
            </div></details>
            <button className="bi-button" type="submit" disabled={saving}>{saving ? "Wird gespeichert …" : "Prüfung speichern"}</button>
          </form>
        </section>
      </LearningReview>
      <details className={`bi-card ${styles.disclosure}`}><summary>Bisherige Bearbeitung ({detail.history.length})</summary>
        {detail.history.length ? detail.history.map(entry => <article className={styles.history} key={entry.revision}>
          <strong>{feedbackStatuses[entry.before_review.status]} → {feedbackStatuses[entry.after_review.status]}</strong><p>{entry.after_review.kind ? feedbackKinds[entry.after_review.kind] : "Ohne Themen-Zuordnung"}{entry.after_review.issue_ref ? ` · ${entry.after_review.issue_ref}` : ""}</p><p className={styles.message}>{entry.after_review.note || "Keine interne Notiz"}</p><small>{dateTime(entry.created_at)}</small>
        </article>) : <p className={styles.muted}>Noch keine Bearbeitung.</p>}
      </details>
      <details className={`bi-card ${styles.disclosure}`}><summary>Technische Zuordnung</summary><dl className={styles.meta}><dt>Feedback-ID</dt><dd>{f.id}</dd><dt>Decision-ID</dt><dd>{f.decision_id || "Nicht erfasst"}</dd><dt>Plattform</dt><dd>{f.client_context.platform || "Nicht erfasst"}</dd><dt>App-Version</dt><dd>{f.client_context.app_version || "Nicht erfasst"}</dd><dt>App-Update</dt><dd>{f.client_context.update_id || "Nicht erfasst"}</dd></dl></details>
    </>}
  </div>;
}
