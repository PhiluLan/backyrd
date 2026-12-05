"use client";
import { FormEvent, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createReviewWithPhotos } from "@/lib/backyrd-api";
import { supabase } from "@/lib/supabase/client";
import { Button } from "./ui";
import { MoodSelection } from "./mood-selection";
import { parseReviewPublication, reviewPublicationCopy, UNKNOWN_REVIEW_PUBLICATION, type ReviewPublication } from "../../../packages/shared/src/review-publication";

export function ReviewForm() {
  const params = useSearchParams();
  const router = useRouter();
  const spotId = params.get("spotId") ?? "";
  const [text, setText] = useState("");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [busy, setBusy] = useState(false);
  const [publication, setPublication] = useState<ReviewPublication | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!spotId || (!text.trim() && !a && !b)) {
      setError("Teile einen Gedanken oder mindestens einen Eindruck vom Ort.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        router.push(
          `/login?next=${encodeURIComponent(`/reviews/new?spotId=${spotId}`)}`,
        );
        return;
      }
      const result = await createReviewWithPhotos(
        {
          spot_id: spotId,
          text: text.trim() || null,
          mood_a: a || null,
          mood_b: b || null,
          photo_urls: [],
        },
        data.session.access_token,
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      let outcome = UNKNOWN_REVIEW_PUBLICATION;
      try {
        const status = await supabase.rpc("safety_review_publication_status_v1", { p_review_id: result.review_id });
        if (!status.error) outcome = parseReviewPublication(status.data, result.review_id);
      } catch { /* The review is saved; a status-read failure is not a failed submission. */ }
      if (outcome.status !== "PUBLISHED") { setPublication(outcome); return; }
      router.replace(`/spots/${spotId}`);
      router.refresh();
    } catch {
      setError("Deine Review konnte gerade nicht geteilt werden.");
    } finally {
      setBusy(false);
    }
  }
  if (publication) {
    const copy = reviewPublicationCopy(publication);
    return <div className="b-narrow b-main"><section className="b-surface" role="status" style={{ padding: 28 }}>
      <h1 className="b-display b-page-title">{copy.title}</h1><p className="b-muted">{copy.body}</p>
      <Button onClick={() => router.push("/settings/safety")}>{copy.action}</Button>
      <Button variant="secondary" onClick={() => router.push(`/spots/${spotId}`)}>Zum Ort</Button>
    </section></div>;
  }
  return (
    <div className="b-narrow b-main">
      <p className="b-kicker">Review</p>
      <h1 className="b-display b-page-title" style={{ marginTop: 10 }}>
        WIE WAR&apos;S?
      </h1>
      <div className="b-marker" />
      <p className="b-muted">
        Reviews sind rückblickende Erfahrungen. Ein aktueller sozialer Eindruck
        gehört als Moment in den Feed.
      </p>
      <form
        className="b-form b-surface"
        onSubmit={submit}
        style={{ padding: "clamp(22px,4vw,40px)", marginTop: 28 }}
      >
        <div className="b-input-group">
          <label className="b-label" htmlFor="review-text">
            Deine Erfahrung
          </label>
          <textarea
            id="review-text"
            className="b-textarea"
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={2000}
          />
        </div>
        <MoodSelection values={[a, b]} onChange={values => { setA(values[0] ?? ""); setB(values[1] ?? ""); }} />
        {error ? (
          <p className="b-field-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="b-form-actions">
          <Button
            type="button"
            variant="secondary"
            onClick={() => router.back()}
          >
            Abbrechen
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Wird gespeichert …" : "Review teilen"}
          </Button>
        </div>
      </form>
    </div>
  );
}
