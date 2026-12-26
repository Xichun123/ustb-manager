import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type GradePage,
  type GradeSummary,
  type TermOption,
} from "../../lib/transport";
import { SHARED_CACHE_KEYS, sessionCache } from "../../lib/cache";

const PAGE_SIZE = 100;

interface GradesQuery {
  termCode: string;
  keyword: string;
  pageNumber: number;
  onSessionExpired: () => void;
  // Must be stable; runs every time a new grades request starts.
  onRequestStart: () => void;
}

// Loads the term list, the credit summary and one page of grades for the active filters.
export function useGradesQuery({
  termCode,
  keyword,
  pageNumber,
  onSessionExpired,
  onRequestStart,
}: GradesQuery) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [summary, setSummary] = useState<GradeSummary | null>(null);
  const [page, setPage] = useState<GradePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    void sessionCache
      .getOrLoad(SHARED_CACHE_KEYS.terms, 5 * 60_000, () => api.getTerms(), { signal })
      .then((list) => {
        if (!signal.aborted) setTerms(list);
      })
      .catch((cause) => {
        if (signal.aborted || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) onSessionExpired();
      });

    void api
      .getGradeSummary({ signal })
      .then((res) => {
        if (!signal.aborted) setSummary(res);
      })
      .catch((cause) => {
        if (signal.aborted || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) onSessionExpired();
      });

    return () => {
      controller.abort();
    };
  }, [onSessionExpired, retryCount]);

  const selectedTerm = useMemo(
    () => terms.find((option) => option.code === termCode),
    [terms, termCode]
  );

  const requestSeq = useRef(0);
  const loadGrades = useCallback(
    (signal: AbortSignal) => {
      const id = ++requestSeq.current;
      setLoading(true);
      setError(null);
      return api
        .getGrades(
          selectedTerm?.year ?? "",
          selectedTerm?.semester ?? "",
          keyword.trim(),
          pageNumber,
          PAGE_SIZE,
          { signal }
        )
        .then((res) => {
          if (!signal.aborted && id === requestSeq.current) setPage(res);
        })
        .catch((cause) => {
          if (signal.aborted || id !== requestSeq.current || isAbortError(cause)) return;
          if (isSessionExpiredError(cause)) {
            onSessionExpired();
            return;
          }
          setError(getErrorMessage(cause, "成绩加载失败，请重试"));
        })
        .finally(() => {
          if (!signal.aborted && id === requestSeq.current) setLoading(false);
        });
    },
    [selectedTerm, keyword, pageNumber, onSessionExpired]
  );

  useEffect(() => {
    const controller = new AbortController();
    onRequestStart();
    void loadGrades(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadGrades, onRequestStart, retryCount]);

  return {
    terms,
    summary,
    page,
    loading,
    error,
    totalPages: page?.pageSize ? Math.ceil(page.total / page.pageSize) : 1,
    retry: () => setRetryCount((n) => n + 1),
  };
}
