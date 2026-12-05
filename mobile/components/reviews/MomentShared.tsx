import React from "react";
import { useRouter } from "expo-router";
import { reviewPublicationCopy, type ReviewPublication } from "../../../packages/shared/src/review-publication";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { AppText } from "../foundation/AppText";
import { Button } from "../foundation/Button";
import { presentMomentTags } from "../../lib/moment-presentation";
import { backyrdTheme as theme } from "../../theme/backyrd";

export function MomentShared({ placeName, moods, onViewPlace, onDone, publication }: { publication?: ReviewPublication; placeName?: string | null; moods: string[]; onViewPlace: () => void; onDone: () => void }) {
  const labels = presentMomentTags(moods);
  const router = useRouter();
  const outcome = publication ?? { status: "UNKNOWN", reason: null };
  const copy = reviewPublicationCopy(outcome);
  const published = outcome.status === "PUBLISHED";
  return <SafeAreaView style={styles.screen}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} accessibilityLiveRegion="polite">
      <Ionicons name={published ? "checkmark-circle-outline" : "time-outline"} color={theme.color.pink} size={48} />
      <AppText role="displayM">{copy.title}</AppText>
      <AppText role="body" tone="secondary">{published && placeName ? `Danke für deinen Eindruck von ${placeName}. Auf der Ortsseite kommen Momente und Moods zusammen.` : copy.body}</AppText>
      {published && labels.length ? <AppText role="bodyStrong" tone="pink">{labels.join(" · ")}</AppText> : null}
    </ScrollView>
    <View style={styles.actions}><Button label={copy.action} onPress={published ? onViewPlace : () => router.push("/safety-center")} /><Button label="Zur Startseite" variant="tertiary" onPress={onDone} /></View>
  </SafeAreaView>;
}
const styles = StyleSheet.create({ screen: { flex: 1, backgroundColor: theme.color.background }, content: { flexGrow: 1, justifyContent: "center", padding: theme.layout.pageGutter, gap: theme.spacing.lg }, actions: { padding: theme.layout.pageGutter, gap: theme.spacing.sm } });
