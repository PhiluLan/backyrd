"use client";

import Link from "next/link";
import { SpotForm } from "../SpotForm";

export default function NewSpotPage() {
  return (
    <div className="spot-editor-page">
      <header className="spot-editor-hero">
        <div>
          <div className="spot-editor-eyebrow">Spot Management</div>
          <h1>Neuen Spot anlegen</h1>
          <p>
            Lege zuerst den Ort an. Angebote und Besuchsangaben pflegst du
            anschliessend im Spotprofil.
          </p>
        </div>

        <Link href="/spots" className="spot-editor-back">
          <span>←</span>
          Zur Spot-Übersicht
        </Link>
      </header>

      <div className="spot-editor-hint">
        <div className="spot-editor-hintIcon">✦</div>
        <div>
          <strong>Ein Ort. Ein Profil.</strong>
          <span>
            Für Empfehlungen zählen bestätigte Angaben und konkrete Angebote.
            Eine Beschreibung allein ersetzt diese Angaben nicht.
          </span>
        </div>
      </div>

      <SpotForm mode="create" />
    </div>
  );
}
