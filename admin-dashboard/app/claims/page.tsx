"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

type ClaimStatus = "pending" | "approved" | "rejected" | "revoked";
type Claim = {
  claim_id: number;
  claim_status: ClaimStatus;
  spot_id: string;
  spot_name: string;
  spot_city: string | null;
  spot_address: string | null;
  user_id: string;
  claimant_name: string | null;
  claimant_role: string | null;
  business_email: string | null;
  business_domain: string | null;
  email_verified_at: string | null;
  domain_match_score: string | number | null;
  domain_match_reason: string | null;
  note: string | null;
  submitted_at: string | null;
  created_at: string | null;
};
type Decision = {
  mode: "approve" | "reject" | "revoke";
  claim: Claim;
  reason: string;
};
const labels: Record<ClaimStatus, string> = {
  pending: "In Prüfung",
  approved: "Freigegeben",
  rejected: "Nicht freigegeben",
  revoked: "Zugang beendet",
};
const statuses = Object.keys(labels) as ClaimStatus[];
function message(cause: unknown) {
  const row =
    cause && typeof cause === "object"
      ? (cause as Record<string, unknown>)
      : {};
  const raw =
    cause instanceof Error ? cause.message : String(row.message ?? "");
  if (raw.includes("business_email_not_verified"))
    return "Die Unternehmens-Mailadresse ist noch nicht bestätigt. Der Zugang wurde nicht freigegeben.";
  if (raw.includes("claim_not_approved"))
    return "Dieser Zugang ist nicht mehr freigegeben. Aktualisiere die Ansicht.";
  if (raw.includes("admin_required") || raw.includes("not_authenticated"))
    return "Bitte melde dich erneut mit deinem Admin-Konto an.";
  if (raw.includes("claim_not_found"))
    return "Diese Anfrage ist nicht mehr verfügbar. Aktualisiere die Ansicht.";
  return "Das hat gerade nicht geklappt. Prüfe den aktuellen Stand und versuche es erneut.";
}
function date(value: string | null) {
  return value && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat("de-CH", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Europe/Zurich",
      }).format(new Date(value))
    : "Zeitpunkt offen";
}
async function approvalEmail(claimId: number) {
  const { data, error } = await supabase.functions.invoke(
    "send-spot-claim-approved-email",
    { body: { claimId } },
  );
  if (error || !data || data.ok !== true)
    throw Error("approval_email_unconfirmed");
}
export default function ClaimsPage() {
  const params = useSearchParams(),
    router = useRouter(),
    pathname = usePathname();
  const initial = params.get("status");
  const [status, setStatus] = useState<ClaimStatus | "all">(
    initial === "all" || statuses.includes(initial as ClaimStatus)
      ? (initial as ClaimStatus | "all")
      : "pending",
  );
  const [search, setSearch] = useState(params.get("q") ?? ""),
    [claims, setClaims] = useState<Claim[]>([]),
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [decision, setDecision] = useState<Decision | null>(null),
    [busy, setBusy] = useState(false),
    [mailRetry, setMailRetry] = useState<Claim | null>(null);
  const [page, setPage] = useState(0);
  const running = useRef(false),
    dialog = useRef<HTMLDialogElement>(null);
  const refresh = useCallback(() => setRevision((r) => r + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      setLoading(true);
      setError("");
      try {
        const { data, error } = await supabase
          .rpc("get_spot_claim_queue_v2", {
            p_status: status === "all" ? null : status,
            p_limit: 100,
          })
          .abortSignal(controller.signal);
        if (error) throw error;
        if (
          !Array.isArray(data) ||
          data.some((v: unknown) => {
            if (!v || typeof v !== "object") return true;
            const row = v as Record<string, unknown>;
            return (
              !Number.isSafeInteger(row.claim_id) ||
              typeof row.spot_name !== "string" ||
              typeof row.spot_id !== "string" ||
              !statuses.includes(row.claim_status as ClaimStatus)
            );
          })
        ) {
          throw Error("invalid_claim_response");
        }
        if (!controller.signal.aborted) setClaims(data as Claim[]);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setClaims([]);
          setError(message(cause));
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [status, revision]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams();
      if (status !== "pending") next.set("status", status);
      if (search.trim()) next.set("q", search.trim());
      router.replace(`${pathname}${next.size ? "?" + next.toString() : ""}`, {
        scroll: false,
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [status, search, pathname, router]);
  useEffect(() => {
    if (decision && !dialog.current?.open) dialog.current?.showModal();
  }, [decision]);
  async function save() {
    if (!decision || running.current) return;
    if (decision.mode !== "approve" && decision.reason.trim().length < 10) {
      setError("Bitte begründe die Entscheidung mit mindestens zehn Zeichen.");
      return;
    }
    if (decision.mode !== "revoke" && !decision.claim.email_verified_at) {
      setError(
        "Diese Anfrage kann erst nach der E-Mail-Bestätigung entschieden werden.",
      );
      return;
    }
    running.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const current = decision;
    try {
      const { data, error } =
        current.mode === "revoke"
          ? await supabase.rpc("revoke_spot_operator_access_v1", {
              p_claim_id: current.claim.claim_id,
              p_reason: current.reason.trim(),
            })
          : await supabase.rpc("decide_spot_claim_v2", {
              p_claim_id: current.claim.claim_id,
              p_decision: current.mode === "approve" ? "approved" : "rejected",
              p_rejection_reason:
                current.mode === "reject" ? current.reason.trim() : null,
            });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (
        row?.ok !== true ||
        row.claim_id !== current.claim.claim_id ||
        row.spot_id !== current.claim.spot_id ||
        row.user_id !== current.claim.user_id ||
        row.status !==
          (current.mode === "approve"
            ? "approved"
            : current.mode === "reject"
              ? "rejected"
              : "revoked")
      )
        throw Error("decision_unconfirmed");
      setDecision(null);
      if (current.mode === "approve") {
        setNotice(
          "Zugang freigegeben. Die Person kann ihren Spot im Owner-Bereich öffnen.",
        );
        try {
          await approvalEmail(current.claim.claim_id);
          setMailRetry(null);
          setNotice(
            "Zugang freigegeben. Die Benachrichtigungs-Mail wurde angefordert.",
          );
        } catch {
          setMailRetry(current.claim);
          setNotice(
            "Zugang freigegeben. Die Benachrichtigungs-Mail wurde noch nicht bestätigt. Der Zugang bleibt gültig.",
          );
        }
      } else
        setNotice(
          current.mode === "reject"
            ? "Anfrage mit Begründung abgelehnt."
            : "Betreiberzugang beendet.",
        );
      refresh();
    } catch (cause) {
      setError(message(cause));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function resend() {
    if (!mailRetry || running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await approvalEmail(mailRetry.claim_id);
      setNotice("Die Benachrichtigungs-Mail wurde erneut angefordert.");
      setMailRetry(null);
    } catch {
      setError(
        "Die Mail konnte noch nicht bestätigt werden. Die Zugangsfreigabe bleibt gespeichert.",
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const q = search.trim().toLocaleLowerCase("de-CH");
  const filtered = claims.filter(
    (c) =>
      !q ||
      [
        c.spot_name,
        c.spot_city,
        c.claimant_name,
        c.claimant_role,
        c.business_email,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase("de-CH")
        .includes(q),
  );
  const activePage = Math.min(
    page,
    Math.max(0, Math.ceil(filtered.length / 10) - 1),
  );
  const visibleClaims = filtered.slice(activePage * 10, activePage * 10 + 10);
  return (
    <div className="bi-page admin-owner-requests">
      <header className="bi-header">
        <div>
          <span className="bi-eyebrow">Menschen & Owner</span>
          <h1>Owner-Anfragen</h1>
          <p>
            Prüfe die Zuordnung. Danach findet die Person ihren Spot direkt im
            Owner-Bereich.
          </p>
        </div>
        <button
          className="bi-actionButton"
          disabled={busy || loading}
          onClick={refresh}
        >
          Stand aktualisieren
        </button>
      </header>
      <section
        className="admin-owner-guide"
        aria-label="So funktioniert die Freigabe"
      >
        <article>
          <b>1</b>
          <div>
            <strong>E-Mail bestätigt</strong>
            <p>
              Der Code bestätigt den Zugriff auf die Unternehmens-Mailadresse.
            </p>
          </div>
        </article>
        <article>
          <b>2</b>
          <div>
            <strong>Zuordnung prüfen</strong>
            <p>
              Name, Rolle und Betrieb vergleichen. Der Domain-Hinweis ersetzt
              deine Prüfung nicht.
            </p>
          </div>
        </article>
        <article>
          <b>3</b>
          <div>
            <strong>Zugang freigeben</strong>
            <p>
              Die Person kann danach ihr Profil und ihre erlaubten Angaben
              pflegen.
            </p>
          </div>
        </article>
      </section>
      <div className="admin-owner-toolbar">
        <label>
          Anfragen durchsuchen
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Spot, Name oder E-Mail"
          />
        </label>
        <label>
          Bearbeitungsstand
          <select
            disabled={busy}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as ClaimStatus | "all");
              setPage(0);
              setDecision(null);
            }}
          >
            <option value="all">Alle Anfragen</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {labels[s]}
              </option>
            ))}
          </select>
        </label>
        <span>
          {filtered.length} von {claims.length} geladenen Anfragen
        </span>
      </div>
      {claims.length === 100 && (
        <p>
          Die neuesten 100 Anfragen dieser Ansicht. Nutze den Bearbeitungsstand
          zur Eingrenzung.
        </p>
      )}
      {notice && (
        <div
          className="admin-owner-notice"
          role="status"
          aria-label="Ergebnis der Bearbeitung"
        >
          {notice}
          {mailRetry && (
            <button
              className="bi-actionButton"
              disabled={busy}
              onClick={() => void resend()}
            >
              Benachrichtigung für {mailRetry.spot_name} erneut anfordern
            </button>
          )}
        </div>
      )}
      {error && !decision && (
        <div className="bi-error" role="alert">
          {error}
        </div>
      )}
      {loading ? (
        <p role="status">Anfragen werden geladen …</p>
      ) : !filtered.length ? (
        <div className="bi-empty">
          {error
            ? "Der aktuelle Stand konnte nicht geladen werden."
            : "Keine Anfragen in dieser Ansicht."}
        </div>
      ) : (
        <div className="admin-owner-request-list">
          {visibleClaims.map((claim) => (
            <article key={claim.claim_id}>
              <header>
                <div>
                  <h2>{claim.spot_name}</h2>
                  <p>
                    {[claim.spot_address, claim.spot_city]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <span className="bi-badge">{labels[claim.claim_status]}</span>
              </header>
              <div className="admin-owner-request-detail">
                <div>
                  <span>Angefragt von</span>
                  <strong>{claim.claimant_name || "Name fehlt"}</strong>
                  <p>{claim.claimant_role || "Rolle nicht angegeben"}</p>
                  <Link href={`/users/${claim.user_id}`}>Konto ansehen →</Link>
                </div>
                <div>
                  <span>Unternehmens-Mailadresse</span>
                  <strong>{claim.business_email || "Nicht angegeben"}</strong>
                  <p>
                    {claim.email_verified_at
                      ? "Code bestätigt · " + date(claim.email_verified_at)
                      : "Code noch nicht bestätigt"}
                  </p>
                </div>
                <div>
                  <span>Eingereicht</span>
                  <strong>
                    {date(claim.submitted_at ?? claim.created_at)}
                  </strong>
                  <Link href={`/spots/${claim.spot_id}/edit`}>
                    Spotprofil prüfen →
                  </Link>
                </div>
              </div>
              {claim.note && <blockquote>{claim.note}</blockquote>}
              <details className="admin-owner-evidence">
                <summary>Hinweise zum Unternehmens-Abgleich</summary>
                <p>Domain: {claim.business_domain || "Keine Angabe"}</p>
                <p>
                  {claim.domain_match_reason ||
                    "Kein weiterer Abgleichshinweis gespeichert."}
                </p>
                <p>
                  Automatische Hinweise belegen keine Betreiberberechtigung. Die
                  Entscheidung triffst du nach eigener Prüfung.
                </p>
              </details>
              <footer>
                {claim.claim_status === "pending" ? (
                  <>
                    <button
                      className="bi-primaryButton"
                      disabled={busy || !claim.email_verified_at}
                      onClick={() => {
                        setError("");
                        setDecision({ mode: "approve", claim, reason: "" });
                      }}
                    >
                      Zugang freigeben
                    </button>
                    <button
                      className="bi-actionButton"
                      disabled={busy || !claim.email_verified_at}
                      onClick={() => {
                        setError("");
                        setDecision({ mode: "reject", claim, reason: "" });
                      }}
                    >
                      Anfrage ablehnen
                    </button>
                    {!claim.email_verified_at && (
                      <p>
                        Eine Entscheidung ist erst nach der E-Mail-Bestätigung
                        möglich.
                      </p>
                    )}
                  </>
                ) : claim.claim_status === "approved" ? (
                  <>
                    <button
                      className="bi-actionButton"
                      disabled={busy}
                      onClick={() => {
                        setError("");
                        setDecision({ mode: "revoke", claim, reason: "" });
                      }}
                    >
                      Zugang beenden
                    </button>
                    <Link href={`/spots/${claim.spot_id}/owner`}>
                      Zuordnung ansehen →
                    </Link>
                  </>
                ) : (
                  <p>Die Entscheidung ist gespeichert.</p>
                )}
              </footer>
            </article>
          ))}
        </div>
      )}
      {filtered.length > 10 && (
        <nav className="admin-owner-pagination" aria-label="Anfrageseiten">
          <button
            className="bi-actionButton"
            disabled={busy || activePage === 0}
            onClick={() => setPage(activePage - 1)}
          >
            Zurück
          </button>
          <span>
            Seite {activePage + 1} von {Math.ceil(filtered.length / 10)} · 10
            pro Seite
          </span>
          <button
            className="bi-actionButton"
            disabled={busy || (activePage + 1) * 10 >= filtered.length}
            onClick={() => setPage(activePage + 1)}
          >
            Weiter
          </button>
        </nav>
      )}
      {decision && (
        <dialog
          ref={dialog}
          className="admin-owner-dialog"
          aria-labelledby="claim-decision-title"
          onCancel={(e) => {
            if (busy) e.preventDefault();
            else setDecision(null);
          }}
        >
          <h2 id="claim-decision-title">
            {decision.mode === "approve"
              ? "Betreiberzugang freigeben?"
              : decision.mode === "reject"
                ? "Anfrage ablehnen?"
                : "Betreiberzugang beenden?"}
          </h2>
          <p>
            <strong>{decision.claim.spot_name}</strong> ·{" "}
            {decision.claim.claimant_name || "Antragstellende Person"}
          </p>
          <p>
            {decision.mode === "approve"
              ? "Die Person erhält Zugriff auf die erlaubte Pflege dieses Spots. Die Bestätigungs-Mail wird anschließend separat angefordert."
              : "Die Entscheidung wird mit deiner Begründung gespeichert. Prüfe bitte die Auswirkungen auf den Betreiberzugang."}
          </p>
          {decision.mode !== "approve" && (
            <label>
              Begründung
              <textarea
                autoFocus
                value={decision.reason}
                maxLength={2000}
                rows={4}
                onChange={(e) =>
                  setDecision({ ...decision, reason: e.target.value })
                }
              />
              <small>
                Mindestens zehn Zeichen. Beschreibe den tatsächlichen Grund.
              </small>
            </label>
          )}
          {error && (
            <p className="bi-error" role="alert">
              {error}
            </p>
          )}
          <div>
            <button
              className="bi-actionButton"
              disabled={busy}
              onClick={() => setDecision(null)}
            >
              Abbrechen
            </button>
            <button
              className="bi-primaryButton"
              disabled={
                busy ||
                (decision.mode !== "approve" &&
                  decision.reason.trim().length < 10)
              }
              onClick={() => void save()}
            >
              {busy
                ? "Wird gespeichert …"
                : decision.mode === "approve"
                  ? "Zugang jetzt freigeben"
                  : decision.mode === "reject"
                    ? "Anfrage jetzt ablehnen"
                    : "Zugang jetzt beenden"}
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
