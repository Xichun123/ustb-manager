import { useEffect, useMemo, useRef, useState } from "react";
import { ActionIcon, NativeSelect } from "@mantine/core";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type CalendarMonth,
  type TermOption,
} from "../lib/transport";
import { SHARED_CACHE_KEYS, sessionCache } from "../lib/cache";
import { localDate, WEEKDAYS } from "../lib/schedule";
import {
  buildCalendarWeekRows,
  calendarWeekRangeText,
  resolveMonthForTerm,
} from "../lib/academic";
import { Card, EmptyState, ErrorBanner, Skeleton } from "../components/UI";
import { SubHeader } from "../components/SubHeader";
import { Button } from "../components/ui/button";
import { IconChevronLeft, IconChevronRight } from "../components/Icons";

export function CalendarPage({
  onBack: _onBack,
  onSessionExpired,
}: {
  onBack?: () => void;
  onSessionExpired: () => void;
}) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [termCode, setTermCode] = useState("");
  const [currentTermCode, setCurrentTermCode] = useState("");
  const currentMonth = new Date().getMonth() + 1;
  const [month, setMonth] = useState(currentMonth);
  const [cal, setCal] = useState<CalendarMonth | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    const seq = ++requestSeq.current;
    const controller = new AbortController();
    const { signal } = controller;

    setLoading(true);
    setError(null);

    async function load() {
      if (!termCode) {
        const [list, context] = await Promise.all([
          sessionCache.getOrLoad(SHARED_CACHE_KEYS.terms, 5 * 60_000, () => api.getTerms(), {
            signal,
          }),
          sessionCache.getOrLoad(
            SHARED_CACHE_KEYS.todayContext,
            2 * 60_000,
            () => api.getAcademicContext(""),
            { signal }
          ),
        ]);
        if (signal.aborted || seq !== requestSeq.current) return;
        const code =
          context?.teachingTerm?.code || context?.administrativeTerm?.code || list[0]?.code;
        if (!code) throw new Error("暂时无法获取学期，请稍后重试");
        setTerms(list);
        setCurrentTermCode(code);
        setTermCode(code);
        return;
      }

      const result = await api.getCalendarMonth(termCode, month, { signal });
      if (signal.aborted || seq !== requestSeq.current) return;
      setCal(result);
      setLoading(false);
    }

    void load().catch((cause) => {
      if (signal.aborted || seq !== requestSeq.current || isAbortError(cause)) return;
      if (isSessionExpiredError(cause)) {
        onSessionExpired();
        return;
      }
      setError(getErrorMessage(cause, "校历加载失败，请重试"));
      setLoading(false);
    });

    return () => {
      controller.abort();
    };
  }, [termCode, month, attempt, onSessionExpired]);

  const todayISO = localDate(new Date());
  const weekRows = useMemo(() => buildCalendarWeekRows(cal), [cal]);
  const hasWeeks = weekRows.some((row) => row.weekNo != null);
  const weekRangeText = useMemo(() => calendarWeekRangeText(weekRows, cal), [weekRows, cal]);
  const subtitleText = cal ? weekRangeText : loading ? "正在加载校历…" : weekRangeText;

  const awayFromCurrentMonth =
    month !== currentMonth || (currentTermCode !== "" && termCode !== currentTermCode);

  const handleTermChange = (nextCode: string) => {
    setTermCode(nextCode);
    setMonth((prev) => resolveMonthForTerm(nextCode, prev, currentTermCode || undefined));
  };

  const handleJumpTodayMonth = () => {
    if (currentTermCode) setTermCode(currentTermCode);
    setMonth(currentMonth);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <SubHeader
        title="月度校历"
        subtitle={subtitleText}
        right={
          <>
            <NativeSelect
              name="calendarTerm"
              aria-label="选择校历学期"
              size="sm"
              radius="lg"
              value={termCode}
              disabled={terms.length === 0}
              onChange={(e) => handleTermChange(e.currentTarget.value)}
              data={terms.map((t) => ({ value: t.code, label: t.name }))}
              className="w-full min-w-[10.5rem] sm:w-auto"
            />

            <div className="flex flex-1 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:flex-none">
              <ActionIcon
                variant="subtle"
                color="gray"
                size={32}
                radius="md"
                aria-label="上一月"
                disabled={month <= 1}
                onClick={() => setMonth((m) => Math.max(1, m - 1))}
                className="text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] max-sm:size-11 max-sm:min-h-11 max-sm:min-w-11"
              >
                <IconChevronLeft size={15} />
              </ActionIcon>
              <select
                name="calendarMonth"
                aria-label="选择校历月份"
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                className="h-11 flex-1 cursor-pointer appearance-none bg-transparent px-3 text-center text-[13px] font-semibold text-[var(--text-primary)] tabular-nums focus:outline-none sm:h-8"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    {m} 月
                  </option>
                ))}
              </select>
              <ActionIcon
                variant="subtle"
                color="gray"
                size={32}
                radius="md"
                aria-label="下一月"
                disabled={month >= 12}
                onClick={() => setMonth((m) => Math.min(12, m + 1))}
                className="text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] max-sm:size-11 max-sm:min-h-11 max-sm:min-w-11"
              >
                <IconChevronRight size={15} />
              </ActionIcon>
            </div>

            {awayFromCurrentMonth && (
              <Button variant="secondary" size="sm" onClick={handleJumpTodayMonth}>
                本月
              </Button>
            )}
          </>
        }
      />

      {error ? (
        <ErrorBanner message={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : (
        <Card className="overflow-hidden p-0!">
          {loading ? (
            <div role="status" aria-busy="true" className="space-y-3 p-5 sm:p-6">
              <span className="sr-only">正在加载校历…</span>
              <div className="grid grid-cols-7 gap-2">
                {Array.from({ length: 7 }, (_, i) => (
                  <Skeleton key={i} className="h-6 rounded-lg" />
                ))}
              </div>
              {Array.from({ length: 5 }, (_, row) => (
                <div key={row} className="grid grid-cols-7 gap-2">
                  {Array.from({ length: 7 }, (_, col) => (
                    <Skeleton key={col} className="h-14 rounded-xl" />
                  ))}
                </div>
              ))}
            </div>
          ) : weekRows.length === 0 ? (
            <div className="p-6">
              <EmptyState title="所选月份暂无校历数据" detail="可切换学期或月份查看" />
            </div>
          ) : (
            <table
              className="month-grid w-full table-fixed border-collapse text-center text-sm"
              aria-label={weekRangeText}
            >
              <thead>
                <tr className="bg-[var(--bg-subtle)]/55 text-xs text-[var(--text-muted)]">
                  {hasWeeks && (
                    <th scope="col" className="w-12 sm:w-20">
                      周次
                    </th>
                  )}
                  {WEEKDAYS.map((weekday) => (
                    <th key={weekday} scope="col">
                      <span className="hidden sm:inline">{weekday}</span>
                      <span className="sm:hidden">{weekday.slice(1)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {weekRows.map((row, index) => (
                  <tr
                    key={index}
                    className={
                      hasWeeks && row.weekNo == null
                        ? "bg-[var(--bg-subtle)]/35 text-[var(--text-muted)]"
                        : undefined
                    }
                  >
                    {hasWeeks && (
                      <th
                        scope="row"
                        className="bg-[var(--bg-subtle)]/45 text-xs font-medium text-[var(--text-secondary)]"
                      >
                        {row.weekNo == null ? (
                          "—"
                        ) : (
                          <>
                            <span className="hidden sm:inline">第 </span>
                            {row.weekNo} 周
                          </>
                        )}
                      </th>
                    )}
                    {row.days.map((day, weekday) => (
                      <td key={weekday} aria-current={day?.date === todayISO ? "date" : undefined}>
                        {day && <time dateTime={day.date}>{day.day}</time>}
                        {day?.date === todayISO && (
                          <span className="sr-only sm:not-sr-only sm:mt-1 sm:block sm:text-[11px] sm:font-semibold sm:text-[var(--brand-ink)]">
                            今日
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </div>
  );
}
