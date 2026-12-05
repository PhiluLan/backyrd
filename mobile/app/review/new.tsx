import { getReviewPublication } from "../../lib/review-publication";
import type { ReviewPublication } from "../../../packages/shared/src/review-publication";
import { useUnsavedMoment } from "../../hooks/useUnsavedMoment";
import { MomentShared } from "../../components/reviews/MomentShared";
import React, { useEffect, useRef, useState } from "react";
import { View, Pressable, StyleSheet, ActivityIndicator, Alert, AccessibilityInfo, KeyboardAvoidingView, ScrollView, Platform } from "react-native";
import { AppText, ProductText as Text, ProductTextInput as TextInput } from "../../components/foundation/AppText";
import * as Crypto from "expo-crypto";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import { getSafetyRestrictionMessage } from "../../lib/safety-enforcement";
import type { User } from "@supabase/supabase-js";
import { backyrdTheme as foundationTheme } from "../../theme/backyrd";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { awardAchievementsForUser } from "../../lib/achievementEngine";
import { AchievementUnlockModal } from "../../components/AchievementUnlockModal";
import { trackAnalyticsEvent, reportAnalyticsError } from "../../lib/analytics";
import { registerSafetySnapshot } from "../../lib/safety-content";
import { userFacingError } from "../../lib/userFacingError";
import { MoodSelection } from "../../components/MoodSelection";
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
    surfaceElevated: foundationTheme.color.surfaceElevated,
    border: foundationTheme.color.border,
    text: foundationTheme.color.textPrimary,
    textMuted: foundationTheme.color.textMuted,
    textSoft: foundationTheme.color.textSecondary,
    primary: foundationTheme.color.pink,
    accent: "#FFC5DA",
    ink: foundationTheme.color.onAccent,
  },
  radius: { md: 12, lg: 16, xl: 24, pill: 999 },
  spacing: (n: number) => n * 8,
};

export default function NewReviewScreen() {
  const {
    spotId,
    decisionId,
    decisionRank,
    decisionQuery,
    inputMode,
    modelVersion,
    source,
  } = useLocalSearchParams<{
    spotId: string;
    decisionId?: string;
    decisionRank?: string;
    decisionQuery?: string;
    inputMode?: string;
    modelVersion?: string;
    source?: string;
  }>();

  const isDecisionReview = source === "decision" || Boolean(decisionId);

  const router = useRouter();

  const [user, setUser] = useState<User | null>(null);
  const [moodA, setMoodA] = useState("");
  const [moodB, setMoodB] = useState("");
  const [text, setText] = useState("");
  const [photos, setPhotos] = useState<ReviewMediaAsset[]>([]);
  const pendingMediaReviewId = useRef<string | null>(null);
  const pendingUploadedPaths = useRef<string[]>([]);
  const submittingRef = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<ReviewMediaProgress | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [shared, setShared] = useState(false);
  const [publication, setPublication] = useState<ReviewPublication>({ status: "UNKNOWN", reason: null });
  const [unlockedAchievements, setUnlockedAchievements] = useState<any[]>([]);
  const mediaReady = photos.length === 0 || photos.every((photo) => Boolean(photo.prepared));
  const hasContent = Boolean(moodA.trim() || moodB.trim() || text.trim() || photos.length);
  useUnsavedMoment(hasContent && !shared && unlockedAchievements.length === 0, uploading);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUser(data.user));
  }, []);
  useEffect(() => {
    void trackAnalyticsEvent({ eventName: "review_started", screenName: "review_new", spotId, decisionId: decisionId ?? null, properties: { source: source ?? "spot" } });
  }, [decisionId, source, spotId]);

  async function changePhotos(next: ReviewMediaAsset[]) {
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
    setSubmitError(null);
    setProgress(null);
    setPhotos(next);
    return true;
  }

  async function submitReview() {
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await submitReviewOnce();
    } finally {
      submittingRef.current = false;
    }
  }

  async function linkDecisionReview(reviewId: string) {
    const shouldLink = source === "decision" || Boolean(decisionId);
    if (!shouldLink) return;

    const { error } = await supabase.rpc("link_decision_review_v1", {
      p_review_id: reviewId,
      p_decision_id: decisionId || null,
      p_source_context: {
        source: "review_new",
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
      // Intelligence layer must never block the user.
      console.log("link_decision_review_v1 failed", error);
    }
  }

  async function submitReviewOnce() {
    if (!spotId) {
      Alert.alert("Fehler", "Kein Ort ausgewählt");
      return;
    }

    if (!user?.id) {
      Alert.alert("Login benötigt", "Bitte melde dich an, um einen Moment zu teilen.");
      return;
    }
    if (!hasContent) {
      const message = "Wähle eine Stimmung oder ergänze einen Satz oder ein Foto.";
      setSubmitError(message);
      AccessibilityInfo.announceForAccessibility(message);
      return;
    }
    if (!mediaReady) {
      const message = "Bitte warte, bis die Bildprüfung abgeschlossen ist, oder entferne das Bild.";
      setSubmitError(message);
      AccessibilityInfo.announceForAccessibility(message);
      return;
    }

    try {
      setUploading(true);
      setSubmitError(null);
      setProgress({ stage: "auth", completed: 0, total: photos.length });

      const uploadedPhotoUrls: string[] = [];
      const reviewId = pendingMediaReviewId.current ?? Crypto.randomUUID();
      pendingMediaReviewId.current = reviewId;
      if (photos.length > 0) {
        const media = await uploadReservedReviewMedia({
          reviewId, spotId, smartReview: false, assets: photos, onProgress: setProgress,
        });
        pendingUploadedPaths.current = media.storagePaths;
        uploadedPhotoUrls.push(...media.publicUrls);
        await finalizeReviewWithMedia({
          reviewId, spotId, text: text.trim() || null,
          moodA: moodA.trim() || null, moodB: moodB.trim() || null,
          ...media, smartReview: false, onProgress: setProgress,
        });
      } else {
        await finalizeReviewWithoutMedia({
          reviewId, spotId, text: text.trim() || null,
          moodA: moodA.trim() || null, moodB: moodB.trim() || null,
          smartReview: false, onProgress: setProgress,
        });
      }

      await linkDecisionReview(reviewId);

      await registerSafetySnapshot({
        entityType: "review",
        entityId: reviewId,
        contentType: "review",
        actorUserId: user.id,
        spotId,
        textContent: [
          text.trim() || null,
          moodA.trim() || null,
          moodB.trim() || null,
        ].filter(Boolean).join("\n"),
        imageUrls: uploadedPhotoUrls,
        sourceSurface: "review_new",
        sourceContext: {
          source: source ?? "spot",
          decision_id: decisionId ?? null,
        },
      });

      pendingMediaReviewId.current = null;
      pendingUploadedPaths.current = [];
      setProgress(null);
      void trackAnalyticsEvent({ eventName: "review_submitted", screenName: "review_new", entityType: "review", entityId: reviewId, spotId, decisionId: decisionId ?? null, properties: { photo_count: photos.length, has_text: Boolean(text.trim()), source: source ?? "spot" } });

      const outcome = await getReviewPublication(reviewId);
      setPublication(outcome);
      if (outcome.status !== "PUBLISHED") { setShared(true); return; }

      const newlyUnlocked = await awardAchievementsForUser(user.id).catch((error) => {
        console.info("Achievement sync after review publish failed", error);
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
          screenName: "review_new",
          spotId,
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
          screenName: "review_new",
          spotId,
          decisionId: decisionId ?? null,
        });

        console.info(
          "Review publishing blocked by Safety enforcement.",
        );

        Alert.alert(
          "Veröffentlichen eingeschränkt",
          safetyMessage,
          [
            {
              text: "OK",
              onPress: () => router.replace("/"),
            },
          ],
        );
      } else if (mediaError) {
        pendingUploadedPaths.current = e instanceof ReviewMediaError ? e.uploadedPaths : [];
        console.warn("[review-media] publish failed", {
          surface: "review_new",
          spot_id: spotId,
          ...mediaError,
        });
        void reportAnalyticsError({
          error: new Error(`${mediaError.stage}:${mediaError.code}`),
          screenName: "review_new",
          errorType: "review_media_submit_failed",
          context: { spot_id: spotId, ...mediaError },
        });
        const message = reviewMediaUserMessage(e) ?? "Bitte versuche es nochmals.";
        setSubmitError(message);
        setProgress(null);
        AccessibilityInfo.announceForAccessibility(message);
      } else {
        void reportAnalyticsError({
          error: e,
          screenName: "review_new",
          errorType: "review_submit_failed",
          context: {
            spot_id: spotId,
            decision_id: decisionId ?? null,
          },
        });

        void trackAnalyticsEvent({
          eventName: "review_failed",
          screenName: "review_new",
          spotId,
          decisionId: decisionId ?? null,
        });

        console.error("submitReview error:", e);

        Alert.alert(
          "Moment nicht gespeichert",
          userFacingError(e, "Dein Moment konnte gerade nicht gespeichert werden. Bitte versuche es noch einmal."),
        );
      }
    } finally {
      setUploading(false);
    }
  }

  if (shared) return <MomentShared publication={publication} placeName={null} moods={[moodA, moodB]} onViewPlace={() => router.replace(`/spot/${spotId}` as never)} onDone={() => router.replace("/(tabs)")} />;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
        <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom", "left", "right"]}>
          <View style={[styles.headerWrap, { paddingTop: foundationTheme.spacing.xxs }]}>
            <BlurView intensity={40} tint="dark" style={styles.header}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Moment schließen"
                onPress={() => router.back()}
                hitSlop={10}
                style={styles.headerBtn}
              >
                <Ionicons name="chevron-back" size={24} color={foundationTheme.color.textPrimary} />
              </Pressable>
              <Text style={styles.headerTitle}>{isDecisionReview ? "Deinen Besuch teilen" : "Moment teilen"}</Text>
              <View style={styles.headerBtn} />
            </BlurView>
          </View>

          <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={styles.container}>
            <View style={styles.hero}>
              <Text style={styles.kicker}>DEIN MOMENT</Text>
              <AppText role="displayM" style={styles.title}>Was bleibt?</AppText>
              <Text style={styles.subtitle}>Teile deinen Eindruck von diesem Ort. Ein Satz oder ein Foto genügt.</Text>
            </View>

            {isDecisionReview && (
              <View style={styles.decisionCard}>
                <Text style={styles.decisionKicker}>Gefunden mit backyrd</Text>
                <Text style={styles.decisionTitle}>Wie hat sich dieser Ort für dich angefühlt?</Text>
                {!!decisionQuery && (
                  <Text style={styles.decisionText} numberOfLines={2}>
                    “{decisionQuery}”
                  </Text>
                )}
              </View>
            )}

            <View style={styles.card}>
              <MoodSelection values={[moodA, moodB]} onChange={values => { setMoodA(values[0] ?? ""); setMoodB(values[1] ?? ""); }} />

              <Text style={styles.label}>Dein Eindruck · optional</Text>
              <TextInput
                placeholder="Was sollte man über deine Erfahrung wissen?"
                placeholderTextColor={theme.colors.textMuted}
                value={text}
                onChangeText={setText}
                maxLength={100}
                style={[styles.input, { minHeight: 100 }]}
                multiline
              />
              <Text style={styles.counter}>{text.length}/100</Text>
            </View>

            <View style={styles.card}>
              <ReviewMediaField
                assets={photos}
                maxAssets={3}
                disabled={uploading}
                onChange={changePhotos}
                onError={setSubmitError}
                onValidationError={(error) => {
                  const context = reviewMediaErrorContext(error) ?? { stage: "media_validation", code: "UNKNOWN_VALIDATION_FAILURE" };
                  void reportAnalyticsError({ error: new Error(`${context.stage}:${context.code}`), screenName: "review_new", errorType: "review_media_validation_failed", context: { ...context, uri_scheme: photos[0]?.uri.split(":")[0] ?? "unknown", asset_count: photos.length } });
                }}
              />
            </View>

            <ReviewSubmissionStatus
              progress={progress}
              error={submitError}
              onRetry={() => void submitReview()}
            />

            <BlurView intensity={30} tint="dark" style={styles.submitWrap}>
              <LinearGradient
                colors={[theme.colors.primary, theme.colors.primary]}
                style={[styles.submitGradient, !hasContent && styles.submitDisabled]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Moment teilen"
                  accessibilityState={{ disabled: uploading || !mediaReady || !hasContent, busy: uploading }}
                  onPress={submitReview}
                  style={styles.submitBtn}
                  disabled={uploading || !mediaReady || !hasContent}
                >
                  {uploading ? (
                    <ActivityIndicator color={theme.colors.ink} />
                  ) : (
                    <Text style={styles.submitText}>Moment teilen</Text>
                  )}
                </Pressable>
              </LinearGradient>
            </BlurView>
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
        </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  hero: {
    marginBottom: foundationTheme.spacing.lg,
  },
  kicker: {
    color: "#F24D86",
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 3.4,
    marginBottom: 14,
  },
  title: {
    color: theme.colors.text,
    ...foundationTheme.typeScale.displayM,
  },
  subtitle: {
    color: theme.colors.textMuted,
    fontSize: 16,
    lineHeight: 23,
    fontWeight: "600",
    marginTop: 10,
    maxWidth: 340,
  },
  decisionCard: {
    backgroundColor: "rgba(255,125,167,0.1)",
    borderWidth: 1,
    borderColor: "rgba(255,125,167,0.22)",
    borderRadius: theme.radius.xl,
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  decisionKicker: {
    color: theme.colors.accent,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  decisionTitle: {
    marginTop: 8,
    color: theme.colors.text,
    fontSize: 21,
    fontWeight: "900",
    lineHeight: 26,
  },
  decisionText: {
    marginTop: 8,
    color: theme.colors.textSoft,
    fontSize: 15,
    fontWeight: "600",
    lineHeight: 21,
  },
  headerWrap: {
    paddingHorizontal: theme.spacing(2),
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.xl,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 0,
  },
  headerBtn: {
    minWidth: foundationTheme.control.compact,
    minHeight: foundationTheme.control.compact,
    borderRadius: theme.radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: foundationTheme.color.surfaceElevated,
  },
  headerTitle: { color: foundationTheme.color.textPrimary, ...foundationTheme.typeScale.cardTitle, flex: 1, textAlign: "center" },

  container: {
    paddingHorizontal: theme.spacing(3),
    paddingTop: theme.spacing(2),
    paddingBottom: foundationTheme.spacing.xl,
  },
  card: {
    paddingVertical: theme.spacing(2),
    marginBottom: theme.spacing(2),
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.border,
  },
  cardTitle: {
    color: theme.colors.text,
    fontSize: 22,
    lineHeight: 27,
    fontWeight: "800",
    letterSpacing: -0.45,
    marginBottom: 12,
  },
  cardHint: {
    color: theme.colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "600",
    marginTop: -6,
    marginBottom: 12,
  },
  label: {
    color: theme.colors.textMuted,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
    marginBottom: 7,
    marginLeft: 2,
  },
  input: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 18,
    paddingHorizontal: 15,
    paddingVertical: 14,
    color: theme.colors.text,
    marginBottom: 12,
    backgroundColor: theme.colors.surface,
    fontSize: 15,
    fontWeight: "700",
  },
  counter: {
    alignSelf: "flex-end",
    fontSize: 12,
    color: theme.colors.textMuted,
    marginTop: -8,
  },

  photoContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
  },
  preview: {
    width: 100,
    height: 100,
    borderRadius: 18,
    backgroundColor: "#1f1f1f",
  },
  photoButtons: {
    flexDirection: "row",
    gap: 12,
    marginTop: 12,
  },
  photoBtnGradient: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  photoBtn: {
    paddingVertical: 14,
    alignItems: "center",
    borderRadius: 18,
  },
  photoBtnText: { color: theme.colors.text, fontWeight: "800" },

  submitWrap: {
    borderRadius: theme.radius.pill,
    overflow: "hidden",
    marginTop: theme.spacing(3),
  },
  submitGradient: {
    borderRadius: theme.radius.pill,
  },
  submitDisabled: { opacity: 0.4 },
  submitBtn: {
    paddingVertical: 16,
    alignItems: "center",
  },
  submitText: { color: theme.colors.ink, fontWeight: "900", fontSize: 16, letterSpacing: 0.1 },
});
