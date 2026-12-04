"use client";
import { useEffect, useRef, useState } from "react";
import { contentRemovalError, removeCommunityContent, type ContentKind } from "@/lib/communityContent";

export function ContentRemovalDialog({ kind, id, preview, onClose, onRemoved }: {
  kind: ContentKind; id: string; preview: string; onClose: () => void; onRemoved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), running = useRef(false);
  const [reason, setReason] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const label = kind === "moment" ? "Moment" : "Review";
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (running.current || reason.trim().length < 10) return;
    running.current = true; setBusy(true); setError("");
    try { await removeCommunityContent(kind, id, reason); onRemoved(); }
    catch (cause) { setError(contentRemovalError(cause)); }
    finally { running.current = false; setBusy(false); }
  }
  return <dialog ref={dialog} className="admin-contentDialog" aria-labelledby="content-removal-title" onCancel={(event) => { event.preventDefault(); if (!running.current) onClose(); }}>
    <form onSubmit={submit}>
      <h2 id="content-removal-title">{label} löschen?</h2>
      <p>{kind === "review" ? "Das Review und daraus entstandene Moments verschwinden aus der App." : "Dieser Moment verschwindet aus der App. Ein zugehöriges Review bleibt bestehen."} Das lässt sich hier nicht rückgängig machen.</p>
      <blockquote>{preview || `${label} ohne Text`}</blockquote>
      <label htmlFor="content-removal-reason">Löschgrund (intern)</label>
      <textarea id="content-removal-reason" value={reason} onChange={(event) => setReason(event.target.value)} required minLength={10} maxLength={2000} rows={3} disabled={busy} placeholder="Zum Beispiel: versehentlich veröffentlichter Testinhalt" />
      <p className="admin-removalHint">Der Vorgang wird mit deinem Konto und dem Grund protokolliert. Betroffene Konten erhalten einen Hinweis mit Kontakt für Rückfragen. Der Grund bleibt intern; es gibt keine automatische Kontosperre.</p>
      {error && <p role="alert" className="admin-removalError">{error}</p>}
      <footer><button type="button" className="bi-actionButton" disabled={busy} onClick={onClose}>Abbrechen</button><button className="bi-primaryButton" type="submit" disabled={busy || reason.trim().length < 10}>{busy ? "Wird gelöscht …" : `${label} löschen`}</button></footer>
    </form>
  </dialog>;
}
