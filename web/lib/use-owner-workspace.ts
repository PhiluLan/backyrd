"use client";
import { useCallback, useEffect, useState } from "react";
import {
  getOwnerSpots,
  requireOwnerSession,
  type OwnerSpotListItem,
} from "./owner-api";
import { getOwnerClaims, type OwnerClaim } from "./owner-claims";

type Workspace = {
  state: "loading" | "guest" | "ready" | "error";
  spots: OwnerSpotListItem[];
  claims: OwnerClaim[];
  claimTotal: number;
  spotsError: boolean;
  claimsError: boolean;
};
const initial: Workspace = {
  state: "loading",
  spots: [],
  claims: [],
  claimTotal: 0,
  spotsError: false,
  claimsError: false,
};
export function useOwnerWorkspace() {
  const [data, setData] = useState<Workspace>(initial),
    [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((r) => r + 1), []);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const session = await requireOwnerSession();
        if (!active) return;
        if (!session) {
          setData({ ...initial, state: "guest" });
          return;
        }
        const [spots, claims] = await Promise.allSettled([
          getOwnerSpots(200),
          getOwnerClaims(),
        ]);
        if (active)
          setData({
            state: "ready",
            spots: spots.status === "fulfilled" ? spots.value : [],
            claims: claims.status === "fulfilled" ? claims.value.claims : [],
            claimTotal: claims.status === "fulfilled" ? claims.value.total : 0,
            spotsError: spots.status === "rejected",
            claimsError: claims.status === "rejected",
          });
      } catch {
        if (active) setData({ ...initial, state: "error" });
      }
    })();
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);
  return { ...data, refresh };
}
