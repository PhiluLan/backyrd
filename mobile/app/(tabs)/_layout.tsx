import { useColorScheme } from "../../hooks/use-color-scheme";
// mobile/app/(tabs)/_layout.tsx
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { Tabs, useGlobalSearchParams, usePathname, useRouter } from "expo-router";
import React from "react";
import { AccessibilityInfo, ActivityIndicator, Alert, Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { trackAnalyticsEvent } from "../../lib/analytics";
import { useAuth } from "../../hooks/useAuth";
import { backyrdTheme as theme, useBackyrdTheme } from "../../theme/backyrd";
import { openMomentComposerSafely } from "../../lib/safety-moment-entry";

function SmartReviewTabButton({ onPress, opening }: { onPress?: () => void; opening: boolean }) {
  const { color } = useBackyrdTheme();
  return (
    <View style={styles.plusWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Moment mit Foto festhalten"
        accessibilityState={{ busy: opening, disabled: opening }}
        disabled={opening}
        hitSlop={8}
        onPress={onPress}
        style={({ pressed }) => [
          styles.plusButton,
          { backgroundColor: color.textPrimary },
          pressed && styles.plusButtonPressed,
        ]}
      >
        {opening ? <ActivityIndicator color={color.background} /> : <Ionicons name="add" size={27} color={color.background} />}
      </Pressable>
    </View>
  );
}

function TabGlyph({ name, color, focused }: { name: React.ComponentProps<typeof Ionicons>["name"]; color: string; focused: boolean }) {
  const light = useColorScheme() === "light";
  return <View style={[styles.glyph, focused && { backgroundColor: light ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.14)", borderColor: light ? "rgba(255,255,255,0.9)" : "rgba(255,255,255,0.16)", borderWidth: StyleSheet.hairlineWidth }]}><Ionicons name={name} size={25} color={color} /></View>;
}

export default function TabsLayout() {
  const { color } = useBackyrdTheme();
  const isLight = useColorScheme() === "light";
  const [reduceTransparency, setReduceTransparency] = React.useState(true);
  React.useEffect(() => {
    if (Platform.OS !== "ios") { setReduceTransparency(false); return; }
    let active = true;
    void AccessibilityInfo.isReduceTransparencyEnabled().then(value => { if (active) setReduceTransparency(value); }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setReduceTransparency);
    return () => { active = false; subscription.remove(); };
  }, []);
  const router = useRouter();
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const momentOpening = React.useRef(false);
  const [openingMoment, setOpeningMoment] = React.useState(false);
  const isGuest = !user;

  const hideTabs = pathname.includes("/decision-onboarding") || (pathname.includes("/decision") && params.hideTabs === "1");

  const tabBarStyle = hideTabs
    ? ({ display: "none" } as const)
    : [styles.tabBar, { bottom: Math.max(12, insets.bottom - 6), borderColor: isLight ? "rgba(255,255,255,0.8)" : "rgba(255,255,255,0.16)", backgroundColor: reduceTransparency ? color.surface : "transparent" }];

  return (
    <Tabs
      initialRouteName="index"
      screenOptions={{
        headerShown: false,
        tabBarStyle,
        tabBarBackground: () => (
          reduceTransparency ? <View style={[styles.tabBarGlass, { backgroundColor: color.surface }]} /> : <BlurView intensity={80} tint={isLight ? "light" : "dark"} style={[styles.tabBarGlass, { backgroundColor: isLight ? "rgba(249,249,252,0.6)" : "rgba(15,16,20,0.68)" }]} />
        ),
        tabBarActiveTintColor: color.pink,
        tabBarInactiveTintColor: color.textPrimary,
        tabBarHideOnKeyboard: true,
        tabBarShowLabel: false,
        tabBarItemStyle: styles.tabItem,
        tabBarIconStyle: { width: 54, height: 60 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Entdecken",
          tabBarAccessibilityLabel: "Entdecken",
          tabBarIcon: ({ color, focused }) => (
            <TabGlyph name={focused ? "home" : "home-outline"} color={color} focused={focused} />
          ),
        }}
      />

      <Tabs.Screen
        name="wohin"
        options={{
          href: isGuest ? null : undefined,
          title: "Wohin",
          tabBarAccessibilityLabel: "Wohin",
          tabBarIcon: ({ color, focused }) => (
            <TabGlyph name={focused ? "sparkles" : "sparkles-outline"} color={color} focused={focused} />
          ),
        }}
      />

      <Tabs.Screen
        name="smart-review"
        options={{
          title: "",
          tabBarIcon: () => null,
          tabBarButton: isGuest || hideTabs
            ? () => null
            : () => (
                <SmartReviewTabButton
                  opening={openingMoment}
                  onPress={() => {
                    if (momentOpening.current) return;
                    momentOpening.current = true;
                    setOpeningMoment(true);
                    void openMomentComposerSafely({ router, href: "/review/smart?capture=1", onAllowed: () => {
                      void trackAnalyticsEvent({ eventName: "review_started", screenName: "tabs", properties: { mode: "camera_first", source: "tab_bar" } });
                    } }).catch(() => Alert.alert("Moment gerade nicht verfügbar", "Versuche es bitte noch einmal."))
                      .finally(() => { momentOpening.current = false; setOpeningMoment(false); });
                  }}
                />
              ),
        }}
      />

      <Tabs.Screen
        name="map"
        options={{
          title: "Orte",
          tabBarAccessibilityLabel: "Orte",
          tabBarIcon: ({ color, focused }) => (
            <TabGlyph name={focused ? "map" : "map-outline"} color={color} focused={focused} />
          ),
        }}
      />

      <Tabs.Screen
        name="feed"
        options={{
          href: isGuest ? null : undefined,
          title: "Momente",
          tabBarAccessibilityLabel: "Momente",
          tabBarIcon: ({ color, focused }) => (
            <TabGlyph name={focused ? "people" : "people-outline"} color={color} focused={focused} />
          ),
        }}
      />

      <Tabs.Screen name="profile" options={{ href: null }} />
      <Tabs.Screen name="decision" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
      <Tabs.Screen name="release-diagnostics" options={{ href: null }} />
      <Tabs.Screen name="decision-onboarding" options={{ href: null }} />
      <Tabs.Screen name="dev" options={{ href: null }} />
      <Tabs.Screen name="new-spot" options={{ href: null }} />
      <Tabs.Screen name="messages" options={{ href: null }} />
      <Tabs.Screen name="achievements" options={{ href: null }} />
      <Tabs.Screen name="journey" options={{ href: null }} />
      <Tabs.Screen name="spot" options={{ href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  glyph: { width: 54, height: 54, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  tabItem: {
    paddingTop: 0,
    paddingBottom: 0,
  },
  tabBar: {
    position: "absolute",
    left: 13,
    right: 13,
    height: theme.control.tabBarVisual,
    paddingTop: 0,
    paddingBottom: 0,
    borderTopWidth: 0,
    borderRadius: 31,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.color.border,
    backgroundColor: "transparent",
    overflow: "hidden",
    elevation: 0,
    shadowColor: "#11151D",
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
  },
  tabBarGlass: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(29,34,43,0.84)",
  },
  plusWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  plusButton: {
    width: 44,
    height: 44,
    borderRadius: 24,
    backgroundColor: theme.color.pink,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#11151D",
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
    transform: [{ scale: 1 }],
  },
  plusButtonPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.96 }],
  },
});
