import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "expo-router";
import { AccessibilityInfo, Animated, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { AppText } from "./foundation/AppText";
import { MoodSignature, moodCountDescription } from "./spot/MoodSignature";
import { OpeningStatusBadge } from "./spot/OpeningStatusBadge";
import { SpotArtwork } from "./spot/SpotArtwork";
import { HOME_RAIL, homeRailCardWidth } from "../lib/home-rail";
import type { LocationCoordinates } from "../lib/locationContext";
import type { DiscoverySpot } from "../lib/spot-images";
import type { SpotOpeningStatus } from "../lib/spot-opening-status";
import { haversineKm } from "../lib/utils/haversine";
import { backyrdTheme as theme, useBackyrdTheme } from "../theme/backyrd";

/** The same place card and rail geometry for all Home discovery entry points. */
export function HomeSpotRail({ spots, moods, moodCounts, location, label, openingStatuses, onVisibleArtworkReady, presentation = "flat" }: {
  spots: readonly DiscoverySpot[];
  moods: Record<string, string[]>;
  moodCounts: Record<string, number | null | undefined>;
  location: LocationCoordinates | null;
  label: string;
  openingStatuses: Record<string, SpotOpeningStatus>;
  onVisibleArtworkReady?: (spotId: string) => void;
  presentation?: "flat" | "depth";
}) {
  const router = useRouter();
  const { color } = useBackyrdTheme();
  const { width } = useWindowDimensions();
  const scrollX = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    if (presentation !== "depth") return;
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduceMotion(value); }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => { active = false; subscription.remove(); };
  }, [presentation]);
  const cardWidth = homeRailCardWidth(width, { minimum: 248, maximum: 356 });
  const cardHeight = Math.round(cardWidth * 0.84);
  const spotNameSize = Math.max(24, Math.min(28, Math.round(cardWidth * 0.085)));
  const spotNameMetrics = {
    fontSize: spotNameSize,
    lineHeight: Math.round(spotNameSize * 1.15),
    letterSpacing: 0,
  };
  function meta(spot: DiscoverySpot) {
    if (location && spot.lat !== null && spot.lng !== null) {
      const distance = haversineKm(location, { latitude: spot.lat, longitude: spot.lng });
      return `${spot.category_name ?? "Ort"} · ${distance < 1 ? `${Math.round(distance * 1000)} m` : `${distance.toFixed(1)} km`}`;
    }
    return [spot.category_name, spot.city ?? spot.address].filter(Boolean).join(" · ");
  }
  const depth = presentation === "depth" && !reduceMotion;
  return <Animated.ScrollView accessibilityLabel={label} horizontal contentContainerStyle={[styles.cards, depth && styles.depthCards]}
    onScroll={depth ? Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true }) : undefined} scrollEventThrottle={16}
    decelerationRate={HOME_RAIL.decelerationRate} disableIntervalMomentum={HOME_RAIL.disableIntervalMomentum}
    showsHorizontalScrollIndicator={false} snapToInterval={cardWidth + HOME_RAIL.gap}
    snapToOffsets={spots.map((_, index) => index * (cardWidth + HOME_RAIL.gap))}>
    {spots.map((spot, index) => {
      const inputRange = [(index - 1) * (cardWidth + HOME_RAIL.gap), index * (cardWidth + HOME_RAIL.gap), (index + 1) * (cardWidth + HOME_RAIL.gap)];
      return <Animated.View key={spot.id} style={depth ? {
      opacity: scrollX.interpolate({ inputRange, outputRange: [0.7, 1, 0.7], extrapolate: "clamp" }),
      transform: [{ perspective: 900 }, { scale: scrollX.interpolate({ inputRange, outputRange: [0.91, 1, 0.91], extrapolate: "clamp" }) }, { rotateY: scrollX.interpolate({ inputRange, outputRange: ["9deg", "0deg", "-9deg"], extrapolate: "clamp" }) }],
    } : undefined}><Pressable accessibilityRole="button"
      accessibilityLabel={`${spot.name} öffnen${moods[spot.id]?.length ? `. Moods: ${moods[spot.id].slice(0, 3).join(", ")}` : ""}${moodCountDescription(moodCounts[spot.id]) ? `. ${moodCountDescription(moodCounts[spot.id])}` : ""}`}
      key={spot.id} onPress={() => router.push(`/spot/${spot.id}` as never)}
      style={({ pressed }) => [styles.card, { width: cardWidth, backgroundColor: color.surface }, pressed && styles.pressed]}>
      <View style={{ height: cardHeight, overflow: "hidden" }}>
        <SpotArtwork imageUrl={spot.header_photo_url} priority={index < 2 ? "high" : "normal"} spotId={spot.id} spotName={spot.name} showFallbackName={false} style={StyleSheet.absoluteFill}
          onArtworkReady={index < 2 && onVisibleArtworkReady ? () => onVisibleArtworkReady(spot.id) : undefined} />
        <LinearGradient pointerEvents="none" colors={["transparent", "rgba(0,0,0,0.3)"]} locations={[0.6, 1]} style={StyleSheet.absoluteFill} />
        <OpeningStatusBadge status={openingStatuses[spot.id] ?? "unknown"} style={styles.statusPill} />
      </View>
      <View style={styles.cardContent}>
        <AppText role="cardTitle" numberOfLines={2} style={[spotNameMetrics, { color: color.textPrimary }]}>{spot.name}</AppText>
        <MoodSignature labels={moods[spot.id] ?? []} moodCount={moodCounts[spot.id]} compact singleLine />
        <AppText role="meta" tone="secondary" style={styles.meta}>{meta(spot)}</AppText>
        <View style={[styles.openAction, { backgroundColor: color.textPrimary }]}><AppText role="label" style={{ color: color.background }}>Ort ansehen</AppText><Ionicons name="arrow-forward" size={16} color={color.background} /></View>
      </View>
    </Pressable></Animated.View>;
    })}
  </Animated.ScrollView>;
}
const styles = StyleSheet.create({
  cards: { paddingTop: theme.spacing.lg, paddingHorizontal: HOME_RAIL.horizontalInset, gap: HOME_RAIL.gap },
  depthCards: { paddingTop: 24, paddingBottom: 20 },
  card: { overflow: "hidden", borderRadius: theme.radius.lg, justifyContent: "flex-end", backgroundColor: theme.color.surface },
  cardContent: { padding: theme.spacing.md, gap: 4 },
  statusPill: { position: "absolute", bottom: theme.spacing.sm, left: theme.spacing.sm, maxWidth: "88%", zIndex: 1 },
  openAction: { minHeight: 44, marginTop: 8, borderRadius: 12, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  meta: { marginTop: 2, fontSize: 13, lineHeight: 19 },
  pressed: { opacity: 0.9, transform: [{ scale: theme.motion.pressScale }] },
});
