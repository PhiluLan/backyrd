import React, { useEffect, useMemo, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { backyrdTheme as theme } from "../theme/backyrd";
import { AppText } from "./foundation/AppText";
import {protectedMediaDisplayUrl} from "../../packages/shared/src/protected-media";
import {supabaseRuntimeConfig} from "../lib/supabaseRuntimeConfig";

export default function Avatar({ uri, name, size = 36, fallback = "initials", onImageSettled }: { uri?: string | null; name?: string | null; size?: number; fallback?: "initials" | "smiley"; onImageSettled?: () => void }) {
  // Picker drafts remain local; persisted profile images use the same revocable transport.
  const imageUri=uri && /^(?:file|content|ph|assets-library|blob):/.test(uri)
    ? uri : protectedMediaDisplayUrl(uri,supabaseRuntimeConfig.url??"https://invalid.backyrd.local","profile-photos");
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [imageUri]);
  const initials = useMemo(() => (name ?? "?")
    .trim()
    .split(/\s+/)
    .map((part) => part[0]?.toUpperCase())
    .slice(0, 2)
    .join("") || "?", [name]);
  const frame = { width: size, height: size, borderRadius: size / 2 };

  if (imageUri && !failed) {
    return <Image accessibilityLabel={`${name?.trim() || "Backyrd"} Profilbild`} onError={() => setFailed(true)} onLoadEnd={onImageSettled} source={{ uri:imageUri,cache:"reload" }} style={[styles.image, frame]} />;
  }
  return (
    <View accessibilityLabel={`${name?.trim() || "Backyrd"} Profilbild-Platzhalter`} style={[styles.fallback, frame]}>
      {fallback === "smiley"
        ? <Ionicons name="happy-outline" size={Math.round(size * 0.55)} color={theme.color.textPrimary} />
        : <AppText role="label" style={{ fontSize: Math.max(12, Math.round(size * 0.32)) }}>{initials}</AppText>}
    </View>
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: theme.color.surfaceElevated, borderWidth: 1, borderColor: theme.color.border },
  fallback: { alignItems: "center", justifyContent: "center", backgroundColor: theme.color.surfaceElevated, borderWidth: 1, borderColor: theme.color.borderStrong },
});
