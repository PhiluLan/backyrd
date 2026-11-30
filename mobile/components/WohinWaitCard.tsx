import { useEffect, useState } from "react";
import { AccessibilityInfo, AppState, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { NuknukAvatar } from "./NuknukAvatar";
import { AppText } from "./foundation/AppText";

/** An inline reply from the already-present NukNuk, with no simulated progress. */
export function WohinWaitCard({ isReply, onLeave, active = true }: { isReply: boolean; onLeave: () => void; active?: boolean }) {
  const { height } = useWindowDimensions();
  const characterHeight = Math.max(132, Math.min(220, Math.round(height * .26)));
  const [seconds, setSeconds] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(true);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  useEffect(() => {
    let active = true;
    const started = Date.now();
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduceMotion(value); }).catch(() => undefined);
    const motion = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    const app = AppState.addEventListener("change", state => setForeground(state === "active"));
    const timer = setInterval(() => { if (AppState.currentState === "active") setSeconds(Math.floor((Date.now() - started) / 1000)); }, 1000);
    return () => { active = false; clearInterval(timer); motion.remove(); app.remove(); };
  }, []);

  return <View style={styles.reply}>
    <View style={styles.character} accessible accessibilityRole="progressbar"
      accessibilityLabel="NukNuk denkt über passende Orte nach.">
      <NuknukAvatar height={characterHeight} searchPresence animate active={active && foreground} reduceMotion={reduceMotion} />
    </View>
    <AppText role="cardTitle" style={styles.searchLine}>{isReply ? "Alles klar. Ich schau noch einmal." : "Ich schau mich für dich um."}</AppText>
    {seconds >= 12 ? <AppText role="meta" tone="secondary" accessibilityLiveRegion="polite">{seconds >= 24 ? "Das dauert gerade länger. Ich bin noch dran. Du kannst deinen Wunsch jederzeit anpassen." : "Noch einen Moment …"}</AppText> : null}
    <Pressable accessibilityRole="button" onPress={onLeave} style={styles.action}><AppText role="caption" tone="secondary">Wunsch anpassen</AppText></Pressable>
  </View>;
}

const styles = StyleSheet.create({
  reply: { gap: 12, paddingVertical: 6 },
  character: { alignSelf: "flex-start", marginLeft: -20, marginBottom: -8 },
  searchLine: { fontSize: 25, lineHeight: 32, letterSpacing: -0.5 },
  action: { minHeight: 44, alignSelf: "flex-start", justifyContent: "center" },
});
