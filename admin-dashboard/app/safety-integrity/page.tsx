"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import {
  parseInbox,
  taskKinds,
  taskLabels,
  taskTitle,
  taskNextStep,
  type Inbox,
  type InboxView,
  type TaskKind,
} from "@/lib/moderationInbox";
import styles from "@/components/moderation/moderation.module.css";
const names: Record<string, string> = {
  review: "Review",
  moment: "Moment",
  profile: "Profil",
  comment: "Kommentar",
  spot: "Spot",
  owner_spot_profile: "Owner-Änderung",
  owner_spot_intelligence: "Owner-Angabe",
};
const actions: Record<string, string> = {
  allow: "Freigegeben",
  allow_log: "Sichtbar gelassen",
  remove: "Entfernt",
  temporary_hide: "Ausgeblendet",
  limit: "Reichweite begrenzt",
  upheld: "Entscheidung bestätigt",
  overturned: "Einspruch angenommen",
  modified: "Maßnahme angepasst",
  block_submit: "Einreichung blockiert",
  escalate: "Weitergeleitet",
};
function Workspace() {
  const params = useSearchParams(),
    router = useRouter();
  const view: InboxView = params.get("view") === "history" ? "history" : "open";
  const raw = params.get("kind") ?? "all",
    kind: TaskKind | "all" = taskKinds.includes(raw as TaskKind)
      ? (raw as TaskKind)
      : "all";
  const query = (params.get("q") ?? "").slice(0, 160);
  const page = Math.min(
    4001,
    Math.max(1, Math.floor(Number(params.get("page")) || 1)),
  );
  const offset = (Math.floor(page) - 1) * 25;
  const [draft, setDraft] = useState({query, text:query});
  const search=draft.query===query?draft.text:query;
  const [revision,setRevision]=useState(0);
  const requestKey=JSON.stringify([view,kind,query,offset,revision]);
  const [result,setResult]=useState<{key:string;data:Inbox|null;error:boolean}|null>(null);
  const loading=result?.key!==requestKey;
  const data=loading?null:result?.data;
  const error=!loading&&result?.error;
  const href = useCallback((v: InboxView, k: TaskKind | "all", q = query, p = 1) => {
    const s = new URLSearchParams();
    if (v === "history") s.set("view", v);
    if (k !== "all") s.set("kind", k);
    if (q) s.set("q", q);
    if (p > 1) s.set("page", String(p));
    return `/safety-integrity${s.size ? "?" + s : ""}`;
  },[query]);
  useEffect(() => {
    if (search === query) return;
    const timer = setTimeout(
      () =>
        router.replace(href(view, kind, search.slice(0, 160)), {
          scroll: false,
        }),
      300,
    );
    return () => clearTimeout(timer);
  }, [search, query, view, kind, router, href]);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const r = await supabase
          .rpc("safety_admin_task_inbox_v1", {
            p_view: view,
            p_kind: kind,
            p_search: query,
            p_limit: 25,
            p_offset: offset,
          })
          .abortSignal(controller.signal);
        if (r.error) throw r.error;
        const d = parseInbox(r.data);
        if (!controller.signal.aborted) setResult({key:requestKey,data:d,error:false});
      } catch {
        if (!controller.signal.aborted) setResult({key:requestKey,data:null,error:true});
      }
    })();
    return () => controller.abort();
  }, [view, kind, query, offset, requestKey]);
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === "visible") setRevision((x) => x + 1);
    };
    const interval = window.setInterval(update, 45000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("backyrd:moderation-changed", update);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("backyrd:moderation-changed", update);
    };
  }, []);
  const refresh = () => setRevision((x) => x + 1);
  return (
    <div className={styles.page} data-moderation-workspace>
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>
            Moderation · Deine Arbeitsliste
          </span>
          <h1>
            {view === "history"
              ? "Erledigte Aufgaben"
              : kind === "technical"
                ? "Prüfprobleme klären"
                : "Das braucht dich"}
          </h1>
          <p className={styles.muted}>
            {view === "history"
              ? "Entscheidungen und abgeschlossene Einsprüche nachvollziehen."
              : kind === "technical"
                ? "Unvollständige automatische Prüfungen. Ein technischer Prüfstand ist kein belegter Regelverstoß."
                : "Inhalte und Einsprüche, die deine Entscheidung brauchen."}
          </p>
        </div>
        <button
          className={styles.secondary}
          onClick={refresh}
          disabled={loading}
        >
          {loading ? "Wird aktualisiert …" : "Aktualisieren"}
        </button>
      </header>
      <nav className={styles.tabs} aria-label="Moderationsbereich">
        <Link
          className={styles.tab}
          href={href("open", "all", "")}
          aria-current={
            view === "open" && kind !== "technical" ? "page" : undefined
          }
        >
          Offene Aufgaben{" "}
          {data ? (
            <span className={styles.count}>{data.counts.open}</span>
          ) : null}
        </Link>
        <Link
          className={styles.tab}
          href={href("history", "all", "")}
          aria-current={view === "history" ? "page" : undefined}
        >
          Erledigt{" "}
          {data ? (
            <span className={styles.count}>{data.counts.history}</span>
          ) : null}
        </Link>
      </nav>
      <nav className={styles.filters} aria-label="Aufgaben filtern">
        {(["all", "appeal", "content", "report", "integrity"] as const).map(
          (k) => (
            <Link
              key={k}
              className={styles.filter}
              href={href(view, k)}
              aria-current={kind === k ? "page" : undefined}
            >
              {k === "all" ? "Alle Aufgaben" : taskLabels[k]}
              {data && view === "open" ? (
                <span className={styles.count}>
                  {k === "all" ? data.counts.open : data.counts[k]}
                </span>
              ) : null}
            </Link>
          ),
        )}
      </nav>
      <div className={styles.toolbar}>
        <label className={styles.search}>
          Aufgaben durchsuchen
          <input
            type="search"
            placeholder="Name, Spot oder Inhalt"
            maxLength={160}
            value={search}
            onChange={(e) => setDraft({query,text:e.target.value})}
          />
        </label>
        <span className={styles.meta} aria-live="polite">
          {data
            ? `${data.total} ${view === "history" ? "erledigte" : "offene"} ${data.total === 1 ? "Aufgabe" : "Aufgaben"} in dieser Ansicht`
            : loading
              ? "Aufgaben werden geladen …"
              : ""}
        </span>
      </div>
      {error ? (
        <div className={styles.error} role="alert">
          <strong>Die Arbeitsliste konnte nicht geladen werden.</strong>
          <p>
            Ein fehlgeschlagener Abruf bedeutet nicht, dass keine Aufgaben offen
            sind.
          </p>
          <button className={styles.secondary} onClick={refresh}>
            Erneut laden
          </button>
        </div>
      ) : loading ? (
        <div className={styles.empty} role="status">
          Arbeitsliste wird geladen …
        </div>
      ) : data?.rows.length === 0 ? (
        <div className={styles.empty}>
          <h2>
            {query
              ? "Keine passenden Aufgaben"
              : view === "history"
                ? "Noch keine erledigten Aufgaben"
                : "Hier ist nichts offen"}
          </h2>
          <p>
            {query
              ? "Passe deine Suche oder den Filter an."
              : "Neue Einsprüche und Inhalte mit Prüfbedarf erscheinen hier."}
          </p>
        </div>
      ) : (
        <div className={styles.list} aria-label="Moderationsaufgaben">
          {data?.rows.map((t) => (
            <article
              key={`${t.entry_type}:${t.task_id}`}
              className={styles.card}
            >
              <div>
                <span className={styles.badge}>
                  {view === "history"
                    ? t.status === "withdrawn"
                      ? "Zurückgezogen"
                      : (actions[t.action ?? ""] ?? "Erledigt")
                    : t.kind === "appeal"
                      ? "Einspruch offen"
                      : t.reason === "DIRECT_PERSONAL_ABUSE_PREPUBLICATION"
                        ? "Vorläufig zurückgehalten"
                        : taskLabels[t.kind]}
                </span>
                <h2>
                  {view === "history"
                    ? t.kind === "appeal"
                      ? "Einspruch abgeschlossen"
                      : "Moderationsentscheidung"
                    : taskTitle(t)}
                </h2>
                <div className={styles.meta}>
                  {names[t.content_type] ?? "Beitrag"} · {t.actor_name}
                  {t.spot_name ? ` · ${t.spot_name}` : ""}
                  <br />
                  {new Date(
                    view === "history" ? t.updated_at : t.created_at,
                  ).toLocaleString("de-CH", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </div>
                {t.preview ? (
                  <blockquote className={styles.preview}>
                    {t.preview}
                  </blockquote>
                ) : (
                  <p className={styles.meta}>
                    {t.kind === "integrity"
                      ? "Hinweise zur Bewertungsaktivität sind in der Fallakte hinterlegt."
                      : "Bildbelege und Kontext findest du in der Fallakte."}
                  </p>
                )}
                <p className={styles.muted}>{taskNextStep(t)}</p>
              </div>
              {t.case_id ? (
                <Link
                  className={
                    view === "history" ? styles.secondary : styles.primary
                  }
                  href={`/safety-integrity/${t.case_id}`}
                >
                  {view === "history"
                    ? "Entscheidung ansehen"
                    : t.kind === "appeal"
                      ? "Einspruch prüfen"
                      : "Prüfen und entscheiden"}{" "}
                  →
                </Link>
              ) : (
                <p className={styles.meta}>
                  Die Fallzuordnung fehlt. Eine Entscheidung ist erst nach ihrer
                  Klärung möglich.
                </p>
              )}
            </article>
          ))}
        </div>
      )}
      {data && data.total > 0 ? (
        <footer className={styles.footer}>
          <span className={styles.meta}>
            {offset + 1}–{Math.min(offset + 25, data.total)} von {data.total}{" "}
            Aufgaben
          </span>
          <div className={styles.row}>
            {offset > 0 ? (
              <Link
                className={styles.secondary}
                href={href(view, kind, query, page - 1)}
              >
                ← Zurück
              </Link>
            ) : (
              <span />
            )}
            {offset + 25 < data.total ? (
              <Link
                className={styles.secondary}
                href={href(view, kind, query, page + 1)}
              >
                Weitere Aufgaben →
              </Link>
            ) : null}
          </div>
        </footer>
      ) : null}
      <div className={styles.secondaryLinks}>
        <Link href={href("open", "technical", "")}>
          Automatische Prüfprobleme{data ? ` (${data.counts.technical})` : ""}
        </Link>
        <Link href="/safety-integrity/overview">Bearbeitungsqualität</Link>
        <Link href="/safety-integrity/enforcement">Kontomaßnahmen</Link>
      </div>
    </div>
  );
}
export default function Page() {
  return (
    <Suspense
      fallback={<div className={styles.page}>Arbeitsliste wird geladen …</div>}
    >
      <Workspace />
    </Suspense>
  );
}
