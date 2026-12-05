"use client";
import {ProtectedImage} from "@/components/ProtectedImage";
import { useEffect, useState } from "react";
import { ContentRemovalDialog } from "./ContentRemovalDialog";
import { EmptyState, ErrorState, LoadingState, StatusBadge } from "./AdminUi";
import { getAdminMoments, type AdminMoment } from "@/lib/communityContent";
export function MomentContentManager() {
  const [query, setQuery] = useState(""), [status, setStatus] = useState("active"), [offset, setOffset] = useState(0), [revision, setRevision] = useState(0);
  const [data, setData] = useState<{items: AdminMoment[]; total: number} | null>(null), [error, setError] = useState(""), [loading, setLoading] = useState(true), [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<AdminMoment | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true); setError("");
      void getAdminMoments(query, status, offset, controller.signal).then((result) => { if (!controller.signal.aborted) setData(result); }).catch(() => { if (!controller.signal.aborted) setError("Die Moments konnten nicht geladen werden. Versuche es erneut."); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 250);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query, status, offset, revision]);
  return <section className="admin-momentManager" aria-label="Moments verwalten">
    <div className="admin-contentFilters"><label>Moments suchen<input value={query} maxLength={120} placeholder="Text, Person oder Spot" onChange={(e) => { setQuery(e.target.value); setOffset(0); }} /></label>
      <label>Status<select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }}><option value="active">Veröffentlicht & ausgeblendet</option><option value="published">Veröffentlicht</option><option value="hidden">Ausgeblendet</option><option value="deleted">Gelöscht</option><option value="all">Alle</option></select></label><button className="bi-actionButton" onClick={() => setRevision(r => r + 1)}>Aktualisieren</button></div>
    {notice && <p role="status">{notice}</p>}
    {error && <ErrorState message={error} onRetry={() => setRevision(r => r + 1)} />}
    {loading ? <LoadingState label="Moments werden geladen …" /> : !error && data && <>
      <p className="by-muted">{data.total} {data.total === 1 ? "Moment" : "Moments"} · nach deinen Filtern</p>
      {data.items.length === 0 ? <EmptyState title="Keine Moments gefunden" description="Ändere die Suche oder den Statusfilter." /> : <div className="admin-reviewGrid">{data.items.map(item => <article className="admin-reviewDetailCard" key={item.id}>
        <header><div><strong>{item.creator_name}</strong><span>{new Date(item.created_at).toLocaleString("de-CH", { dateStyle: "medium", timeStyle: "short" })}</span></div><StatusBadge tone={item.status === "deleted" ? "danger" : item.status === "hidden" ? "warning" : "success"}>{item.status === "deleted" ? "Gelöscht" : item.status === "hidden" ? "Ausgeblendet" : "Veröffentlicht"}</StatusBadge></header>
        <p className="admin-reviewText">{item.caption || "Moment ohne Text"}</p>
        <p>{item.spot_name || "Ohne Spot"} · {item.visibility === "public" ? "Öffentlich" : item.visibility === "followers" ? "Für Follower" : "Privat"}</p>
        {item.media[0]?.url && item.media[0].type === "image" && <ProtectedImage bucket="social-post-media" className="admin-momentPreview" src={item.media[0].url} alt="Moment-Aufnahme" />}
        <footer><span>{item.media[0]?.type === "video" ? "Enthält ein Video" : "Moment"}</span><button disabled={item.status === "deleted"} onClick={() => setSelected(item)}>{item.status === "deleted" ? "Bereits gelöscht" : "Moment löschen"}</button></footer>
      </article>)}</div>}
      <div className="admin-contentPagination"><button className="bi-actionButton" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 20))}>Zurück</button><span>Seite {Math.floor(offset / 20) + 1}</span><button className="bi-actionButton" disabled={offset + 20 >= data.total} onClick={() => setOffset(offset + 20)}>Weiter</button></div>
    </>}
    {selected && <ContentRemovalDialog key={selected.id} kind="moment" id={selected.id} preview={selected.caption || "Moment ohne Text"} onClose={() => setSelected(null)} onRemoved={() => { setSelected(null); setNotice("Moment gelöscht."); setData(current => current ? { items: status === "all" ? current.items.map(item => item.id === selected.id ? { ...item, status: "deleted" } : item) : current.items.filter(item => item.id !== selected.id), total: status === "all" ? current.total : Math.max(0, current.total - 1) } : null); if (data?.items.length === 1 && offset > 0) setOffset(offset - 20); else setRevision(r => r + 1); }} />}
  </section>;
}
