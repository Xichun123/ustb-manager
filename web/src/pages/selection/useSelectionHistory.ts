import { useCallback, useEffect, useMemo, useState } from "react";
import { api, isAbortError, isSessionExpiredError } from "../../lib/transport";
import { sessionCache } from "../../lib/cache";
import { loadCourseHistory, type CourseHistory } from "../../lib/selection";

const HISTORY_CACHE_KEY = "selection:course-history";
const HISTORY_CACHE_TTL_MS = 5 * 60_000;

export interface CourseHistoryState {
  data?: CourseHistory;
  request: "idle" | "loading" | "ready" | "error";
  load: () => void;
  retry: () => void;
}

export function useSessionCourseHistory(onSessionExpired: () => void): CourseHistoryState {
  const [data, setData] = useState<CourseHistory | undefined>(() =>
    sessionCache.get<CourseHistory>(HISTORY_CACHE_KEY)
  );
  const [request, setRequest] = useState<"idle" | "loading" | "ready" | "error">(() =>
    sessionCache.get<CourseHistory>(HISTORY_CACHE_KEY) ? "ready" : "idle"
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (request !== "loading") return;
    const controller = new AbortController();
    let cancelled = false;
    void sessionCache
      .getOrLoad(
        HISTORY_CACHE_KEY,
        HISTORY_CACHE_TTL_MS,
        () =>
          loadCourseHistory(
            (pageNum) => api.getGrades("", "", "", pageNum, 100),
            () => false
          ),
        { force: attempt > 0, signal: controller.signal }
      )
      .then((records) => {
        if (cancelled) return;
        setData(records);
        setRequest("ready");
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return;
        if (isSessionExpiredError(err)) {
          onSessionExpired();
          return;
        }
        setRequest("error");
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [request, attempt, onSessionExpired]);

  const load = useCallback(() => {
    setRequest((prev) => (prev === "idle" ? "loading" : prev));
  }, []);

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
    setRequest("loading");
  }, []);

  return useMemo(() => ({ data, request, load, retry }), [data, request, load, retry]);
}
