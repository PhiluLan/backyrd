"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useModerationTasks } from "./ModerationTasksProvider";
import { taskLabels, type TaskKind } from "@/lib/moderationInbox";
import styles from "./moderation.module.css";
export function ModerationBell() {
  const pathname=usePathname();
  return <BellContents key={pathname}/>;
}
function BellContents() {
  const { counts, error, loading, refresh } = useModerationTasks(),
    [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open]);
  const total = counts?.open;
  return (
    <div className={styles.bellRoot} ref={root}>
      <button
        type="button"
        className={styles.bell}
        aria-label={
          error
            ? "Moderationsaufgaben: Stand nicht aktuell"
            : loading
              ? "Moderationsaufgaben werden geladen"
              : `${total ?? 0} offene Moderationsaufgaben`
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <svg
          width="23"
          height="23"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" />
          <path d="M10 21h4" />
        </svg>
        {error ? (
          <span className={styles.bellCount}>!</span>
        ) : total !== undefined && total > 0 ? (
          <span className={styles.bellCount}>{total > 99 ? "99+" : total}</span>
        ) : null}
      </button>
      {open ? (
        <section
          className={styles.bellPanel}
          role="dialog"
          aria-label="Offene Moderationsaufgaben"
        >
          <div className={styles.row}>
            <strong>Das braucht dich</strong>
            <button
              className={styles.close}
              onClick={() => setOpen(false)}
              aria-label="Aufgaben schließen"
            >
              ×
            </button>
          </div>
          {error ? (
            <p role="status">
              Die Aufgaben konnten nicht aktualisiert werden. Der letzte Stand
              ist nicht zuverlässig.
            </p>
          ) : loading ? (
            <p>Aufgaben werden geladen …</p>
          ) : total === 0 ? (
            <p>Keine offenen Moderationsaufgaben.</p>
          ) : (
            <p>
              {total} {total === 1 ? "Aufgabe wartet" : "Aufgaben warten"} auf
              eine menschliche Entscheidung.
            </p>
          )}
          {(["appeal", "content", "report", "integrity"] as TaskKind[])
            .filter((k) => (counts?.[k] ?? 0) > 0)
            .map((k) => (
              <Link
                className={styles.bellLink}
                key={k}
                href={`/safety-integrity?kind=${k}`}
                onClick={() => setOpen(false)}
              >
                <span>{taskLabels[k]}</span>
                <strong>{counts?.[k]}</strong>
              </Link>
            ))}
          {(counts?.technical ?? 0) > 0 ? (
            <Link
              className={styles.bellLink}
              href="/safety-integrity?kind=technical"
              onClick={() => setOpen(false)}
            >
              <span>Automatische Prüfprobleme</span>
              <strong>{counts?.technical}</strong>
            </Link>
          ) : null}
          <Link
            className={styles.primary}
            href="/safety-integrity"
            onClick={() => setOpen(false)}
          >
            Arbeitsliste öffnen →
          </Link>
          <button className={styles.textButton} onClick={refresh}>
            Stand aktualisieren
          </button>
        </section>
      ) : null}
    </div>
  );
}
