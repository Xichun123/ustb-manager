import { useEffect, useRef, useState } from "react";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type ScheduleKind,
  type ScheduleResult,
  type TermOption,
} from "../../lib/transport";
import { SHARED_CACHE_KEYS, sessionCache } from "../../lib/cache";

const TERMS_TTL_MS = 5 * 60_000;
const ACADEMIC_CTX_TTL_MS = 2 * 60_000;

export interface WeekAnchor {
  term: string;
  week: number;
  dates: Record<string, string>;
}

// Resolves the teaching term and week, then loads the requested timetable for it.
export function useScheduleData(kind: ScheduleKind, onSessionExpired: () => void) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [week, setWeek] = useState<number>(1);
  const [currentWeek, setCurrentWeek] = useState<number | null>(null);
  const [currentTermKey, setCurrentTermKey] = useState("");
  const [allWeeks, setAllWeeks] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [initRetry, setInitRetry] = useState(0);
  const weekAnchorRef = useRef<WeekAnchor | null>(null);
  const initSeqRef = useRef(0);
  const scheduleSeqRef = useRef(0);

  useEffect(() => {
    const seq = ++initSeqRef.current;
    const controller = new AbortController();
    const force = initRetry > 0;
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const [termList, ac] = await Promise.all([
          sessionCache.getOrLoad(
            SHARED_CACHE_KEYS.terms,
            TERMS_TTL_MS,
            () => api.getTerms({ signal: controller.signal }),
            { force, signal: controller.signal }
          ),
          sessionCache.getOrLoad(
            SHARED_CACHE_KEYS.todayContext,
            ACADEMIC_CTX_TTL_MS,
            () => api.getAcademicContext("", { signal: controller.signal }),
            { force, signal: controller.signal }
          ),
        ]);
        if (seq !== initSeqRef.current) return;
        setTerms(termList);
        const preferred = ac?.teachingTerm?.year ? ac.teachingTerm : ac?.administrativeTerm;
        const resolvedYear = preferred?.year || termList[0]?.year || "";
        const resolvedSemester = preferred?.semester || termList[0]?.semester || "";
        if (!resolvedYear || !resolvedSemester) throw new Error("暂时无法获取学期，请重试");
        setYear(resolvedYear);
        setSemester(resolvedSemester);
        if (ac.week && ac.week > 0) {
          setWeek(ac.week);
          setCurrentWeek(ac.week);
          setCurrentTermKey(`${resolvedYear}-${resolvedSemester}`);
        }
      } catch (e: unknown) {
        if (seq !== initSeqRef.current || isAbortError(e)) return;
        if (isSessionExpiredError(e)) {
          onSessionExpired();
          return;
        }
        setError(getErrorMessage(e, "暂时无法获取学期，请重试"));
        setLoading(false);
      }
    })();

    return () => {
      initSeqRef.current++;
      controller.abort();
    };
  }, [onSessionExpired, initRetry]);

  useEffect(() => {
    if (!year || !semester) return;
    const seq = ++scheduleSeqRef.current;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setSchedule(null);

    api
      .getSchedule(year, semester, allWeeks ? 0 : week, kind, { signal: controller.signal })
      .then((res) => {
        if (seq !== scheduleSeqRef.current) return;
        setSchedule(res);
        if (res.week && res.dates && Object.keys(res.dates).length > 0) {
          weekAnchorRef.current = {
            term: `${year}-${semester}`,
            week: res.week,
            dates: res.dates,
          };
        }
      })
      .catch((err) => {
        if (seq !== scheduleSeqRef.current || isAbortError(err)) return;
        if (isSessionExpiredError(err)) return onSessionExpired();
        setError(getErrorMessage(err, "课表加载失败，请重试"));
      })
      .finally(() => {
        if (seq === scheduleSeqRef.current) setLoading(false);
      });

    return () => {
      scheduleSeqRef.current++;
      controller.abort();
    };
  }, [year, semester, week, allWeeks, kind, onSessionExpired, retry]);

  const termKey = year && semester ? `${year}-${semester}` : "";

  return {
    terms,
    year,
    semester,
    termKey,
    week,
    currentWeek,
    isCurrentTerm: Boolean(currentTermKey && `${year}-${semester}` === currentTermKey),
    allWeeks,
    schedule,
    loading,
    error,
    weekAnchorRef,
    // Changes whenever a new timetable request starts.
    requestKey: `${termKey}|${week}|${allWeeks}|${kind}|${retry}`,
    setAllWeeks,
    selectTerm(code: string) {
      const found = terms.find((t) => `${t.year}-${t.semester}` === code);
      if (found) {
        setYear(found.year);
        setSemester(found.semester);
      }
    },
    selectWeek(targetWeek: number) {
      setAllWeeks(false);
      setWeek(targetWeek);
    },
    reload: () => setRetry((n) => n + 1),
    // Retries term resolution when it never succeeded, otherwise reloads the timetable.
    refresh() {
      if (!year || !semester) {
        setInitRetry((n) => n + 1);
        return;
      }
      setRetry((n) => n + 1);
    },
  };
}
