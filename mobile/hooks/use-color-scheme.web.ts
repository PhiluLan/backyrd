import { useSyncExternalStore } from "react";

type ColorScheme = "light" | "dark";
const query = "(prefers-color-scheme: dark)";

function getSnapshot(): ColorScheme {
  return typeof window !== "undefined" && window.matchMedia(query).matches ? "dark" : "light";
}

function subscribe(onStoreChange: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", onStoreChange);
  return () => media.removeEventListener("change", onStoreChange);
}

// React rechecks the snapshot when subscribing, so an event between render and
// effect cannot leave the page in the previous appearance. Match static export
// hydration with the same light server snapshot used by the existing hook.
export function useColorScheme(): ColorScheme {
  return useSyncExternalStore(subscribe, getSnapshot, () => "light");
}
