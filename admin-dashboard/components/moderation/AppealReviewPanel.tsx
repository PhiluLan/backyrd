"use client";
import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { moderationChanged } from "./ModerationTasksProvider";
import styles from "./moderation.module.css";
type RecordValue = Record<string, unknown>;
type Outcome = "upheld" | "overturned" | "modified";
const actionNames: Record<string, string> = {
  allow: "Freigegeben",
  limit: "Reichweite begrenzt",
  temporary_hide: "Vorübergehend ausgeblendet",
  remove: "Entfernt",
};
export function AppealReviewPanel({
  appeal,
  contentHash,
  imagesReady,
  onReload,
  originalReason,
}: {
  appeal: RecordValue;
  contentHash: string;
  imagesReady: boolean;
  onReload: () => void;
  originalReason?: string;
}) {
  const [outcome, setOutcome] = useState<Outcome | null>(null),
    [action, setAction] = useState(""),
    [note, setNote] = useState(""),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(""),
    [stale, setStale] = useState(false),
    [saved, setSaved] = useState(false);
  const id = typeof appeal.id === "string" ? appeal.id : "";
  const canSave = Boolean(
    id &&
      contentHash &&
      imagesReady &&
      outcome &&
      note.trim().length >= 10 &&
      note.trim().length <= 2000 &&
      (outcome !== "modified" || action) &&
      !stale &&
      !saving &&
      !saved,
  );
  async function save() {
    if (!canSave) return;
    setSaving(true);
    setError("");
    try {
      const r = await supabase.rpc("safety_admin_decide_appeal_v2", {
        p_appeal_id: id,
        p_expected_content_hash: contentHash,
        p_outcome: outcome,
        p_reviewer_note: note.trim(),
        p_replacement_action: outcome === "modified" ? action : null,
      });
      if (r.error || r.data?.ok !== true || r.data?.appeal_id !== id) {
        setStale(true);
        if (r.error?.message.includes("content_changed_review_again")) {
          setStale(true);
          setError(
            "Der Inhalt wurde inzwischen geändert. Lade den aktuellen Stand und prüfe ihn erneut.",
          );
        } else
          setError(
            "Die Entscheidung wurde nicht bestätigt. Deine Begründung bleibt erhalten. Lade den aktuellen Stand vor einem erneuten Versuch.",
          );
        return;
      }
      setSaved(true);
      moderationChanged();
      onReload();
    } catch {
      setStale(true);
      setError(
        "Die Entscheidung wurde nicht bestätigt. Deine Begründung bleibt erhalten.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className={styles.appeal} aria-label="Einspruch bearbeiten">
      <span className={styles.eyebrow}>Neue Aufgabe · Einspruch</span>
      <h2>Einspruch prüfen</h2>
      <p className={styles.muted}>
        Beurteile den Inhalt und die Begründung unabhängig von der ersten
        Entscheidung.
      </p>
      <h3>Begründung des Nutzers</h3>
      <blockquote className={styles.preview}>
        {typeof appeal.statement === "string"
          ? appeal.statement
          : "Eine Begründung ist nicht verfügbar."}
      </blockquote>
      <p>
        Bisherige Entscheidung:{" "}
        <strong>
          {actionNames[String(appeal.original_action)] ??
            "Siehe Entscheidungsverlauf"}
        </strong>
      </p>
      {originalReason ? (
        <>
          <h3>Grund der bisherigen Entscheidung</h3>
          <blockquote className={styles.preview}>{originalReason}</blockquote>
        </>
      ) : null}
      {saved ? (
        <p role="status">
          Einspruch entschieden. Die Arbeitsliste wird aktualisiert.
        </p>
      ) : (
        <>
          <fieldset className={styles.choices}>
            <legend>Dein Prüfergebnis</legend>
            {(
              [
                {
                  value: "overturned",
                  label: "Einspruch annehmen",
                  detail: "Die ursprüngliche Entscheidung aufheben.",
                },
                {
                  value: "upheld",
                  label: "Entscheidung bestätigen",
                  detail: "Die bisherige Maßnahme bleibt bestehen.",
                },
                {
                  value: "modified",
                  label: "Maßnahme anpassen",
                  detail: "Eine andere Maßnahme begründet festlegen.",
                },
              ] as const
            ).map((o) => (
              <label className={styles.choice} key={o.value}>
                <span>
                  <input
                    type="radio"
                    name="appeal-outcome"
                    value={o.value}
                    checked={outcome === o.value}
                    onChange={() => setOutcome(o.value)}
                    disabled={saving || stale}
                  />
                  <strong>{o.label}</strong>
                </span>
                <span className={styles.meta}>{o.detail}</span>
              </label>
            ))}
          </fieldset>
          {outcome === "modified" ? (
            <label>
              Neue Maßnahme
              <select
                value={action}
                onChange={(e) => setAction(e.target.value)}
                disabled={saving || stale}
              >
                <option value="">Bitte wählen</option>
                {Object.entries(actionNames).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            Begründung für den Nutzer
            <textarea
              value={note}
              maxLength={2000}
              rows={5}
              onChange={(e) => setNote(e.target.value)}
              disabled={saving || stale}
              placeholder="Erkläre nachvollziehbar, warum du so entschieden hast (mindestens 10 Zeichen)."
            />
          </label>
          {!imagesReady ? (
            <p role="status">
              Die Bildbelege müssen vollständig geladen sein, bevor du
              entscheiden kannst.
            </p>
          ) : null}
          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
          {stale ? (
            <button className={styles.secondary} onClick={onReload}>
              Aktuellen Stand laden
            </button>
          ) : (
            <button
              className={styles.primary}
              disabled={!canSave}
              onClick={() => void save()}
            >
              {saving ? "Wird gespeichert …" : "Einspruch entscheiden"}
            </button>
          )}
        </>
      )}
    </section>
  );
}
