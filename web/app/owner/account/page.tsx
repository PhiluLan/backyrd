"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { OwnerShell } from "@/components/owner/owner-shell";
import { supabase } from "@/lib/supabase/client";
import { OWNER_SUPPORT } from "@/lib/owner-claims";
export default function OwnerAccount() {
  const [email, setEmail] = useState<string | null>(null),
    [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (active) {
          setEmail(data.session?.user.email ?? null);
          setError(Boolean(error));
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <OwnerShell
      title="Dein Konto & Hilfe"
      subtitle="Dein Zugang, deine Abrechnung und eine direkte Verbindung zu unserem Team."
    >
      <div className="owner-account-grid">
        <section className="owner-panel">
          <p className="owner-section-kicker">DEIN BACKYRD-KONTO</p>
          <h2>Ein Konto für alles.</h2>
          <p>
            {error
              ? "Deine Kontodaten konnten gerade nicht geladen werden."
              : (email ?? "Kontodaten werden geladen …")}
          </p>
          <p>
            Du nutzt hier dasselbe Konto wie in der App. Deine Spot-Zugänge
            werden separat geprüft.
          </p>
          <Link className="owner-secondary-button" href="/settings/profile">
            Kontoprofil öffnen
          </Link>
        </section>
        <section className="owner-panel">
          <p className="owner-section-kicker">OWNER PRO</p>
          <h2>Abo & Rechnungen</h2>
          <p>
            Sieh den aktuellen Abo-Stand deiner Spots und verwalte vorhandene
            Rechnungen und Zahlungsmittel.
          </p>
          <Link className="owner-secondary-button" href="/owner/billing">
            Abrechnung öffnen
          </Link>
        </section>
        <section className="owner-panel">
          <p className="owner-section-kicker">WIR SIND FÜR DICH DA</p>
          <h2>Hilfe zu deinem Spot</h2>
          <p>
            Fragen zum Zugang oder zu deinen Angaben? Schreib uns, um eine
            Zuordnung oder Entscheidung persönlich zu klären.
          </p>
          <a className="owner-primary-button" href={OWNER_SUPPORT}>
            Team kontaktieren
          </a>
          <Link href="/owner/claims">Weiteren Spot verbinden →</Link>
        </section>
      </div>
    </OwnerShell>
  );
}
