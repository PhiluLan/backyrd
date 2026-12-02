import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, FlatList, Modal, Pressable, ScrollView, StyleSheet, View, type ViewToken } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { Image } from "expo-image";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import type { DecisionProductCandidate, DecisionProductResponse } from "@backyrd/product-decision-contract";
import { AppText } from "../foundation/AppText";
import { SpotArtwork } from "../spot/SpotArtwork";
import { OpeningStatusBadge } from "../spot/OpeningStatusBadge";
import { MoodSignature } from "../spot/MoodSignature";
import { useColorScheme } from "../../hooks/use-color-scheme";
import palettes from "../../theme/appearance-colors.json";
import { backyrdTheme } from "../../theme/backyrd";
import { useDecisionSpotDetails } from "../../lib/decision/useDecisionSpotDetails";
import { spotOpeningStatusNow } from "../../lib/spot-opening-status";
import { eventImageUrl } from "../../lib/events-v1";
import { wohinPlaceMeta, wohinRecommendation } from "../../lib/decision/wohinModel";

type Candidate = DecisionProductCandidate;
type Visibility = { viewableItems: ViewToken<Candidate>[]; changed: ViewToken<Candidate>[]; };
const PREFERENCE_KEY = "backyrd.decision.result-view.v1";

/** Two presentations of the same finite, server-ordered result. Swiping is
 * browsing only: no new inference, rejection or invented recommendation. */
export function DecisionResults({ candidates, response, actorId, images, onOpen, onDetails, onEdit, onVisible, feedback }: {
  candidates: Candidate[]; response: DecisionProductResponse; actorId: string | null;
  images: Map<string, string | null>; onOpen: (candidate: Candidate) => void;
  onDetails: (candidate: Candidate) => void; onEdit: () => void;
  onVisible: (info: Visibility) => void; feedback: React.ReactNode;
}) {
  const palette = palettes[useColorScheme() === "light" ? "light" : "dark"];
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<"swipe" | "cards">("swipe");
  const chosenMode = useRef(false);
  const [index, setIndex] = useState(0);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const list = useRef<FlatList<Candidate>>(null);
  const details = useDecisionSpotDetails(candidates.filter(c => !c.presentation.event).map(c => c.spotId), actorId);
  useEffect(() => { void AsyncStorage.getItem(PREFERENCE_KEY).then(value => { if (!chosenMode.current && (value === "cards" || value === "swipe")) setMode(value); }).catch(() => undefined); }, []);
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(timer); }, []);
  useEffect(() => { let active = true; void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduceMotion(value); }); const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion); return () => { active = false; subscription.remove(); }; }, []);
  const visible = useRef(onVisible); visible.current = onVisible;
  const trackVisibility = useRef((info: Visibility) => {
    const first = info.viewableItems.find(row => row.isViewable && row.index !== null);
    if (first?.index !== null && first?.index !== undefined) setIndex(first.index);
    visible.current(info);
  }).current;
  // renderCard changes with its captured details, time and dimensions, so it
  // already invalidates FlatList. A new extraData object on every render would
  // reset minimum-view-time tracking while asynchronous metadata settles.
  const viewability = useRef({ itemVisiblePercentThreshold: 70, minimumViewTime: 250 }).current;
  const choose = (value: typeof mode) => { chosenMode.current = true; setMode(value); void AsyncStorage.setItem(PREFERENCE_KEY, value).catch(() => undefined); };
  const page = (next: number) => list.current?.scrollToIndex({ index: Math.max(0, Math.min(candidates.length - 1, next)), animated: !reduceMotion });
  const isSwipe = mode === "swipe";
  // initialScrollIndex is mount-only. Feeding the live cursor back into it
  // destabilizes virtualized cells while scrolling or changing text layout.
  const listKey = isSwipe ? `${mode}:${size.width}` : mode;
  const initialCursor = useRef({ key: listKey, index: 0 });
  if (initialCursor.current.key !== listKey) initialCursor.current = { key: listKey, index };

  const icon = (name: React.ComponentProps<typeof Ionicons>["name"], size = 20, color = palette.textPrimary) => <Ionicons name={name} size={size} color={color} />;
  const renderCard = (candidate: Candidate) => {
    const event = candidate.presentation.event;
    const imageUrl = images.has(candidate.spotId) ? images.get(candidate.spotId)! : event ? eventImageUrl(event.imageStoragePath) ?? candidate.presentation.imageUrl : candidate.presentation.imageUrl;
    const schedule = details.hours[candidate.spotId];
    const status = schedule ? spotOpeningStatusNow(schedule.rows, now, schedule.missingDayIsUnknown) : "unknown";
    const count = details.counts[candidate.spotId];
    const saved = details.favoriteIds.has(candidate.spotId);
    const pending = details.busy === candidate.spotId;
    const foreground = isSwipe ? "#FFFFFF" : palette.textPrimary;
    const compact = isSwipe && size.height < 600;
    const footerReserve = backyrdTheme.control.tabBarVisual + Math.max(8, insets.bottom) + 62;
    const captionHeight = Math.max(100, Math.min(360, size.height - footerReserve - (details.failed ? 244 : 212)));
    const favorite = !event ? <Pressable accessibilityRole="button" accessibilityLabel={saved ? `${candidate.presentation.name} aus Favoriten entfernen` : `${candidate.presentation.name} zu Favoriten hinzufügen`} accessibilityState={{ selected: saved, disabled: !details.favoriteReady || details.busy !== null, busy: pending }} disabled={!details.favoriteReady || details.busy !== null} onPress={() => void details.toggleFavorite(candidate.spotId)} style={[s.heart, isSwipe && { top: 96 }, { backgroundColor: "rgba(10,10,14,0.65)" }]}>{pending ? <ActivityIndicator size="small" color="#FFFFFF" /> : icon(saved ? "heart" : "heart-outline", 25, saved ? palette.pink : "#FFFFFF")}</Pressable> : null;
    const copy = <View style={[s.copy, isSwipe ? s.overlayCopy : s.listCopy]}>
      <AppText role="caption" style={{ color: isSwipe ? "#E0E0E5" : palette.textSecondary }}>{wohinPlaceMeta(candidate)}</AppText>
      <AppText role="screenTitle" accessibilityRole="header" style={{ color: foreground, fontSize: compact ? 28 : isSwipe ? 36 : 28, lineHeight: compact ? 32 : isSwipe ? 40 : 34, letterSpacing: 0 }}>{candidate.presentation.name}</AppText>
      {!event ? <View style={s.evidence}>
        <MoodSignature labels={details.moods[candidate.spotId] ?? []} onImage={isSwipe} compact />
        <AppText role="caption" style={{ color: isSwipe ? "#E0E0E5" : palette.textSecondary }}>{count === undefined ? details.countsLoaded ? "Bewertungen nicht verfügbar" : "Bewertungen werden geladen" : `${count} ${count === 1 ? "Bewertung" : "Bewertungen"}`}</AppText>
      </View> : null}
      {!compact ? <AppText role="meta" numberOfLines={isSwipe ? 2 : undefined} style={{ color: isSwipe ? "#E0E0E5" : palette.textSecondary }}>{wohinRecommendation(candidate, response.interpretation, false)}</AppText> : null}
      {(candidate.tier === "UNCONFIRMED_FALLBACK" || candidate.actualAvailability === "unknown") ? <AppText role="caption" style={{ color: isSwipe ? "#FFD998" : palette.warning }}>{candidate.actualAvailability === "unknown" ? "Zeiten für deinen Besuch noch offen" : "Noch Angaben offen · vor dem Besuch klären"}</AppText> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={`${candidate.presentation.name}: ${event ? "Event ansehen" : "Ort ansehen"}`} onPress={() => onOpen(candidate)} style={[s.open, { backgroundColor: isSwipe ? "#FFFFFF" : palette.textPrimary }]}>
        <AppText role="label" style={{ color: isSwipe ? "#111114" : palette.background }}>{event ? "Event ansehen" : "Ort ansehen"}</AppText>{icon("arrow-forward", 19, isSwipe ? "#111114" : palette.background)}</Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Vor deinem Besuch bei ${candidate.presentation.name}`} onPress={() => onDetails(candidate)} style={s.note}>{icon("information-circle-outline", 16, isSwipe ? "#E0E0E5" : palette.textSecondary)}<AppText role="caption" style={{ color: isSwipe ? "#E0E0E5" : palette.textSecondary }}>Gut zu wissen · dein geplanter Besuch</AppText>{icon("chevron-forward", 14, isSwipe ? "#E0E0E5" : palette.textSecondary)}</Pressable>
    </View>;
    const artwork = <>{event ? imageUrl ? <Image source={{ uri: imageUrl }} contentFit="cover" style={StyleSheet.absoluteFill} /> : <View style={[StyleSheet.absoluteFill, s.event, { backgroundColor: palette.surfaceElevated }]}>{icon("calendar-outline", 48, palette.pink)}</View> : <SpotArtwork imageUrl={imageUrl} spotId={candidate.spotId} spotName={candidate.presentation.name} showFallbackName={false} attributionPosition="top" attributionTopInset={isSwipe ? details.failed ? 192 : 158 : 96} style={StyleSheet.absoluteFill} />}</>;
    return <View style={isSwipe ? { width: size.width, height: size.height, paddingHorizontal: 8, paddingBottom: 4 } : s.listShell}>
      <View testID="wohin-result-card" style={[s.card, { backgroundColor: palette.surface }, isSwipe && { flex: 1 }]}>
        {isSwipe ? <>
          <View style={StyleSheet.absoluteFill}>{artwork}</View>
          <LinearGradient pointerEvents="none" colors={["rgba(0,0,0,0.56)", "rgba(0,0,0,0.12)", "rgba(0,0,0,0.93)", "rgba(0,0,0,0.98)"]} locations={[0, 0.3, 0.68, 1]} style={StyleSheet.absoluteFill} />
          <ScrollView showsVerticalScrollIndicator={false} style={{ position: "absolute", left: 0, right: 0, bottom: footerReserve, height: captionHeight }} contentContainerStyle={s.captionContent}>{copy}</ScrollView>
        </> : <>
          <Pressable accessibilityRole="button" accessibilityLabel={`${candidate.presentation.name} öffnen`} onPress={() => onOpen(candidate)} style={s.listImage}>{artwork}</Pressable>{copy}</>}
        {!event ? <View pointerEvents="box-none" style={[s.opening, isSwipe && { top: 88 }]}>
          <OpeningStatusBadge status={status} />
        </View> : null}
        {favorite}
      </View>
    </View>;
  };
  return <View testID="wohin-results" style={[s.root, { backgroundColor: palette.background }]}>
    <View style={[s.toolbar, isSwipe && { position: "absolute", zIndex: 2, top: 8, left: 0, right: 0 }]}>
      <View style={s.heading}>
        <AppText role="sectionTitle" accessibilityRole="header" style={isSwipe ? { color: "#FFFFFF" } : undefined}>Wie wär’s hier?</AppText>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <AppText role="caption" tone="secondary" style={isSwipe ? { color: "#E0E0E5" } : undefined}>{isSwipe ? `${index + 1} von ${candidates.length}` : candidates.length}{details.failed ? "" : " Ideen"}</AppText>{details.failed ? <Pressable accessibilityRole="button" accessibilityLabel="Zusatzinfos fehlen, erneut laden" onPress={details.retry} style={{ minHeight: 44, minWidth: 44, justifyContent: "center" }}>{icon("refresh-outline", 18, isSwipe ? "#FFFFFF" : palette.textPrimary)}</Pressable> : null}</View>
      </View>
      <View style={[s.switcher, { backgroundColor: isSwipe ? "rgba(10,10,14,0.88)" : palette.surface }]}>{([["swipe", "albums-outline", "Wischen", "Wischansicht"], ["cards", "list-outline", "Karten", "Kartenansicht"]] as const).map(([value, glyph, label, a11y]) => <Pressable key={value} accessibilityRole="button" accessibilityLabel={a11y} accessibilityState={{ selected: mode === value }} onPress={() => choose(value)} style={[s.switch, { minWidth: 44 }, mode === value && { backgroundColor: isSwipe ? "rgba(255,255,255,0.15)" : palette.surfaceElevated }]}>{icon(glyph, 16, mode === value ? palette.pink : isSwipe ? "#FFFFFF" : palette.textSecondary)}{size.width >= 360 ? <AppText role="caption" style={{ color: isSwipe ? "#FFFFFF" : mode === value ? palette.textPrimary : palette.textSecondary }}>{label}</AppText> : null}</Pressable>)}</View>
    </View>
    <View style={s.viewport} onLayout={e => { const { width, height } = e.nativeEvent.layout; setSize(old => old.width === width && old.height === height ? old : { width, height }); }}>
      {size.width > 0 && size.height > 0 ? <FlatList accessibilityLabel={isSwipe ? "Vorschläge zum Wischen" : "Vorschläge als Karten"} testID="wohin-result-list" key={listKey} ref={list} data={candidates} horizontal={isSwipe} pagingEnabled={isSwipe} snapToInterval={isSwipe ? size.width : undefined} decelerationRate="fast" initialNumToRender={isSwipe ? 1 : candidates.length} windowSize={3} initialScrollIndex={isSwipe || initialCursor.current.index > 0 ? initialCursor.current.index : undefined} getItemLayout={isSwipe ? (_, n) => ({ length: size.width, offset: size.width * n, index: n }) : undefined} onScrollToIndexFailed={({ index: failedIndex, averageItemLength }) => list.current?.scrollToOffset({ offset: failedIndex * averageItemLength, animated: false })} keyExtractor={c => c.spotId} showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} onLayout={() => list.current?.recordInteraction()} onViewableItemsChanged={trackVisibility} viewabilityConfig={viewability} renderItem={({ item }) => renderCard(item)} contentContainerStyle={!isSwipe ? s.list : undefined} /> : null}
    </View>
    <View testID="wohin-composer-dock" style={[s.footer, { backgroundColor: isSwipe ? "rgba(0,0,0,0.6)" : palette.background, ...(isSwipe ? { position: "absolute", bottom: 0, left: 0, right: 0 } : {}), paddingBottom: backyrdTheme.control.tabBarVisual + Math.max(8, insets.bottom) + 12 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Wunsch verfeinern" onPress={onEdit} style={s.footerAction}>{icon("options-outline", 19, isSwipe ? "#FFFFFF" : palette.textPrimary)}<AppText role="caption" style={isSwipe ? { color: "#FFFFFF" } : undefined}>{size.width < 360 ? "Verfeinern" : "Wunsch verfeinern"}</AppText>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Feedback zu den Vorschlägen" onPress={() => setFeedbackOpen(true)} style={s.footerAction}>{icon("chatbubble-outline", 18, isSwipe ? "#FFFFFF" : palette.textPrimary)}<AppText role="caption" style={isSwipe ? { color: "#FFFFFF" } : undefined}>Feedback</AppText>
      </Pressable>
      {isSwipe ? <View style={s.arrows}>
        <Pressable accessibilityRole="button" accessibilityLabel="Vorheriger Vorschlag" accessibilityState={{ disabled: index === 0 }} disabled={index === 0} onPress={() => page(index - 1)} style={s.arrow}>{icon("chevron-back", 21, index === 0 ? "#75757F" : "#FFFFFF")}</Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Nächster Vorschlag" accessibilityState={{ disabled: index === candidates.length - 1 }} disabled={index === candidates.length - 1} onPress={() => page(index + 1)} style={s.arrow}>{icon("chevron-forward", 21, index === candidates.length - 1 ? "#75757F" : "#FFFFFF")}</Pressable>
      </View> : null}
    </View>
    <Modal visible={feedbackOpen} transparent animationType={reduceMotion ? "none" : "slide"} onRequestClose={() => setFeedbackOpen(false)}>
      <View style={s.backdrop}>
        <SafeAreaView accessibilityViewIsModal style={[s.feedback, { backgroundColor: palette.surface }]} edges={["bottom"]}>
          <View style={s.feedbackTop}>
            <AppText role="sectionTitle">Dein Feedback</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Feedback schliessen" onPress={() => setFeedbackOpen(false)} style={s.arrow}>{icon("close", 24)}</Pressable>
          </View>
          <ScrollView>{feedback}</ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  </View>;
}
const s = StyleSheet.create({
  root: { flex: 1 }, toolbar: { paddingHorizontal: 20, paddingTop: 2, paddingBottom: 12, gap: 10, flexDirection: "row", alignItems: "center", flexWrap: "wrap" }, heading: { flex: 1, minWidth: 130, gap: 2 },
  switcher: { flexDirection: "row", padding: 3, borderRadius: 24 }, switch: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, paddingHorizontal: 10, minHeight: 40, borderRadius: 21 },
  viewport: { flex: 1, minHeight: 0 }, card: { borderRadius: 28, overflow: "hidden" }, list: { paddingHorizontal: 20, paddingBottom: 12 }, listShell: { marginBottom: 20 }, listImage: { height: 230 },
  captionContent: { flexGrow: 1, justifyContent: "flex-end" }, copy: { gap: 8 }, overlayCopy: { padding: 20 }, listCopy: { padding: 20 }, evidence: { gap: 3 },
  open: { minHeight: 50, borderRadius: 16, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 16, marginTop: 6 },
  note: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 }, opening: { position: "absolute", top: 16, left: 16, maxWidth: "74%", gap: 4, padding: 8, borderRadius: 16, backgroundColor: "rgba(10,10,14,0.82)" },
  heart: { position: "absolute", right: 14, top: 20, width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  event: { alignItems: "center", justifyContent: "center" }, footer: { paddingTop: 6, paddingHorizontal: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }, footerAction: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6 }, arrows: { flexDirection: "row" }, arrow: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.65)" }, feedback: { maxHeight: "80%", borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20 }, feedbackTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
});
