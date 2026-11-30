import { StyleSheet, View } from "react-native";
import { backyrdTheme } from "@/theme/backyrd";
import type { NuknukMotionState } from "@/lib/nuknuk-motion";
import { NuknukRive } from "./nuknuk/NuknukRive";

type Props = {
  height: number;
  animate?: boolean;
  state?: NuknukMotionState;
  motionKey?: string | number;
  active?: boolean;
  visible?: boolean;
  placement?: { left: number; top: number };
  appearance?: "illustrated" | "outline";
  /** Show the character in the active search without enabling mascots elsewhere. */
  searchPresence?: boolean;
  reduceMotion?: boolean;
};

/** One character renderer: the canonical Rive artboard and its connected rig. */
export function NuknukAvatar({ height, animate = false, active = true, visible = true,
  placement, appearance = "illustrated", searchPresence = false, reduceMotion = true }: Props) {
  if ((!backyrdTheme.nuknuk.showCharacter && !searchPresence) || !visible) return null;
  if (appearance === "outline") return <OutlineAvatar height={height} />;
  return <View testID="nuknuk-motion-figure" accessible={false}
    accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none"
    style={[{ width: height * .8, height }, placement ? [styles.placed, placement] : null]}>
    <NuknukRive height={height} active={active} reduceMotion={reduceMotion || !animate} />
  </View>;
}

const styles = StyleSheet.create({ placed: { position: "absolute", zIndex: 2 } });

function OutlineAvatar({ height }: { height: number }) {
    const pink = "#FF438E";
    return <View accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none" style={{ width: height, height, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: 32, height: 32, transform: [{ scale: height / 32 }] }}>
        {/* Nuknuk's bob, swept fringe and smiling face, reduced for a header icon. */}
        <View style={{ position: "absolute", left: 2, top: 1, width: 28, height: 28, borderWidth: 1.8, borderColor: pink, borderTopLeftRadius: 15, borderTopRightRadius: 15, borderBottomLeftRadius: 9, borderBottomRightRadius: 9 }} />
        <View style={{ position: "absolute", left: 7, top: 10, width: 18, height: 19, borderWidth: 1.6, borderTopWidth: 0, borderColor: pink, borderBottomLeftRadius: 10, borderBottomRightRadius: 10 }} />
        <View style={{ position: "absolute", left: 16, top: 3, width: 10, height: 14, borderLeftWidth: 1.8, borderTopLeftRadius: 8, borderColor: pink, transform: [{ rotate: "-32deg" }] }} />
        <View style={{ position: "absolute", left: 6, top: 6, width: 10, height: 9, borderTopWidth: 1.8, borderTopLeftRadius: 9, borderColor: pink, transform: [{ rotate: "-26deg" }] }} />
        <View style={{ position: "absolute", left: 11, top: 15, width: 2.6, height: 3.2, borderRadius: 2, backgroundColor: pink }} />
        <View style={{ position: "absolute", left: 19, top: 15, width: 2.6, height: 3.2, borderRadius: 2, backgroundColor: pink }} />
        <View style={{ position: "absolute", left: 12, top: 20, width: 8, height: 5, borderBottomWidth: 1.6, borderLeftWidth: 1.1, borderRightWidth: 1.1, borderColor: pink, borderBottomLeftRadius: 5, borderBottomRightRadius: 5 }} />
      </View>
    </View>;
}
