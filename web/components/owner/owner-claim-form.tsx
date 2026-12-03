"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { OwnerShell } from "./owner-shell";
import { supabase } from "@/lib/supabase/client";
import { requireOwnerSession } from "@/lib/owner-api";
import {
  OWNER_SUPPORT,
  claimLabels,
  ownerClaimError,
  record,
  text,
  uuid,
  type OwnerClaimStatus,
} from "@/lib/owner-claims";

type Context = {
  name: string;
  city: string | null;
  verified: boolean;
  emailVerified: boolean;
  status: OwnerClaimStatus | null;
  email: string;
  reason: string | null;
};
export function OwnerClaimForm({ spotId }: { spotId: string }) {
  const [context, setContext] = useState<Context | null>(null),
    [loadError, setLoadError] = useState(false),
    [revision, setRevision] = useState(0);
  const [step, setStep] = useState<"email" | "code" | "submitted">("email"),
    [email, setEmail] = useState(""),
    [name, setName] = useState(""),
    [role, setRole] = useState(""),
    [note, setNote] = useState(""),
    [code, setCode] = useState(""),
    [expires, setExpires] = useState<string | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const running = useRef(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!uuid.test(spotId)) throw Error("invalid_spot_id");
        const session = await requireOwnerSession();
        if (!session || !active) return;
        const [result, claim] = await Promise.all([
          supabase.rpc("get_spot_owner_context_v1", { p_spot_id: spotId }),
          supabase
            .from("spot_claims")
            .select("status,business_email,email_verified_at,rejection_reason")
            .eq("user_id", session.user.id)
            .eq("spot_id", spotId)
            .maybeSingle(),
        ]);
        if (result.error || claim.error) throw Error("claim_unavailable");
        const row = record(
            Array.isArray(result.data) ? result.data[0] : result.data,
          ),
          own = record(claim.data);
        if (
          row.spot_id !== spotId ||
          typeof row.spot_name !== "string" ||
          typeof row.is_verified_owner !== "boolean"
        )
          throw Error("invalid_context");
        const status =
          typeof own.status === "string" &&
          Object.hasOwn(claimLabels, own.status)
            ? (own.status as OwnerClaimStatus)
            : null;
        if (own.status && !status) throw Error("invalid_claim_status");
        if (active) {
          setContext({
            name: row.spot_name,
            city: text(row.city),
            verified: row.is_verified_owner,
            status,
            emailVerified: typeof own.email_verified_at === "string",
            email: text(own.business_email) ?? "",
            reason: text(own.rejection_reason),
          });
          setLoadError(false);
        }
      } catch {
        if (active) setLoadError(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [spotId, revision]);
  async function send() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      const session = await requireOwnerSession();
      if (!session) throw Error("authentication_required");
      const { data, error: failure } = await supabase.functions.invoke(
        "send-spot-claim-code",
        {
          body: {
            spotId,
            businessEmail: email.trim().toLowerCase(),
            claimantName: name.trim(),
            claimantRole: role.trim(),
            note: note.trim() || null,
          },
          headers: { Authorization: `Bearer ${session.access_token}` },
        },
      );
      if (failure) {
        const details = record(failure);
        if (details.context instanceof Response) {
          const payload = record(
            await details.context.json().catch(() => null),
          );
          throw Error(
            String(payload.message ?? payload.error ?? "claim_unavailable"),
          );
        }
        throw failure;
      }
      const payload = record(data);
      if (
        payload.ok !== true ||
        payload.spotId !== spotId ||
        payload.businessEmail !== email.trim().toLowerCase()
      )
        throw Error(
          String(payload.message ?? payload.error ?? "claim_unavailable"),
        );
      setEmail(email.trim().toLowerCase());
      setExpires(text(payload.expiresAt));
      setCode("");
      setStep("code");
    } catch (cause) {
      setError(ownerClaimError(cause));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function verify() {
    if (running.current) return;
    if (!/^\d{6}$/.test(code)) {
      setError("Gib bitte die sechs Ziffern aus deiner E-Mail ein.");
      return;
    }
    running.current = true;
    setBusy(true);
    setError("");
    try {
      const { data, error: failure } = await supabase.rpc(
        "verify_spot_claim_email_code_v1",
        {
          p_spot_id: spotId,
          p_business_email: email.trim().toLowerCase(),
          p_code: code,
        },
      );
      if (failure) throw failure;
      const row = record(Array.isArray(data) ? data[0] : data);
      if (row.ok !== true || row.status !== "pending" || row.spot_id !== spotId)
        throw Error(String(row.message ?? "claim_unavailable"));
      setStep("submitted");
      setCode("");
      setContext((current) =>
        current
          ? { ...current, status: "pending", emailVerified: true }
          : current,
      );
    } catch (cause) {
      setError(ownerClaimError(cause));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const submitted =
    step === "submitted" ||
    (context?.status === "pending" && context.emailVerified);
  const denied =
    context?.status === "rejected" || context?.status === "revoked";
  return (
    <OwnerShell
      title={context?.name ?? "Zugang zu deinem Spot"}
      subtitle={
        context?.city ??
        "Spot auswählen, E-Mail bestätigen und Prüfung abwarten."
      }
    >
      <Link href="/owner/spots" className="owner-back-link">
        ← Meine Spots & Anfragen
      </Link>
      {loadError ? (
        <section className="owner-panel">
          <h2>Die Anfrage ist gerade nicht erreichbar.</h2>
          <p role="alert">
            Dein Zugang konnte nicht geprüft werden. Versuche es erneut.
          </p>
          <button
            className="owner-primary-button"
            onClick={() => {
              setLoadError(false);
              setRevision((r) => r + 1);
            }}
          >
            Erneut versuchen
          </button>
        </section>
      ) : !context ? (
        <p role="status">Wir prüfen deinen aktuellen Zugang …</p>
      ) : context.verified ? (
        <section
          className="owner-panel owner-claim-panel"
          aria-label="Deine Zugangsanfrage"
        >
          <span className="owner-status owner-status-approved">
            Zugang freigegeben
          </span>
          <h2>Du kannst loslegen.</h2>
          <p>
            Dein Spot ist mit deinem Konto verbunden. Prüfe jetzt seine Angaben
            und Angebote.
          </p>
          <Link
            className="owner-primary-button"
            href={`/owner/spots/${spotId}`}
          >
            Spot pflegen
          </Link>
        </section>
      ) : submitted ? (
        <section
          className="owner-panel owner-claim-panel"
          aria-label="Deine Zugangsanfrage"
        >
          <span className="owner-status">In Prüfung</span>
          <h2>Danke, deine Anfrage ist angekommen.</h2>
          <p>
            Deine E-Mail ist bestätigt. Wir prüfen jetzt, ob wir dir den Spot
            zuordnen können. Du erhältst eine E-Mail, sobald die Prüfung
            abgeschlossen ist.
          </p>
          <p>Du musst nichts erneut einreichen.</p>
          <button
            className="owner-secondary-button"
            onClick={() => {
              setStep("email");
              setContext(null);
              setRevision((r) => r + 1);
            }}
          >
            Stand aktualisieren
          </button>
          <Link href="/owner">Zur Übersicht →</Link>
        </section>
      ) : context.status === "approved" ? (
        <section
          className="owner-panel owner-claim-panel"
          aria-label="Deine Zugangsanfrage"
        >
          <h2>Dein aktueller Zugriff muss geprüft werden.</h2>
          <p>
            Die Anfrage wurde freigegeben, ein aktiver Betreiberzugang wird aber
            noch nicht bestätigt. Bitte kontaktiere uns, bevor du eine weitere
            Anfrage stellst.
          </p>
          <a className="owner-primary-button" href={OWNER_SUPPORT}>
            Zugang prüfen lassen
          </a>
        </section>
      ) : (
        <section
          className="owner-panel owner-claim-panel"
          aria-label="Deine Zugangsanfrage"
        >
          {denied && (
            <div className="owner-notice">
              <strong>{claimLabels[context.status!]}</strong>
              <p>
                {context.reason ??
                  "Für diesen Spot besteht aktuell kein freigegebener Zugang."}
              </p>
              <p>
                Kontaktiere uns, wenn du die Entscheidung klären möchtest. Mit
                aktualisierten Angaben kannst du erneut eine Prüfung anfragen.
              </p>
            </div>
          )}
          <p className="owner-section-kicker">
            {step === "code"
              ? "2 / E-MAIL BESTÄTIGEN"
              : "2 / DEINEN ZUGANG ANFRAGEN"}
          </p>
          <h2>
            {step === "code"
              ? "Ein kurzer Blick in dein Postfach."
              : "Wer betreibt diesen Spot?"}
          </h2>
          {error && (
            <p className="owner-error-state" role="alert">
              {error}
            </p>
          )}
          {step === "code" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              <p>
                Wir haben einen sechsstelligen Code an <strong>{email}</strong>{" "}
                gesendet.
              </p>
              <label>
                Bestätigungscode
                <input
                  value={code}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                />
              </label>
              {expires && Number.isFinite(Date.parse(expires)) && (
                <p>
                  Gültig bis{" "}
                  {new Intl.DateTimeFormat("de-CH", {
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "Europe/Zurich",
                  }).format(new Date(expires))}{" "}
                  Uhr.
                </p>
              )}
              <button
                disabled={busy || code.length !== 6}
                className="owner-primary-button"
              >
                {busy
                  ? "Wird bestätigt …"
                  : "Code bestätigen & Anfrage einreichen"}
              </button>
              <button
                type="button"
                className="owner-secondary-button"
                disabled={busy}
                onClick={() => {
                  setStep("email");
                  setCode("");
                  setError("");
                }}
              >
                E-Mail ändern oder neuen Code anfordern
              </button>
            </form>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <label>
                Dein Name
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  maxLength={120}
                  required
                />
              </label>
              <label>
                Deine Rolle im Betrieb
                <input
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="Zum Beispiel: Inhaberin oder Geschäftsführer"
                  maxLength={120}
                  required
                />
              </label>
              <label>
                Unternehmens-Mailadresse
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="du@dein-betrieb.ch"
                  maxLength={254}
                  required
                />
              </label>
              <p>
                Nutze eine offizielle E-Mail-Adresse deines Betriebs. Die
                Bestätigung allein gibt noch keinen Zugriff auf den Spot.
              </p>
              <label>
                Was sollten wir noch wissen? <span>(optional)</span>
                <textarea
                  rows={3}
                  value={note}
                  maxLength={1500}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
              <button
                disabled={busy || !name.trim() || !role.trim()}
                className="owner-primary-button"
              >
                {busy ? "Code wird gesendet …" : "Bestätigungscode anfordern"}
              </button>
            </form>
          )}
        </section>
      )}
      <p className="owner-help-line">
        Brauchst du Hilfe? <a href={OWNER_SUPPORT}>Schreib uns.</a>
      </p>
    </OwnerShell>
  );
}
