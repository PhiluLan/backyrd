"use client";
import Link from "next/link";
import { OwnerLanding } from "@/components/owner/owner-landing";
import { OwnerShell } from "@/components/owner/owner-shell";
import { OwnerSpotCard } from "@/components/owner/owner-spot-card";
import { OwnerRequests } from "@/components/owner/owner-requests";
import { useOwnerWorkspace } from "@/lib/use-owner-workspace";
export default function OwnerHomePage() {
  const data = useOwnerWorkspace();
  if (data.state === "loading")
    return (
      <main className="owner-entry-loading">
        <div
          className="owner-loader"
          role="status"
          aria-label="Owner-Bereich lädt"
        />
      </main>
    );
  if (data.state === "guest") return <OwnerLanding />;
  if (data.state === "error")
    return (
      <main className="owner-entry-error">
        <p>Dein Owner-Bereich konnte gerade nicht geladen werden.</p>
        <button onClick={data.refresh}>Erneut versuchen</button>
        <Link href="/">Zur Website</Link>
      </main>
    );
  const pending = data.claims.find((c) => c.status === "pending");
  const editable = data.spots.filter((s) => s.status === "approved"),
    first = editable[0];
  const attentionClaims = data.claims.filter(
    (claim) =>
      claim.status !== "approved" ||
      !editable.some((spot) => spot.spot_id === claim.spotId),
  );
  return (
    <OwnerShell
      title="Dein Überblick"
      subtitle="Dein Spot, deine Angaben, alles an einem Ort."
      actions={
        <button className="owner-secondary-button" onClick={data.refresh}>
          Stand aktualisieren
        </button>
      }
    >
      <section className="owner-welcome" aria-label="Dein nächster Schritt">
        <div>
          <p className="owner-section-kicker">
            {first ? "DEIN NÄCHSTER SCHRITT" : "SCHÖN, DASS DU DA BIST"}
          </p>
          <h2>
            {data.spotsError
              ? "Deine Spots sind gerade nicht erreichbar."
              : data.claimsError && !first
                ? "Deine Anfragen sind gerade nicht erreichbar."
                : first
                  ? `${first.name} wartet auf dich.`
                  : data.spots.length > 0
                    ? "Deine Spots sind gerade nicht zur Pflege freigegeben."
                    : pending
                      ? pending.emailVerifiedAt
                        ? "Deine Anfrage ist bei uns."
                        : "Bestätige noch deine E-Mail."
                      : "Lass uns deinen Spot verbinden."}
          </h2>
          <p>
            {data.spotsError || (data.claimsError && !first)
              ? "Aktualisiere den Stand. Deine gespeicherten Angaben bleiben erhalten."
              : first
                ? "Prüfe Öffnungszeiten, zeig dein Angebot und halte deinen Auftritt aktuell."
                : data.spots.length > 0
                  ? "Unter Meine Spots findest du ihren aktuellen Stand. Bei Fragen hilft dir unser Team."
                  : pending
                    ? pending.emailVerifiedAt
                      ? "Sobald die Zuordnung freigegeben ist, findest du deinen Spot hier."
                      : "Öffne deine Anfrage und bestätige die Unternehmens-Mailadresse. Danach können wir die Zuordnung prüfen."
                    : "Wähle deinen Spot aus und bestätige deine Unternehmens-Mailadresse. Wir prüfen danach deinen Zugang."}
          </p>
          {data.spotsError || (data.claimsError && !first) ? (
            <button className="owner-primary-button" onClick={data.refresh}>
              Erneut versuchen
            </button>
          ) : (
            <Link
              className="owner-primary-button"
              href={
                first
                  ? `/owner/spots/${first.spot_id}`
                  : data.spots.length > 0
                    ? "/owner/spots"
                    : pending
                      ? `/owner/claims/${pending.spotId}`
                      : "/owner/claims"
              }
            >
              {first
                ? "Spot pflegen"
                : data.spots.length > 0
                  ? "Spotstatus ansehen"
                  : pending
                    ? "Anfrage ansehen"
                    : "Spot auswählen"}
            </Link>
          )}
        </div>
        {first ? (
          <aside className="owner-welcome-tip">
            <h3>Damit Gäste gut planen können.</h3>
            <p>
              Aktuelle Zeiten, ein klares Angebot und passende Preise helfen bei
              der Entscheidung.
            </p>
            <Link href={`/spots/${first.spot_id}`}>
              Öffentliche Seite ansehen ↗
            </Link>
            <Link href="/owner/analytics">Einblicke ansehen →</Link>
          </aside>
        ) : (
          <ol className="owner-journey" aria-label="So startest du">
            <li>
              <b>1</b>
              <span>
                Spot auswählen<small>Deinen Ort auf Backyrd finden</small>
              </span>
            </li>
            <li>
              <b>2</b>
              <span>
                Zugang bestätigen
                <small>Sechsstelligen Code eingeben</small>
              </span>
            </li>
            <li>
              <b>3</b>
              <span>
                Prüfung abwarten<small>Wir prüfen deine Zuordnung</small>
              </span>
            </li>
            <li>
              <b>4</b>
              <span>
                Profil pflegen<small>Angaben und Angebote aktuell halten</small>
              </span>
            </li>
          </ol>
        )}
      </section>
      {(data.spots.length > 1 || (data.spots.length > 0 && !first)) && (
        <section className="owner-home-spots">
          <div className="owner-home-section-title">
            <div>
              <p className="owner-section-kicker">DEINE ORTE</p>
              <h2>{data.spots.length === 1 ? "Dein Spot" : "Deine Spots"}</h2>
            </div>
            <Link href="/owner/spots">Alle Spots →</Link>
          </div>
          <div className="owner-spot-grid">
            {data.spots.slice(0, 6).map((spot) => (
              <OwnerSpotCard key={spot.spot_id} spot={spot} />
            ))}
          </div>
          {data.spots.length === 200 && (
            <p>
              Die ersten 200 verbundenen Spots. Für größere Portfolios hilft
              unser Team.
            </p>
          )}
        </section>
      )}
      {(!first || attentionClaims.length > 0 || data.claimsError) && (
        <OwnerRequests
          claims={first ? attentionClaims : data.claims}
          total={first ? attentionClaims.length : data.claimTotal}
          error={data.claimsError}
        />
      )}
    </OwnerShell>
  );
}
