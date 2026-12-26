import { useCallback, useEffect, useState } from "react";
import type { ScheduleKind } from "../lib/transport";
import {
  formatRouteHash,
  parseRouteHash,
  readInitialRoute,
  type RouteKey,
} from "../lib/navigation";

interface ScheduleIntent {
  kind?: ScheduleKind;
  overlay?: boolean;
  nonce: number;
}

function backTarget(prev: RouteKey): RouteKey {
  return prev === "profile" ? "profile" : "today";
}

// Hash-based routing with a "back" target and one-shot schedule jump intents.
export function useHashRouter() {
  const [route, setRoute] = useState<RouteKey>(readInitialRoute);
  const [returnRoute, setReturnRoute] = useState<RouteKey>("today");
  const [scheduleIntent, setScheduleIntent] = useState<ScheduleIntent>({ nonce: 0 });

  const enterRoute = useCallback((next: RouteKey) => {
    setRoute((prev) => {
      if (prev !== next) {
        setReturnRoute(backTarget(prev));
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const syncHash = () => {
      const hash = window.location.hash;
      const parsed = parseRouteHash(hash);
      const next: RouteKey | null =
        parsed ?? (hash === "" || hash === "#" || hash === "#/" ? "today" : null);
      if (next) enterRoute(next);
    };
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [enterRoute]);

  const navigate = useCallback(
    (next: RouteKey, opts?: { preserveScheduleIntent?: boolean }) => {
      if (!opts?.preserveScheduleIntent) {
        setScheduleIntent({ nonce: 0 });
      }
      enterRoute(next);
      if (typeof window !== "undefined") {
        const targetHash = formatRouteHash(next);
        if (parseRouteHash(window.location.hash) !== next) {
          window.location.hash = targetHash;
        }
      }
    },
    [enterRoute]
  );

  const openCartSchedule = useCallback(() => {
    setScheduleIntent((prev) => ({
      kind: "cart",
      overlay: true,
      nonce: prev.nonce + 1,
    }));
    navigate("schedule", { preserveScheduleIntent: true });
  }, [navigate]);

  // Returns to Today without adding a history entry (used when the session expires).
  const resetToToday = useCallback(() => {
    setScheduleIntent({ nonce: 0 });
    setRoute("today");
    setReturnRoute("today");
    if (typeof window !== "undefined" && parseRouteHash(window.location.hash) !== "today") {
      window.history.replaceState(null, "", formatRouteHash("today"));
    }
  }, []);

  return { route, returnRoute, scheduleIntent, navigate, openCartSchedule, resetToToday };
}
