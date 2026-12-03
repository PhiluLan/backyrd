"use client";
import Link from "next/link";
import { useState } from "react";
import { OwnerShell } from "@/components/owner/owner-shell";
import { OwnerSpotCard } from "@/components/owner/owner-spot-card";
import { OwnerRequests } from "@/components/owner/owner-requests";
import { useOwnerWorkspace } from "@/lib/use-owner-workspace";
export default function OwnerSpotsPage() {
  const data = useOwnerWorkspace(),
    [query, setQuery] = useState("");
  const spots = data.spots.filter((s) =>
    `${s.name} ${s.city ?? ""}`
      .toLocaleLowerCase("de-CH")
      .includes(query.toLocaleLowerCase("de-CH")),
  );
  return (
    <OwnerShell
      title="Meine Spots"
      subtitle="Wähle deinen Ort, pflege seine Angaben oder sieh nach, wie weit deine Zugangsanfrage ist."
      actions={
        <Link href="/owner/claims" className="owner-primary-button">
          Spot verbinden
        </Link>
      }
    >
      <div className="owner-list-toolbar">
        <label>
          Deinen Spot finden
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Name oder Stadt"
          />
        </label>
        <button className="owner-secondary-button" onClick={data.refresh}>
          Stand aktualisieren
        </button>
      </div>
      {data.state === "loading" ? (
        <p role="status">Deine Spots werden geladen …</p>
      ) : data.state === "error" || data.spotsError ? (
        <p role="alert">
          Deine Spots konnten nicht geladen werden. Versuche es erneut.
        </p>
      ) : !data.spots.length ? (
        <div className="owner-empty-state">
          <h2>Noch kein Spot verbunden.</h2>
          <p>
            Deine Anfragen findest du unten. Nach der Freigabe kannst du hier
            mit der Pflege starten.
          </p>
        </div>
      ) : (
        <>
          <p>
            {spots.length} von {data.spots.length} verbundenen Spots
          </p>
          <div className="owner-spot-grid">
            {spots.map((spot) => (
              <OwnerSpotCard key={spot.spot_id} spot={spot} />
            ))}
          </div>
          {!spots.length && <p>Kein Spot passt zu dieser Suche.</p>}
        </>
      )}
      {data.state === "ready" && (
        <OwnerRequests
          claims={data.claims}
          total={data.claimTotal}
          error={data.claimsError}
        />
      )}
    </OwnerShell>
  );
}
