"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { parseInbox, type Counts } from "@/lib/moderationInbox";
type State = {
  counts: Counts | null;
  error: boolean;
  loading: boolean;
  refresh: () => void;
};
const Context = createContext<State>({
  counts: null,
  error: false,
  loading: true,
  refresh: () => {},
});
export function moderationChanged() {
  window.dispatchEvent(new Event("backyrd:moderation-changed"));
}
export function ModerationTasksProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [counts, setCounts] = useState<Counts | null>(null),
    [error, setError] = useState(false),
    [loading, setLoading] = useState(true);
  const refresh = useCallback(() => {
    moderationChanged();
  }, []);
  useEffect(() => {
    if (pathname === "/login") return;
    let stopped = false,
      sequence = 0;
    const controllers = new Set<AbortController>();
    const load = async () => {
      const seq = ++sequence;
      const controller = new AbortController();
      controllers.add(controller);
      try {
        const r = await supabase
          .rpc("safety_admin_task_inbox_v1", {
            p_view: "open",
            p_kind: "all",
            p_search: "",
            p_limit: 0,
            p_offset: 0,
          })
          .abortSignal(controller.signal);
        if (r.error) throw r.error;
        const d = parseInbox(r.data);
        if (!stopped && seq === sequence) {
          setCounts(d.counts);
          setError(false);
        }
      } catch {
        if (!stopped && seq === sequence) setError(true);
      } finally {
        controllers.delete(controller);
        if (!stopped && seq === sequence) setLoading(false);
      }
    };
    const visible = () => {
      if (document.visibilityState === "visible") void load();
    };
    void load();
    const timer = window.setInterval(visible, 45000);
    window.addEventListener("focus", visible);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("backyrd:moderation-changed", visible);
    return () => {
      stopped = true;
      for (const c of controllers) c.abort();
      clearInterval(timer);
      window.removeEventListener("focus", visible);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("backyrd:moderation-changed", visible);
    };
  }, [pathname]);
  return (
    <Context.Provider value={{ counts, error, loading, refresh }}>
      {children}
    </Context.Provider>
  );
}
export function useModerationTasks() {
  return useContext(Context);
}
