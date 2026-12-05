import { getReviewPublication } from "../../lib/review-publication";
import type { ReviewPublication } from "../../../packages/shared/src/review-publication";
import { useUnsavedMoment } from "../../hooks/useUnsavedMoment";
import { MomentShared } from "../../components/reviews/MomentShared";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, Pressable, StyleSheet, ActivityIndicator, Alert, AccessibilityInfo, ScrollView, KeyboardAvoidingView, Platform, Linking } from "react-native";
import { AppText, ProductText as Text, ProductTextInput as TextInput } from "../../components/foundation/AppText";
import * as Crypto from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../../lib/supabase";
import {
  getPrivacySafeLocation,
  type PrivacyLocationFailureReason,
} from "../../lib/locationPrivacy";
import { safeDevelopmentWarning } from "../../lib/privacySanitize";
import { reverseGeocode } from "../../lib/geocode";
import { awardAchievementsForUser } from "../../lib/achievementEngine";
import { AchievementUnlockModal } from "../../components/AchievementUnlockModal";
import { trackAnalyticsEvent, reportAnalyticsError } from "../../lib/analytics";
import { registerSafetySnapshot } from "../../lib/safety-content";
import { getSafetyRestrictionMessage } from "../../lib/safety-enforcement";
import { userFacingError } from "../../lib/userFacingError";
import { MoodSelection } from "../../components/MoodSelection";
import { Button } from "../../components/foundation/Button";
import { backyrdTheme as foundationTheme } from "../../theme/backyrd";
import { suggestMomentPlaces } from "../../lib/moment-place-match";
import { withRequestDeadline } from "../../lib/requestDeadline";
import { filterDistributedSpots } from "../../lib/distributionTrust";
import { useAuth } from "../../hooks/useAuth";
import {
  ReviewMediaField,
  ReviewSubmissionStatus,
} from "../../components/reviews/ReviewMediaField";
import {
  discardReviewMediaAttempt,
  finalizeReviewWithMedia,
  finalizeReviewWithoutMedia,
  reviewMediaErrorContext,
  reviewMediaUserMessage,
  ReviewMediaError,
  type ReviewMediaAsset,
  type ReviewMediaProgress,
  uploadReservedReviewMedia,
} from "../../lib/review-media-upload";

const theme = {
  colors: {
    background: foundationTheme.color.background,
    surface: foundationTheme.color.surface,
    card: foundationTheme.color.surfaceElevated,
    border: foundationTheme.color.border,
    text: foundationTheme.color.textPrimary,
    textMuted: foundationTheme.color.textMuted,
    textSoft: foundationTheme.color.textSecondary,
    primary: foundationTheme.color.pink,
    pinkSoft: "#FFC5DA",
    ink: foundationTheme.color.onAccent,
  },
  radius: { lg: 16, pill: 999 },
  spacing: (n: number) => n * 8,
};

type SpotRow = {
  id: string;
  name: string;
  address?: string | null;
  lat: number;
  lng: number;
  status: "approved" | "pending";
};

type SmartReviewGateFailure = {
  reason:
    | PrivacyLocationFailureReason
    | "login_required";
  title: string;
  body: string;
};

function smartReviewGateCopy(
  reason: SmartReviewGateFailure["reason"],
): SmartReviewGateFailure {
  switch (reason) {
    case "login_required":
      return {
        reason,
        title: "Login erforderlich",
        body:
          "Momente sind mit deinem Backyrd-Konto verbunden. Melde dich an, bevor du deine Erfahrung festhältst.",
      };

    case "consent_not_granted":
      return {
        reason,
        title: "Standort für Moment vor Ort aktivieren",
        body:
          "Moment vor Ort erkennt den Ort über deinen aktuellen Standort. Aktiviere dafür den präzisen Standort unter Datenschutz & Einwilligungen. Backyrd speichert keinen Standortverlauf.",
      };

    case "services_disabled":
      return {
        reason,
        title: "Ortungsdienste sind ausgeschaltet",
        body:
          "Aktiviere die Ortungsdienste auf deinem Gerät. Ohne aktuelle Position kann Backyrd keinen Moment vor Ort erstellen.",
      };

    case "permission_denied":
      return {
        reason,
        title: "Standortzugriff nicht erlaubt",
        body:
          "Erlaube Backyrd den Standortzugriff in den Geräteeinstellungen. Die Berechtigung wird nur für aktive standortbezogene Funktionen verwendet.",
      };

    case "position_unavailable":
      return {
        reason,
        title: "Standort gerade nicht verfügbar",
        body:
          "Deine aktuelle Position konnte nicht zuverlässig bestimmt werden. Prüfe Empfang und Ortungsdienste und versuche es nochmals.",
      };

    case "web_unsupported":
      return {
        reason,
        title: "Moment vor Ort nur in der App",
        body:
          "Die Standort- und Kamerafunktion für Moment vor Ort ist in dieser Webansicht nicht verfügbar.",
      };

    default:
      return {
        reason,
        title: "Moment vor Ort konnte nicht starten",
        body:
          "Der Standortcheck ist fehlgeschlagen. Bitte versuche es nochmals.",
      };
  }
}

function isSpotRow(value: unknown): value is SpotRow {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && Boolean(row.id) && typeof row.name === "string" && Boolean(row.name.trim())
    && typeof row.lat === "number" && typeof row.lng === "number"
    && Number.isFinite(row.lat) && Number.isFinite(row.lng) && Math.abs(row.lat) <= 90 && Math.abs(row.lng) <= 180
    && (row.address === undefined || row.address === null || typeof row.address === "string") && row.status === "approved";
}

export default function SmartReviewScreen() {
  const router = useRouter();
  const { user: entryUser } = useAuth();
  const {
    decisionId,
    decisionRank,
    decisionQuery,
    inputMode,
    modelVersion,
    source,
    capture,
  } = useLocalSearchParams<{
    decisionId?: string;
    decisionRank?: string;
    decisionQuery?: string;
    inputMode?: string;
    modelVersion?: string;
    source?: string;
    capture?: string;
  }>();

  const cameraFirst = capture === "1";

  const [photo, setPhoto] = useState<ReviewMediaAsset | null>(null);
  const pendingMediaReviewId = useRef<string | null>(null);
  const pendingUploadedPaths = useRef<string[]>([]);
  const submittingRef = useRef(false);
  const photoUri = photo?.uri ?? null;
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [nearest, setNearest] = useState<SpotRow | null>(null);
  const [nearbyPlaces, setNearbyPlaces] = useState<SpotRow[]>([]);
  const [automaticPlace, setAutomaticPlace] = useState(false);
  const manualPlaceChosen = useRef(false);
  const [authReady, setAuthReady] = useState(Boolean(entryUser));
  const [requestLocation, setRequestLocation] = useState(false);
  const [choosingPlace, setChoosingPlace] = useState(false);
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<SpotRow[]>([]);
  const [placeSearchState, setPlaceSearchState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [showText, setShowText] = useState(false);
  const draftStartedAt = useRef(Date.now());

  const [searching, setSearching] = useState(true);
  const [gateFailure, setGateFailure] =
    useState<SmartReviewGateFailure | null>(null);
  const [bootstrapNonce, setBootstrapNonce] = useState(0);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<ReviewMediaProgress | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [moodA, setMoodA] = useState("");
  const [moodB, setMoodB] = useState("");
  const [text, setText] = useState("");

  const [shared, setShared] = useState(false);
  const [publication, setPublication] = useState<ReviewPublication>({ status: "UNKNOWN", reason: null });
  const [unlockedAchievements, setUnlockedAchievements] = useState<any[]>([]);

  const mediaReady = !photo || Boolean(photo.prepared);
  const hasContent = Boolean(moodA.trim() || moodB.trim() || text.trim() || photo);
  useUnsavedMoment(hasContent && !shared && unlockedAchievements.length === 0, saving);
  const canSubmit = !!nearest && mediaReady && hasContent && (!cameraFirst || authReady);

  useEffect(() => {
    void trackAnalyticsEvent({ eventName: "review_started", screenName: "review_smart", decisionId: decisionId ?? null, properties: { source: source ?? "smart" } });
  }, [decisionId, source]);

  useEffect(() => {
    let active = true;

    (async () => {
      setSearching(true);
      setGateFailure(null);
      setCoords(null);
      if (!manualPlaceChosen.current) setNearest(null);
      setNearbyPlaces([]);

      try {
        const { data: userData } = await withRequestDeadline(() => supabase.auth.getUser(), 5_000);

        if (!userData.user?.id) {
          if (active) {
            setAuthReady(false);
            setGateFailure(smartReviewGateCopy("login_required"));
          }
          return;
        }

        if (!active) return;
        setAuthReady(true);

        const locationResult = await getPrivacySafeLocation({
          purpose: "smart_review_match",
          requestPermission: !cameraFirst || requestLocation,
          forceConsentRefresh: true,
          timeoutMs: 5_000,
          allowLastKnown: false,
        });
        if (!active) return;

        if (!locationResult.ok) {
          if (active) {
            setGateFailure(smartReviewGateCopy(locationResult.reason));
          }

          void trackAnalyticsEvent({
            eventName: "smart_review_location_blocked",
            screenName: "review_smart",
            decisionId: decisionId ?? null,
            properties: {
              reason: locationResult.reason,
              source: source ?? "smart",
            },
          });
          return;
        }

        const lat = locationResult.location.coords.latitude;
        const lon = locationResult.location.coords.longitude;
        setCoords({ lat, lon });

        // Bound retrieval to the current area; never scan an arbitrary first 300 places.
        const latRadius = 0.0011;
        const lonRadius = latRadius / Math.max(0.01, Math.cos(lat * Math.PI / 180));
        const spots = await withRequestDeadline(async signal => {
          const result = await supabase.from("spots")
            .select("id,name,address,lat,lng,status")
            .eq("status", "approved")
            .gte("lat", lat - latRadius).lte("lat", lat + latRadius)
            .gte("lng", lon - lonRadius).lte("lng", lon + lonRadius)
            .limit(50).abortSignal(signal);
          if (result.error) throw result.error;
          return {
            places: await filterDistributedSpots((result.data ?? []).filter(isSpotRow), "search", signal),
            complete: (result.data ?? []).length < 50,
          };
        }, 6_000);
        if (!active) return;
        const match = suggestMomentPlaces(spots.places, { lat, lon, accuracy: locationResult.location.coords.accuracy, complete: spots.complete });
        setNearbyPlaces(match.nearby);
        if (!manualPlaceChosen.current) {
          setNearest(match.automatic);
          setAutomaticPlace(Boolean(match.automatic));
        }
      } catch (e: any) {
        safeDevelopmentWarning("[smart-review] bootstrap failed", e);

        if (active) {
          setGateFailure(smartReviewGateCopy("unexpected_error"));
        }
      } finally {
        if (active) setSearching(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [bootstrapNonce, decisionId, router, source, cameraFirst, requestLocation]);

  useEffect(() => {
    if (!cameraFirst || !choosingPlace || placeQuery.trim().length < 2) {
      setPlaceResults([]);
      setPlaceSearchState("idle");
      return;
    }
    let active = true;
    setPlaceSearchState("loading");
    const timer = setTimeout(() => {
      void withRequestDeadline(async signal => {
        const needle = placeQuery.trim().replace(/[\\%_]/g, "\\$&");
        const result = await supabase.from("spots").select("id,name,address,lat,lng,status")
          .eq("status", "approved").ilike("name", `%${needle}%`).order("name").limit(20).abortSignal(signal);
        if (result.error) throw result.error;
        return filterDistributedSpots((result.data ?? []).filter(isSpotRow), "search", signal);
      }, 6_000).then(rows => {
        if (active) { setPlaceResults(rows); setPlaceSearchState("ready"); }
      }).catch(() => { if (active) setPlaceSearchState("error"); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [cameraFirst, choosingPlace, placeQuery]);

  async function choosePlace(place: SpotRow) {
    if (saving || submittingRef.current) return;
    // Reuse media cleanup before changing the destination of a retry.
    if (!await changePhoto(photo ? [photo] : [])) return;
    manualPlaceChosen.current = true;
    setNearest(place);
    setAutomaticPlace(false);
    setChoosingPlace(false);
    setPlaceQuery("");
  }

  const headerTitle = useMemo(() => {
    if (searching) return "Ort wird erkannt…";
    if (nearest) return "Moment vor Ort";
    return "Kein Ort gefunden";
  }, [searching, nearest]);

  async function linkDecisionReview(reviewId: string) {
    const shouldLink = source === "decision" || Boolean(decisionId);
    if (!shouldLink) return;

    const { error } = await supabase.rpc("link_decision_review_v1", {
      p_review_id: reviewId,
      p_decision_id: decisionId || null,
      p_source_context: {
        source: "review_smart",
        source_type: "decision_review",
        decision_id: decisionId || null,
        decision_rank: decisionRank ? Number(decisionRank) : null,
        decision_query: decisionQuery || null,
        input_mode: inputMode || null,
        model_version: modelVersion || null,
        linked_from_client: true,
      },
    });

    if (error) {
      console.log("link_decision_review_v1 failed", error);
    }
  }

  async function changePhoto(next: ReviewMediaAsset[]) {
    if (pendingMediaReviewId.current) {
      try {
        setSubmitError(null);
        await discardReviewMediaAttempt({
          reviewId: pendingMediaReviewId.current,
          storagePaths: pendingUploadedPaths.current,
          onProgress: setProgress,
        });
      } catch (error) {
        const message = reviewMediaUserMessage(error) ?? "Das vorherige Bild konnte noch nicht sicher entfernt werden.";
        setSubmitError(message);
        setProgress(null);
        AccessibilityInfo.announceForAccessibility(message);
        return false;
      }
      pendingMediaReviewId.current = null;
      pendingUploadedPaths.current = [];
    }
    setPhoto(next[0] ?? null);
    setSubmitError(null);
    setProgress(null);
    return true;
  }

  async function submitSmartReview() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await submitSmartReviewOnce();
    } finally {
      submittingRef.current = false;
    }
  }

  async function submitSmartReviewOnce() {
    if (!nearest?.id) {
      Alert.alert("Kein Ort", "Es wurde kein passender Ort erkannt.");
      return;
    }
    if (!hasContent) {
      setSubmitError("Wähle eine Stimmung, schreibe einen Satz oder füge ein Foto hinzu.");
      return;
    }
    if (!mediaReady) {
      const message = "Bitte warte, bis die Bildprüfung abgeschlossen ist, oder entferne das Bild.";
      setSubmitError(message);
      AccessibilityInfo.announceForAccessibility(message);
      return;
    }

    try {
      setSaving(true);
      setSubmitError(null);
      const { data: userData } = await withRequestDeadline(() => supabase.auth.getUser(), 5_000);
      const user = userData?.user;
      if (!user?.id) {
        Alert.alert("Login nötig", "Bitte melde dich an, um einen Moment zu teilen.");
        router.push("/login");
        return;
      }
      setProgress({ stage: "auth", completed: 0, total: photo ? 1 : 0 });

      const reviewId = pendingMediaReviewId.current ?? Crypto.randomUUID();
      pendingMediaReviewId.current = reviewId;
      let photoUrls: string[] = [];
      if (photo) {
        const media = await uploadReservedReviewMedia({
          reviewId, spotId: nearest.id, smartReview: automaticPlace, assets: [photo], onProgress: setProgress,
        });
        pendingUploadedPaths.current = media.storagePaths;
        photoUrls = media.publicUrls;
        await finalizeReviewWithMedia({
          reviewId, spotId: nearest.id, text: text.trim() || null,
          moodA: moodA.trim() || null, moodB: moodB.trim() || null,
          ...media, smartReview: automaticPlace, onProgress: setProgress,
        });
      } else {
        await finalizeReviewWithoutMedia({
          reviewId, spotId: nearest.id, text: text.trim() || null,
          moodA: moodA.trim() || null, moodB: moodB.trim() || null,
          smartReview: automaticPlace, onProgress: setProgress,
        });
      }

      await registerSafetySnapshot({
        entityType: "review",
        entityId: reviewId,
        contentType: "review",
        actorUserId: user.id,
        spotId: nearest.id,
        textContent: [
          text.trim() || null,
          moodA.trim() || null,
          moodB.trim() || null,
        ].filter(Boolean).join("\n"),
        imageUrls: photoUrls,
        sourceSurface: "review_smart",
        sourceContext: {
          source: source ?? "smart",
          decision_id: decisionId ?? null,
        },
      });

      await linkDecisionReview(reviewId);
      pendingMediaReviewId.current = null;
      pendingUploadedPaths.current = [];
      setProgress(null);
      void trackAnalyticsEvent({ eventName: "review_submitted", screenName: "review_smart", entityType: "review", entityId: reviewId, spotId: nearest.id, decisionId: decisionId ?? null, properties: { photo_count: photo ? 1 : 0, has_text: Boolean(text.trim()), source: source ?? "smart", entry_mode: cameraFirst ? "camera_first" : "location_first", draft_duration_ms: Date.now() - draftStartedAt.current } });

      const outcome = await getReviewPublication(reviewId);
      setPublication(outcome);
      if (outcome.status !== "PUBLISHED") { setShared(true); return; }

      const newlyUnlocked = await awardAchievementsForUser(user.id).catch((error) => {
        console.info("Achievement sync after smart review publish failed", error);
        return [];
      });

      if (newlyUnlocked.length > 0) {
        setUnlockedAchievements(newlyUnlocked);
      } else {
        setShared(true);
      }
    } catch (e: any) {
      const errorMessage = String(e?.message ?? e ?? "");
      const isOwnerSelfReview = errorMessage.includes("SAFETY_OWNER_SELF_REVIEW");
      const safetyMessage = getSafetyRestrictionMessage(e);
      const mediaError = reviewMediaErrorContext(e);

      if (isOwnerSelfReview) {
        void trackAnalyticsEvent({
          eventName: "review_blocked_owner_self_review",
          screenName: "review_smart",
          spotId: nearest?.id ?? null,
          decisionId: decisionId ?? null,
        });
        console.info("Owner self-review blocked by Review Integrity.");
        Alert.alert(
          "Eigenen Ort bewerten nicht möglich",
          "Als verifizierter Owner kannst du deinen eigenen Ort nicht bewerten. So bleiben Momente und Empfehlungen auf Backyrd unabhängig.",
          [{ text: "Verstanden", onPress: () => router.back() }],
        );
      } else if (safetyMessage) {
        void trackAnalyticsEvent({
          eventName: "review_blocked_by_safety",
          screenName: "review_smart",
          spotId: nearest?.id ?? null,
          decisionId: decisionId ?? null,
        });
        console.info("Smart Review publishing blocked by Safety enforcement.");
        Alert.alert(
          "Veröffentlichen eingeschränkt",
          safetyMessage,
          [{ text: "OK", onPress: () => router.replace("/") }],
        );
      } else if (mediaError) {
        pendingUploadedPaths.current = e instanceof ReviewMediaError ? e.uploadedPaths : [];
        console.warn("[review-media] publish failed", {
          surface: "review_smart",
          spot_id: nearest?.id ?? null,
          ...mediaError,
        });
        void reportAnalyticsError({
          error: new Error(`${mediaError.stage}:${mediaError.code}`),
          screenName: "review_smart",
          errorType: "review_media_submit_failed",
          context: { spot_id: nearest?.id ?? null, ...mediaError },
        });
        const message = reviewMediaUserMessage(e) ?? "Bitte versuche es nochmals.";
        setSubmitError(message);
        setProgress(null);
        AccessibilityInfo.announceForAccessibility(message);
      } else {
        void reportAnalyticsError({
          error: e,
          screenName: "review_smart",
          errorType: "review_submit_failed",
          context: { spot_id: nearest?.id ?? null },
        });
        void trackAnalyticsEvent({
          eventName: "review_failed",
          screenName: "review_smart",
          spotId: nearest?.id ?? null,
          decisionId: decisionId ?? null,
        });
        console.error("submitSmartReview error:", e);
        Alert.alert("Moment nicht gespeichert", userFacingError(e, "Dein Moment konnte gerade nicht gespeichert werden. Bitte versuche es noch einmal."));
      }
    } finally {
      setSaving(false);
    }
  }

  async function onConfirmCreate() {
    if (!coords) return;

    try {
      const meta = await reverseGeocode(coords.lon, coords.lat);

      const q = new URLSearchParams();
      if (meta.name) q.set("name", meta.name);
      if (meta.address) q.set("address", meta.address);
      q.set("lat", String(coords.lat));
      q.set("lng", String(coords.lon));
      if (photoUri) q.set("photo", photoUri);
      if (moodA.trim()) q.set("moodA", moodA.trim());
      if (moodB.trim()) q.set("moodB", moodB.trim());
      if (text.trim()) q.set("text", text.trim());

      router.replace(`/spot/new?${q.toString()}`);
    } catch (e: any) {
      safeDevelopmentWarning("[smart-review] reverse geocode failed", e);
      Alert.alert("Ort nicht vorbereitet", userFacingError(e, "Der neue Ort konnte gerade nicht vorbereitet werden. Bitte versuche es noch einmal."));
    }
  }

  if (gateFailure && (!cameraFirst || gateFailure.reason === "login_required")) {
    const consentMissing = gateFailure.reason === "consent_not_granted";
    const loginRequired = gateFailure.reason === "login_required";
    const canOpenDeviceSettings =
      gateFailure.reason === "services_disabled" ||
      gateFailure.reason === "permission_denied";

    return (
      <SafeAreaView style={styles.gateSafe}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Moment vor Ort schließen" onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color={foundationTheme.color.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>Moment vor Ort</Text>
          <View style={{ width: 26 }} />
        </View>

        <View style={styles.gateContent}>
          <View style={styles.gateIcon}>
            <Ionicons
              name={
                loginRequired
                  ? "person-outline"
                  : consentMissing
                    ? "location-outline"
                    : "navigate-outline"
              }
              size={34}
              color={theme.colors.primary}
            />
          </View>

          <Text style={styles.gateKicker}>SMART REVIEW</Text>
          <Text style={styles.gateTitle}>{gateFailure.title}</Text>
          <Text style={styles.gateBody}>{gateFailure.body}</Text>

          <View style={styles.gatePrivacyCard}>
            <Ionicons
              name="shield-checkmark-outline"
              size={21}
              color={theme.colors.pinkSoft}
            />
            <Text style={styles.gatePrivacyText}>
              Backyrd verwendet deinen Standort nur während der aktiven
              Ort-Erkennung. Es wird kein Standortverlauf gespeichert.
            </Text>
          </View>

          {consentMissing ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Privacy Center öffnen"
              style={[styles.btn, styles.btnPrimary]}
              onPress={() => router.push("/privacy-consents" as any)}
            >
              <Text style={styles.btnPrimaryText}>
                Privacy Center öffnen
              </Text>
            </Pressable>
          ) : loginRequired ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Anmelden"
              style={[styles.btn, styles.btnPrimary]}
              onPress={() => router.push("/login" as any)}
            >
              <Text style={styles.btnPrimaryText}>Anmelden</Text>
            </Pressable>
          ) : canOpenDeviceSettings ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Geräteeinstellungen öffnen"
              style={[styles.btn, styles.btnPrimary]}
              onPress={() => void Linking.openSettings()}
            >
              <Text style={styles.btnPrimaryText}>
                Geräteeinstellungen öffnen
              </Text>
            </Pressable>
          ) : null}

          {!loginRequired && !consentMissing ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Standort erneut prüfen"
              style={[styles.btn, styles.btnGhost]}
              onPress={() => setBootstrapNonce((value) => value + 1)}
            >
              <Text style={styles.btnGhostText}>Erneut versuchen</Text>
            </Pressable>
          ) : null}

          {!loginRequired ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Ort ohne Standort selbst auswählen"
              style={[styles.btn, styles.btnGhost]}
              onPress={() => router.replace("/review/select-spot")}
            >
              <Text style={styles.btnGhostText}>Ort selbst auswählen</Text>
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Moment vor Ort schließen"
            style={styles.gateBack}
            onPress={() => router.back()}
          >
            <Text style={styles.gateBackText}>
              Backyrd ohne Moment vor Ort weiter nutzen
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (shared) return <MomentShared publication={publication} placeName={nearest?.name} moods={[moodA, moodB]} onViewPlace={() => router.replace(`/spot/${nearest?.id}` as never)} onDone={() => router.replace("/(tabs)")} />;

  if (cameraFirst) {
    return <SafeAreaView edges={["top", "bottom"]} style={styles.gateSafe}>
      <View style={styles.quickHeader}>
        <Pressable accessibilityRole="button" accessibilityLabel="Moment schließen" onPress={() => router.back()} style={styles.quickBack}>
          <Ionicons name="close" size={24} color={foundationTheme.color.textPrimary} />
        </Pressable>
        <AppText role="cardTitle" style={{ flex: 1 }}>Dein Moment</AppText>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={styles.quickContent}>
          <ReviewMediaField assets={photo ? [photo] : []} maxAssets={1} cameraFirst={authReady && Platform.OS !== "web"}
            disabled={!authReady || saving} onChange={changePhoto} onError={setSubmitError} />
          <View style={styles.quickPlace}>
            <AppText role="caption" tone="secondary">{nearest ? automaticPlace ? "Vorgeschlagener Ort" : "Dein Ort" : "Dein Ort"}</AppText>
            {nearest ? <>
              <AppText role="cardTitle">{nearest.name}</AppText>
              {nearest.address ? <AppText role="meta" tone="secondary">{nearest.address}</AppText> : null}
              <Button label={choosingPlace ? "Auswahl schliessen" : "Ort ändern"} variant="tertiary" disabled={saving} onPress={() => setChoosingPlace(value => !value)} />
            </> : searching ? <View accessibilityLiveRegion="polite" style={styles.quickStatus}>
              <ActivityIndicator color={foundationTheme.color.pink} /><AppText role="meta">Wir suchen deinen Ort …</AppText>
            </View> : <AppText role="meta" tone="secondary">{nearbyPlaces.length ? "Welcher dieser Orte ist es?" : "Wähle den Ort, an dem du gerade bist."}</AppText>}
            {!nearest && nearbyPlaces.slice(0, 3).map(place => <Button key={place.id} label={place.name} variant="secondary" disabled={saving} onPress={() => void choosePlace(place)} />)}
            {!nearest && !choosingPlace ? <Button label="Ort selbst wählen" variant="secondary" disabled={saving} onPress={() => setChoosingPlace(true)} /> : null}
            {choosingPlace ? <View style={{ gap: foundationTheme.spacing.sm }}>
              <TextInput accessibilityLabel="Ort für deinen Moment suchen" placeholder="Name des Ortes" placeholderTextColor={foundationTheme.color.textMuted}
                value={placeQuery} onChangeText={setPlaceQuery} autoCorrect={false} style={styles.input} editable={!saving} />
              {placeSearchState === "loading" ? <ActivityIndicator accessibilityLabel="Orte werden gesucht" color={foundationTheme.color.pink} /> : null}
              {placeSearchState === "error" ? <AppText role="meta" tone="secondary">Die Ortssuche klappt gerade nicht. Dein Foto bleibt hier. Versuche es mit einer neuen Suche.</AppText> : null}
              {placeSearchState === "ready" && !placeResults.length ? <AppText role="meta" tone="secondary">Kein Ort mit diesem Namen gefunden.</AppText> : null}
              {placeResults.map(place => <Button key={place.id} label={[place.name, place.address].filter(Boolean).join(" · ")} variant="secondary" disabled={saving} onPress={() => void choosePlace(place)} />)}
            </View> : null}
            {!nearest && gateFailure ? <>
              <AppText role="meta" tone="secondary">Die automatische Ortserkennung ist gerade nicht verfügbar. Du kannst deinen Ort selbst wählen.</AppText>
              {gateFailure.reason === "consent_not_granted" ? <Button label="Standortfreigabe verwalten" variant="tertiary" onPress={() => router.push("/privacy-consents")} /> : null}
              <Button label="Ortserkennung erneut versuchen" variant="tertiary" disabled={saving} onPress={() => { setRequestLocation(true); setBootstrapNonce(value => value + 1); }} />
            </> : null}
          </View>
          <MoodSelection values={[moodA, moodB]} onChange={values => { setMoodA(values[0] ?? ""); setMoodB(values[1] ?? ""); }} />
          <Button label={showText ? "Text schliessen" : "Text hinzufügen · optional"} variant="tertiary" onPress={() => setShowText(value => !value)} />
          {showText ? <TextInput accessibilityLabel="Text zum Moment" placeholder="Was bleibt dir in Erinnerung?" placeholderTextColor={foundationTheme.color.textMuted}
            value={text} onChangeText={setText} multiline maxLength={100} style={[styles.input, { minHeight: 88 }]} editable={!saving} /> : null}
          <ReviewSubmissionStatus progress={progress} error={submitError} onRetry={() => void submitSmartReview()} />
        </ScrollView>
        <View style={styles.quickFooter}>
          <Button label="Moment teilen" disabled={!canSubmit} loading={saving} onPress={() => void submitSmartReview()} />
        </View>
      </KeyboardAvoidingView>
      {unlockedAchievements.length > 0 ? <AchievementUnlockModal achievements={unlockedAchievements} onClose={() => {
        setUnlockedAchievements([]); setShared(true);
      }} /> : null}
    </SafeAreaView>;
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Moment vor Ort schließen" onPress={() => router.back()} hitSlop={10}>
            <Ionicons name="chevron-back" size={26} color={foundationTheme.color.textPrimary} />
          </Pressable>
          <Text style={styles.headerTitle}>{headerTitle}</Text>
          <View style={{ width: 26 }} />
        </View>

        <ScrollView contentContainerStyle={styles.container}>
          <View style={styles.hero}>
            <Text style={styles.kicker}>DEIN MOMENT</Text>
            <Text style={styles.heroTitle}>Was bleibt dir in Erinnerung?</Text>
            <Text style={styles.heroText}>Backyrd erkennt den passenden Ort über deinen aktuellen Standort. Ein Bild ist optional.</Text>
          </View>

          <View style={styles.card}>
            {searching ? (
              <View style={{ alignItems: "center" }}>
                <ActivityIndicator color={theme.colors.primary} />
                <Text style={styles.muted}>Suche Orte in deiner Nähe…</Text>
              </View>
            ) : nearest ? (
              <>
                <Text style={styles.title}>Ort erkannt</Text>
                <Text style={styles.spotName}>{nearest.name}</Text>
                {!!nearest.address && <Text style={styles.address}>{nearest.address}</Text>}

              <MoodSelection values={[moodA, moodB]} onChange={values => { setMoodA(values[0] ?? ""); setMoodB(values[1] ?? ""); }} />

                <Text style={styles.label}>Text</Text>
                <TextInput
                  accessibilityLabel="Text zum Moment"
                  style={[styles.input, { minHeight: 88, textAlignVertical: "top" }]}
                  placeholder="Was sollte man wissen?"
                  placeholderTextColor={foundationTheme.color.textMuted}
                  value={text}
                  onChangeText={setText}
                  multiline
                  maxLength={100}
                />

                <ReviewMediaField
                  assets={photo ? [photo] : []}
                  maxAssets={1}
                  disabled={saving}
                  onChange={changePhoto}
                  onError={setSubmitError}
                  onValidationError={(error) => {
                    const context = reviewMediaErrorContext(error) ?? { stage: "media_validation", code: "UNKNOWN_VALIDATION_FAILURE" };
                    void reportAnalyticsError({ error: new Error(`${context.stage}:${context.code}`), screenName: "review_smart", errorType: "review_media_validation_failed", context: { ...context, uri_scheme: photo?.uri.split(":")[0] ?? "unknown", asset_count: photo ? 1 : 0 } });
                  }}
                />

                <ReviewSubmissionStatus
                  progress={progress}
                  error={submitError}
                  onRetry={() => void submitSmartReview()}
                />

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Moment vor Ort veröffentlichen"
                  accessibilityState={{ disabled: !canSubmit || saving, busy: saving }}
                  onPress={submitSmartReview}
                  disabled={!canSubmit || saving}
                  style={[
                    styles.btn,
                    styles.btnPrimary,
                    (!canSubmit || saving) && { opacity: 0.6 },
                  ]}
                >
                  {saving ? (
                    <ActivityIndicator color={theme.colors.ink} />
                  ) : (
                    <Text style={styles.btnPrimaryText}>Moment teilen</Text>
                  )}
                </Pressable>

                <Pressable accessibilityRole="button" accessibilityLabel="Falschen Ort melden" onPress={onConfirmCreate} style={[styles.btn, styles.btnGhost]}>
                  <Text style={styles.btnGhostText}>Das ist nicht der richtige Ort</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.title}>{nearbyPlaces.length ? "Welcher Ort ist es?" : "Kein Ort in der Nähe gefunden"}</Text>
                {nearbyPlaces.map(place => <Button key={place.id} label={place.name} variant="secondary" onPress={() => void choosePlace(place)} />)}
                {!nearbyPlaces.length ? <Text style={styles.muted}>Wir haben in ca. 120 m Umkreis nichts Passendes gefunden.</Text> : null}

                <Pressable accessibilityRole="button" accessibilityLabel="Neuen Ort einreichen" onPress={onConfirmCreate} style={[styles.btn, styles.btnPrimary]}>
                  <Text style={styles.btnPrimaryText}>Neuen Ort anlegen / einreichen</Text>
                </Pressable>
              </>
            )}
          </View>
        </ScrollView>

        {unlockedAchievements.length > 0 && (
          <AchievementUnlockModal
            achievements={unlockedAchievements}
            onClose={() => {
              setUnlockedAchievements([]);
              setShared(true);
            }}
          />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  quickHeader: { flexDirection: "row", alignItems: "center", gap: foundationTheme.spacing.sm, paddingHorizontal: foundationTheme.layout.pageGutter, paddingVertical: foundationTheme.spacing.sm },
  quickBack: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  quickContent: { paddingHorizontal: foundationTheme.layout.pageGutter, paddingBottom: foundationTheme.spacing.lg, gap: foundationTheme.spacing.lg },
  quickPlace: { gap: foundationTheme.spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: foundationTheme.color.border, paddingBottom: foundationTheme.spacing.lg },
  quickStatus: { flexDirection: "row", alignItems: "center", gap: foundationTheme.spacing.sm },
  quickFooter: { paddingHorizontal: foundationTheme.layout.pageGutter, paddingVertical: foundationTheme.spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: foundationTheme.color.border, backgroundColor: foundationTheme.color.background },
  gateSafe: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  gateContent: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 52,
    paddingBottom: 32,
  },
  gateIcon: {
    width: 68,
    height: 68,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,125,167,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,125,167,0.24)",
    marginBottom: 25,
  },
  gateKicker: {
    color: theme.colors.pinkSoft,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 2.6,
    marginBottom: 12,
  },
  gateTitle: {
    color: theme.colors.text,
    fontSize: 34,
    lineHeight: 38,
    fontWeight: "900",
    letterSpacing: -0.8,
  },
  gateBody: {
    color: theme.colors.textSoft,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: "600",
    marginTop: 14,
    marginBottom: 22,
  },
  gatePrivacyCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 11,
    padding: 15,
    borderRadius: 18,
    backgroundColor: foundationTheme.color.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: 22,
  },
  gatePrivacyText: {
    flex: 1,
    color: theme.colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "600",
  },
  gateBack: {
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  gateBackText: {
    color: theme.colors.textMuted,
    fontSize: 14,
    fontWeight: "700",
  },
  header: {
    minHeight: 58,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerTitle: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "800",
  },
  container: {
    paddingHorizontal: 20,
    paddingBottom: 120,
  },
  hero: {
    marginTop: 4,
    marginBottom: 20,
  },
  kicker: {
    color: theme.colors.pinkSoft,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 3,
    marginBottom: 12,
  },
  heroTitle: {
    color: theme.colors.text,
    fontSize: 40,
    lineHeight: 42,
    fontWeight: "900",
    letterSpacing: -1,
  },
  heroText: {
    color: theme.colors.textMuted,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: "600",
    marginTop: 10,
    maxWidth: 330,
  },
  photo: {
    width: "100%",
    height: 260,
    borderRadius: 28,
    backgroundColor: "#111",
    marginBottom: 16,
  },
  photoPlaceholder: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    backgroundColor: theme.colors.card,
    borderRadius: 28,
    padding: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  title: {
    color: "#fff",
    fontSize: 15,
    fontWeight: "800",
    marginBottom: 8,
  },
  spotName: {
    color: "#fff",
    fontSize: 26,
    lineHeight: 30,
    fontWeight: "900",
    marginBottom: 4,
    letterSpacing: -0.55,
  },
  address: {
    color: theme.colors.textMuted,
    marginBottom: 10,
  },
  muted: {
    color: theme.colors.textMuted,
    marginBottom: 12,
    lineHeight: 20,
  },
  label: {
    color: theme.colors.textMuted,
    fontSize: 12,
    fontWeight: "800",
    marginTop: 12,
    marginBottom: 7,
    marginLeft: 2,
  },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 18,
    paddingHorizontal: 15,
    paddingVertical: 14,
    color: "#fff",
    backgroundColor: theme.colors.surface,
    marginBottom: 8,
    fontSize: 15,
    fontWeight: "700",
  },
  btn: {
    paddingVertical: 14,
    borderRadius: theme.radius.pill,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
  },
  btnPrimary: {
    backgroundColor: theme.colors.primary,
  },
  btnPrimaryText: {
    color: theme.colors.ink,
    fontWeight: "900",
    fontSize: 15,
  },
  btnGhost: {
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  btnGhostText: {
    color: theme.colors.text,
    fontWeight: "800",
  },
});
