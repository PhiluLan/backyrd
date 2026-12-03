"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { OwnerShell } from "@/components/owner/owner-shell";
import { findClaimableSpots, OWNER_SUPPORT } from "@/lib/owner-claims";
export default function OwnerClaimSearch() {
  const [query, setQuery] = useState(""),
    [data, setData] = useState<{
      query: string;
      rows: Awaited<ReturnType<typeof findClaimableSpots>>;
      error: boolean;
    } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    if (query.trim().length < 2) return;
    const timer = window.setTimeout(() => {
      void findClaimableSpots(query, controller.signal)
        .then((rows) => {
          if (!controller.signal.aborted)
            setData({ query, rows, error: false });
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setData({ query, rows: [], error: true });
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  const current = data?.query === query ? data : null;
  return (
    <OwnerShell
      title="Welcher Spot gehört zu dir?"
      subtitle="Finde deinen Ort. Danach bestätigst du deine Unternehmens-Mailadresse und wir prüfen die Zuordnung."
    >
      <Link href="/owner/spots" className="owner-back-link">
        ← Meine Spots & Anfragen
      </Link>
      <section className="owner-panel owner-claim-panel">
        <p className="owner-section-kicker">1 / SPOT AUSWÄHLEN</p>
        <h2>Deinen Spot finden</h2>
        <label>
          Wie heißt dein Spot?
          <input
            autoComplete="off"
            maxLength={120}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Zum Beispiel: Volta Bräu"
          />
        </label>
        {query.trim().length < 2 ? (
          <p>Gib mindestens zwei Buchstaben des Spotnamens ein.</p>
        ) : !current ? (
          <p role="status">Wir suchen deinen Spot …</p>
        ) : current.error ? (
          <p role="alert">
            Die Suche ist gerade nicht erreichbar. Ändere die Suche oder
            versuche es später erneut.
          </p>
        ) : !current.rows.length ? (
          <p>
            Kein Spot mit diesem Namen gefunden. Prüfe die Schreibweise oder
            melde dich bei uns.
          </p>
        ) : (
          <ul className="owner-claim-results">
            {current.rows.map((spot) => (
              <li key={spot.id}>
                <Link href={`/owner/claims/${spot.id}`}>
                  <span>
                    <strong>{spot.name}</strong>
                    <small>
                      {[spot.address, spot.city].filter(Boolean).join(" · ")}
                    </small>
                  </span>
                  <span aria-hidden="true">→</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {current?.rows.length === 20 && (
          <p>
            Die ersten 20 Treffer. Verfeinere den Namen, falls dein Spot noch
            fehlt.
          </p>
        )}
      </section>
      <aside className="owner-help-card">
        <h2>Dein Spot fehlt oder du brauchst Hilfe?</h2>
        <p>
          Auch ohne passende Unternehmens-Mailadresse helfen wir dir bei der
          persönlichen Prüfung.
        </p>
        <a href={OWNER_SUPPORT}>Kontakt aufnehmen →</a>
      </aside>
    </OwnerShell>
  );
}
