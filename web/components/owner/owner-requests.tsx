import Link from "next/link";
import {
  claimLabels,
  OWNER_SUPPORT,
  type OwnerClaim,
} from "@/lib/owner-claims";
export function OwnerRequests({
  claims,
  total,
  error,
}: {
  claims: OwnerClaim[];
  total: number;
  error: boolean;
}) {
  return (
    <section
      className="owner-panel owner-requests"
      aria-label="Deine Zugangsanfragen"
    >
      <div className="owner-section-heading">
        <div>
          <p className="owner-section-kicker">ZUGANG ZU DEINEM SPOT</p>
          <h2>Deine Anfragen</h2>
        </div>
        <Link href="/owner/claims" className="owner-secondary-button">
          Weiteren Spot verbinden
        </Link>
      </div>
      {error ? (
        <p role="alert">
          Deine Anfragen konnten nicht geladen werden. Aktualisiere den Stand,
          bevor du eine neue einreichst.
        </p>
      ) : !claims.length ? (
        <p>
          Noch keine Anfrage eingereicht. Wähle deinen Spot und bestätige deine
          Unternehmens-Mailadresse. Wir prüfen danach die Zuordnung.
        </p>
      ) : (
        <>
          <div className="owner-request-list">
            {claims.map((claim) => (
              <article key={claim.spotId}>
                <div>
                  <strong>{claim.name}</strong>
                  <p>{claim.city ?? "Ort nicht angegeben"}</p>
                  <span className="owner-status">
                    {claimLabels[claim.status]}
                  </span>
                </div>
                <div>
                  <p>
                    {claim.status === "pending"
                      ? claim.emailVerifiedAt
                        ? "Deine Anfrage ist angekommen. Wir prüfen die Zuordnung und melden uns per E-Mail."
                        : "Bestätige noch deine Unternehmens-Mailadresse, damit wir die Anfrage prüfen können."
                      : claim.status === "approved"
                        ? "Deine Anfrage wurde freigegeben. Den aktuellen Zugriff prüfst du im nächsten Schritt."
                        : claim.reason ||
                          "Für diesen Spot besteht aktuell kein freigegebener Zugang."}
                  </p>
                  <Link href={`/owner/claims/${claim.spotId}`}>
                    Anfrage ansehen →
                  </Link>
                </div>
              </article>
            ))}
          </div>
          {total > claims.length && (
            <p>
              Die neuesten {claims.length} von {total} Anfragen. Für ältere
              Anfragen hilft dir unser Team.
            </p>
          )}
        </>
      )}
      <p className="owner-help-line">
        Fragen oder keine Unternehmens-Mailadresse?{" "}
        <a href={OWNER_SUPPORT}>Wir helfen dir.</a>
      </p>
    </section>
  );
}
