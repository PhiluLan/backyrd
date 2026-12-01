import { useEffect, useRef, useState } from "react";
import { useIsFocused } from "@react-navigation/native";
import { Alert } from "react-native";
import { supabase } from "../supabase";
import { loadSpotBrowseMoods } from "../mood-catalog";
import { loadDiscoveryOpeningSchedules, type OpeningSchedule } from "../discovery-opening-hours";

type SpotDetails = {
  key: string;
  moods: Record<string, string[]>;
  counts: Record<string, number>;
  hours: Record<string, OpeningSchedule>;
  countsLoaded: boolean;
};

/** Read-only display enrichment. Never changes the server's result or order. */
export function useDecisionSpotDetails(spotIds: readonly string[], actorId: string | null) {
  const focused = useIsFocused();
  const key = [...new Set(spotIds)].sort().join(",");
  const [revision, setRevision] = useState(0);
  const [details, setDetails] = useState<SpotDetails>({ key: "", moods: {}, counts: {}, hours: {}, countsLoaded: false });
  const [saved, setSaved] = useState<{ key: string; actor: string | null; ids: Set<string>; ready: boolean; }>({ key: "", actor: null, ids: new Set(), ready: false });
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const identity = `${actorId ?? ""}:${key}`;
  const current = useRef(identity); current.current = identity;
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!focused) return;
    let active = true;
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 8_000);
    const ids = key ? key.split(",") : [];
    setFailed(false);
    setDetails({ key, moods: {}, counts: {}, hours: {}, countsLoaded: false });
    setSaved({ key, actor: actorId, ids: new Set(), ready: false });
    if (!ids.length) return () => { clearTimeout(timeout); abort.abort(); };
    const save = (change: Partial<Omit<SpotDetails, "key">>) => {
      if (active) setDetails(old => ({ ...(old.key === key ? old : { moods: {}, counts: {}, hours: {}, countsLoaded: false }), ...change, key }));
    };
    void loadSpotBrowseMoods(ids).then(rows => {
      const moods: Record<string, string[]> = {};
      for (const row of rows) (moods[row.spot_id] ??= []).push(row.label);
      save({ moods });
    }).catch(() => { if (active) setFailed(true); });
    void loadDiscoveryOpeningSchedules(ids.map(id => ({ id, hours: [] }))).then(hours => save({ hours }));
    void (async () => {
      try {
        const { data, error } = await supabase.rpc("backyrd_public_spot_review_counts_v1", { p_spot_ids: ids }).abortSignal(abort.signal);
        if (error) throw error;
        const counts: Record<string, number> = {};
        for (const row of (Array.isArray(data) ? data : []) as unknown[]) {
          if (!row || typeof row !== "object" || !("spot_id" in row) || !("review_count" in row) || typeof row.spot_id !== "string" || !ids.includes(row.spot_id)) continue;
          const count = typeof row.review_count === "number" ? row.review_count : typeof row.review_count === "string" && /^\d+$/.test(row.review_count) ? Number(row.review_count) : null;
          if (count !== null && Number.isSafeInteger(count) && count >= 0) counts[row.spot_id] = count;
        }
        save({ counts, countsLoaded: true });
      } catch { save({ countsLoaded: true }); if (active) setFailed(true); }
    })();
    if (actorId) void (async () => {
      try {
        const { data, error } = await supabase.from("favorites").select("spot_id").eq("user_id", actorId).in("spot_id", ids).abortSignal(abort.signal);
        if (error) throw error;
        if (!Array.isArray(data)) throw new Error("favorite_read_invalid");
        const favoriteIds = new Set<string>();
        for (const row of data as unknown[]) {
          if (!row || typeof row !== "object" || !("spot_id" in row) || typeof row.spot_id !== "string" || !ids.includes(row.spot_id)) throw new Error("favorite_read_invalid");
          favoriteIds.add(row.spot_id);
        }
        if (active) setSaved({ key, actor: actorId, ids: favoriteIds, ready: true });
      } catch { if (active) { setSaved({ key, actor: actorId, ids: new Set(), ready: false }); setFailed(true); } }
    })();
    return () => { active = false; clearTimeout(timeout); abort.abort(); };
  }, [key, actorId, revision, focused]);
  const favoriteReady = saved.key === key && saved.actor === actorId && saved.ready;
  const toggleFavorite = async (spotId: string) => {
    if (!actorId || !favoriteReady || pending.current || !spotIds.includes(spotId)) return;
    pending.current = true; setBusy(spotId);
    const expected = identity, wasSaved = saved.ids.has(spotId);
    try {
      const { error } = wasSaved
        ? await supabase.from("favorites").delete().eq("user_id", actorId).eq("spot_id", spotId).abortSignal(AbortSignal.timeout(8_000))
        : await supabase.from("favorites").insert({ user_id: actorId, spot_id: spotId }).abortSignal(AbortSignal.timeout(8_000));
      if (error) throw error;
      if (mounted.current && current.current === expected) setSaved(old => {
        const ids = new Set(old.ids); if (wasSaved) ids.delete(spotId); else ids.add(spotId);
        return { ...old, ids };
      });
    } catch { if (mounted.current && current.current === expected) Alert.alert("Nicht gespeichert", "Bitte versuche es noch einmal. Dein Favoritenstatus wurde nicht geändert."); }
    finally { pending.current = false; if (mounted.current && current.current === expected) setBusy(null); }
  };
  // A prior account or search never supplies visible favorite state.
  useEffect(() => { setBusy(null); }, [identity]);
  const visibleDetails: Omit<SpotDetails, "key"> = details.key === key ? details : { moods: {}, counts: {}, hours: {}, countsLoaded: false };
  return { ...visibleDetails, favoriteIds: favoriteReady ? saved.ids : new Set<string>(), favoriteReady, busy, failed, retry: () => setRevision(n => n + 1), toggleFavorite };
}
