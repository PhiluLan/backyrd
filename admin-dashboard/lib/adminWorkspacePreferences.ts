"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

/** Only UI preferences, isolated per signed-in admin and browser. Never store search results. */
export function useAdminWorkspacePreferences<T>(name: string, initial: T, parse: (value: unknown) => T) {
  const [key, setKey] = useState<string | null>(null);
  const [value, setValue] = useState(initial);
  const [warning, setWarning] = useState("");
  useEffect(() => {
    let active = true;
    const load = (id?: string) => {
      if (!active) return;
      const nextKey = id ? `backyrd.admin.${id}.${name}.v1` : null;
      setKey(nextKey);
      try { setValue(nextKey ? parse(JSON.parse(localStorage.getItem(nextKey) ?? "null")) : initial); }
      catch { setValue(initial); }
    };
    void supabase.auth.getSession().then(({ data }) => load(data.session?.user.id));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => load(session?.user.id));
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [name, initial, parse]);
  function save(next: T) {
    if (!key) { setWarning("Bitte zuerst anmelden, um diese Ansicht zu speichern."); return false; }
    try { localStorage.setItem(key, JSON.stringify(next)); setValue(next); setWarning(""); return true; }
    catch { setWarning("Dieser Browser kann die Ansicht gerade nicht speichern."); return false; }
  }
  return { value, save, warning, ready: Boolean(key) };
}
