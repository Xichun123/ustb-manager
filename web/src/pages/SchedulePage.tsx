import { useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type ScheduleKind,
  type ScheduleResult,
  type TermOption,
} from "../lib/transport";
import { sessionCache } from "../lib/cache";
import { buildScheduleICS, downloadICS } from "../lib/ics";
import { Button } from "../components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { cn } from "../lib/utils";
import { Card, ErrorBanner, Skeleton } from "../components/UI";
import { OfflineBanner } from "../components/OfflineBanner";
import {
  WEEKDAYS,
  compareCourses,
  mergePeriods,
  resolveScheduleInitialState,
  termLabel,
  type DisplayCourse,
} from "../lib/schedule";
import { ScheduleGrid } from "./ScheduleGrid";
import { ScheduleDetails } from "./ScheduleDetails";
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconRefresh,
} from "../components/Icons";

const MAX_WEEK = 25;
const WEEK_NUMBERS = Array.from({ length: MAX_WEEK }, (_, idx) => idx + 1);
const TERMS_CACHE_KEY = "academic:terms";
const ACADEMIC_CTX_CACHE_KEY = "academic:context:today";
const TERMS_TTL_MS = 5 * 60_000;
const ACADEMIC_CTX_TTL_MS = 2 * 60_000;

const SOURCES = {
  personal: "个人课表",
  recommended: "推荐课表",
  cart: "购物车课表",
} satisfies Record<ScheduleKind, string>;

export interface SchedulePageProps {
  onSessionExpired: () => void;
  initialKind?: ScheduleKind;
  initialOverlaySelected?: boolean;
  navNonce?: number;
}

interface WeekAnchor {
  term: string;
  week: number;
  dates: Record<string, string>;
}

function emptyTitle(kind: ScheduleKind, allWeeks: boolean) {
  const when = allWeeks ? "本学期" : "本周";
  if (kind === "cart") return `教务系统未返回${when}的购物车排课`;
  if (kind === "recommended") return `${when}暂无推荐排课`;
  return allWeeks ? "本学期暂无定时课程" : "当前周暂无定时课程";
}

function ScheduleSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-3 p-4 sm:p-5">
      <span className="sr-only">正在加载课表…</span>
      <div className="grid grid-cols-7 gap-2">
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-9" />
        ))}
      </div>
      <div className="grid grid-cols-7 gap-2">
        {Array.from({ length: 14 }, (_, i) => (
          <Skeleton key={i} className={i % 3 === 0 ? "h-20" : "h-12 opacity-60"} />
        ))}
      </div>
    </div>
  );
}

// Compare only matching terms and weeks, with independent errors and offline status.
// A failed second query must leave the cart available.
function usePersonalOverlay(
  cart: ScheduleResult | null,
  year: string,
  semester: string,
  onSessionExpired: () => void
) {
  const [result, setResult] = useState<{
    cart: ScheduleResult;
    data?: ScheduleResult;
    error?: string;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  const reqSeq = useRef(0);

  useEffect(() => {
    setResult(null);
    if (!cart || cart.term !== `${year}-${semester}`) return;
    const seq = ++reqSeq.current;
    const controller = new AbortController();
    api
      .getSchedule(year, semester, cart.week ?? 0, "personal", { signal: controller.signal })
      .then((data) => {
        if (seq === reqSeq.current) setResult({ cart, data });
      })
      .catch((err) => {
        if (seq !== reqSeq.current || isAbortError(err)) return;
        if (isSessionExpiredError(err)) return onSessionExpired();
        setResult({ cart, error: "已选课暂时无法加载，当前只显示购物车排课。" });
      });
    return () => {
      reqSeq.current++;
      controller.abort();
    };
  }, [cart, year, semester, onSessionExpired, retry]);

  const current = result?.cart === cart ? result : null;
  return {
    data: current?.data ?? null,
    error: current?.error,
    retry: () => setRetry((n) => n + 1),
  };
}

export function SchedulePage({
  onSessionExpired,
  initialKind,
  initialOverlaySelected,
  navNonce,
}: SchedulePageProps) {
  const initial = resolveScheduleInitialState(initialKind, initialOverlaySelected);
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [week, setWeek] = useState<number>(1);
  const [currentWeek, setCurrentWeek] = useState<number | null>(null);
  const [currentTermKey, setCurrentTermKey] = useState("");
  const [allWeeks, setAllWeeks] = useState(false);
  const [weekPickerOpen, setWeekPickerOpen] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleResult | null>(null);
  const [kind, setKind] = useState<ScheduleKind>(initial.kind);
  const [selected, setSelected] = useState<DisplayCourse[]>();
  const [compare, setCompare] = useState(initial.compare);
  const [mobileView, setMobileView] = useState<"grid" | "day">("day");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const weekAnchorRef = useRef<WeekAnchor | null>(null);
  const initSeqRef = useRef(0);
  const scheduleSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Sync cross-page jump props (e.g., from SelectionPage cart overlay button).
  useEffect(() => {
    if (navNonce === undefined) return;
    const next = resolveScheduleInitialState(initialKind, initialOverlaySelected);
    setKind(next.kind);
    setCompare(next.compare);
  }, [navNonce, initialKind, initialOverlaySelected]);

  const canCompare = kind === "cart" && !!schedule?.items.length;
  const overlay = usePersonalOverlay(
    canCompare && compare ? schedule : null,
    year,
    semester,
    onSessionExpired
  );
  const periods = useMemo(() => mergePeriods(schedule, overlay.data), [schedule, overlay.data]);
  const unscheduled = schedule?.unscheduled ?? [];

  const [initRetry, setInitRetry] = useState(0);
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
            TERMS_CACHE_KEY,
            TERMS_TTL_MS,
            () => api.getTerms({ signal: controller.signal }),
            { force, signal: controller.signal }
          ),
          sessionCache.getOrLoad(
            ACADEMIC_CTX_CACHE_KEY,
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
    setExportNotice(null);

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

  const displayedItems = useMemo(() => {
    const items = schedule?.items ?? [];
    return overlay.data ? compareCourses(items, overlay.data.items) : items;
  }, [schedule, overlay.data]);

  const isCurrentTerm = Boolean(currentTermKey && `${year}-${semester}` === currentTermKey);

  useEffect(
    () => setSelected(undefined),
    [kind, compare, week, allWeeks, year, semester, schedule, overlay.data]
  );

  useEffect(() => {
    if (!exportNotice) return;
    const timer = window.setTimeout(() => setExportNotice(null), 4_500);
    return () => window.clearTimeout(timer);
  }, [exportNotice]);

  const selectWeek = (targetWeek: number) => {
    setAllWeeks(false);
    setWeek(targetWeek);
    setWeekPickerOpen(false);
  };

  const handleRefresh = () => {
    setExportNotice(null);
    if (!year || !semester) {
      setInitRetry((n) => n + 1);
      return;
    }
    setRetry((n) => n + 1);
  };

  const handleExportICS = async () => {
    if (exporting || !schedule || !year || !semester) return;
    setExporting(true);
    setExportNotice(null);
    try {
      const termKey = `${year}-${semester}`;
      const selectedTermName =
        terms.find((t) => `${t.year}-${t.semester}` === termKey)?.name ||
        schedule.termLabel ||
        termLabel(termKey);

      let exportCourses = schedule.items;
      let exportPeriods = periods;
      let anchor =
        schedule.week && schedule.dates && Object.keys(schedule.dates).length > 0
          ? { term: termKey, week: schedule.week, dates: schedule.dates }
          : weekAnchorRef.current?.term === termKey
            ? weekAnchorRef.current
            : null;

      // Prefer full-semester timetable when currently viewing a single week.
      if (!allWeeks) {
        try {
          const full = await api.getSchedule(year, semester, 0, "personal");
          if (full.items.length > 0) {
            exportCourses = full.items;
            if (full.periods.length > 0) exportPeriods = mergePeriods(full, null);
          }
        } catch (err) {
          if (isSessionExpiredError(err)) {
            onSessionExpired();
            return;
          }
          // Fall back cleanly to currently displayed courses if full-term fetch fails.
        }
      }

      if (!anchor) {
        try {
          const refWeek = isCurrentTerm && currentWeek ? currentWeek : 1;
          const ref = await api.getSchedule(year, semester, refWeek, "personal");
          if (ref.dates && Object.keys(ref.dates).length > 0) {
            anchor = { term: termKey, week: ref.week ?? refWeek, dates: ref.dates };
            weekAnchorRef.current = anchor;
          }
        } catch (err) {
          if (isSessionExpiredError(err)) {
            onSessionExpired();
            return;
          }
        }
      }

      const ics = buildScheduleICS(exportCourses, {
        termName: selectedTermName,
        termCode: termKey,
        periods: exportPeriods.length > 0 ? exportPeriods : undefined,
        anchorWeek: anchor?.week,
        weekDates: anchor?.dates,
      });

      if (!mountedRef.current) return;

      if (!ics) {
        setExportNotice({ ok: false, text: "当前学期暂无可导出的定时排课或缺少周次日期。" });
        return;
      }

      const eventCount = (ics.match(/BEGIN:VEVENT/g) ?? []).length;
      const uniqueCourses = new Set(
        exportCourses
          .filter((c) => c.weekday >= 1 && c.weekday <= 7 && c.startPeriod > 0)
          .map((c) => c.courseCode || c.courseName)
      ).size;

      downloadICS(`北科课表-${termKey}.ics`, ics);
      setExportNotice({
        ok: true,
        text: `已导出 ${selectedTermName} 课表日历（${uniqueCourses} 门课，共 ${eventCount} 节日程）。`,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (isSessionExpiredError(err)) {
        onSessionExpired();
        return;
      }
      setExportNotice({ ok: false, text: getErrorMessage(err, "课表日历导出失败，请稍后重试") });
    } finally {
      if (mountedRef.current) setExporting(false);
    }
  };

  const awayFromThisWeek =
    isCurrentTerm && currentWeek != null && (week !== currentWeek || allWeeks);

  return (
    <>
      <div className="@container min-w-0 space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <h1>课程表</h1>
            <span role="status" className="text-xs text-muted-foreground">
              {schedule
                ? `${kind === "cart" ? "购物车 " : ""}${schedule.items.length} 条排课`
                : loading
                  ? "正在加载…"
                  : ""}
            </span>
          </div>
          <div className="line-tabs grid grid-cols-2 sm:hidden" role="group" aria-label="显示方式">
            <button
              type="button"
              aria-pressed={mobileView === "grid"}
              onClick={() => setMobileView("grid")}
              className="px-2"
            >
              周视图
            </button>
            <button
              type="button"
              aria-pressed={mobileView === "day"}
              onClick={() => setMobileView("day")}
              className="px-2"
            >
              日视图
            </button>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {unscheduled.length > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setSelected(unscheduled)}>
                {unscheduled.length} 门未排时间
              </Button>
            )}
            <select
              name="scheduleTerm"
              aria-label="选择学期"
              disabled={terms.length === 0}
              value={year && semester ? `${year}-${semester}` : ""}
              onChange={(e) => {
                const found = terms.find((t) => `${t.year}-${t.semester}` === e.target.value);
                if (found) {
                  setYear(found.year);
                  setSemester(found.semester);
                }
              }}
              className="ui-select min-w-0 flex-1 max-[360px]:basis-full sm:flex-none"
            >
              {terms.map((t) => (
                <option key={t.code} value={`${t.year}-${t.semester}`}>
                  {t.name}
                </option>
              ))}
            </select>
            {kind === "personal" && !loading && schedule && schedule.items.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                disabled={exporting}
                onClick={() => void handleExportICS()}
              >
                <IconDownload size={14} />
                {exporting ? "导出中…" : "导出日历"}
              </Button>
            )}
            <Button
              variant="outline"
              size="icon"
              aria-label="刷新课表"
              title="刷新课表"
              disabled={loading}
              onClick={handleRefresh}
            >
              <IconRefresh size={16} className={loading ? "motion-safe:animate-spin" : ""} />
            </Button>
          </div>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <fieldset className="line-tabs grid min-w-0 flex-1 grid-cols-3 @min-[37rem]:flex-none">
            <legend className="sr-only">课表类型</legend>
            {(Object.keys(SOURCES) as ScheduleKind[]).map((key) => (
              <label key={key} className="relative cursor-pointer">
                <input
                  type="radio"
                  name="scheduleKind"
                  value={key}
                  checked={kind === key}
                  onChange={() => {
                    setCompare(false);
                    setKind(key);
                  }}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
                <span className="whitespace-nowrap px-2">{SOURCES[key]}</span>
              </label>
            ))}
          </fieldset>
          <div className="flex w-full items-center gap-1.5 @min-[37rem]:w-auto">
            <div className="flex flex-1 items-center rounded-xl border bg-card p-0.5 shadow-xs">
              <Button
                variant="ghost"
                size="icon"
                aria-label="上一周"
                disabled={allWeeks || week <= 1}
                onClick={() => selectWeek(week - 1)}
              >
                <IconChevronLeft size={17} />
              </Button>
              <Popover open={weekPickerOpen} onOpenChange={setWeekPickerOpen}>
                {/* WKWebView exposes aria-haspopup as a combobox. Keep this disclosure a button. */}
                <PopoverTrigger asChild aria-haspopup={undefined}>
                  <Button
                    variant={allWeeks ? "ghost" : "secondary"}
                    onClick={() => setAllWeeks(false)}
                    className="min-w-20 flex-1 gap-1 px-2 text-xs font-semibold"
                  >
                    第 {week} 周
                    <IconChevronDown
                      size={14}
                      className={cn("transition-transform", weekPickerOpen && "rotate-180")}
                    />
                  </Button>
                </PopoverTrigger>
                <PopoverContent aria-label="选择教学周" className="p-3">
                  <h2 className="mb-3 text-sm font-semibold">选择教学周</h2>
                  <div className="grid grid-cols-5 gap-1.5">
                    {WEEK_NUMBERS.map((n) => {
                      const thisWeek = isCurrentTerm && currentWeek === n;
                      const selectedWeek = !allWeeks && week === n;
                      return (
                        <Button
                          key={n}
                          size="sm"
                          variant={selectedWeek ? "default" : "ghost"}
                          aria-label={`跳至第 ${n} 周${thisWeek ? "（本周）" : ""}`}
                          aria-current={selectedWeek ? "true" : undefined}
                          onClick={() => selectWeek(n)}
                          className={cn(
                            "min-h-10 px-0 text-sm",
                            !selectedWeek &&
                              (thisWeek
                                ? "bg-secondary text-secondary-foreground"
                                : "text-foreground")
                          )}
                        >
                          {n}
                        </Button>
                      );
                    })}
                  </div>
                  {isCurrentTerm && currentWeek != null && (
                    <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
                      本周 · 第 {currentWeek} 周
                      {awayFromThisWeek && (
                        <Button variant="link" size="sm" onClick={() => selectWeek(currentWeek)}>
                          回到本周
                        </Button>
                      )}
                    </div>
                  )}
                </PopoverContent>
              </Popover>
              <Button
                variant="ghost"
                size="icon"
                aria-label="下一周"
                disabled={allWeeks || week >= MAX_WEEK}
                onClick={() => selectWeek(week + 1)}
              >
                <IconChevronRight size={17} />
              </Button>
            </div>
            {awayFromThisWeek && (
              <Button variant="outline" size="sm" onClick={() => selectWeek(currentWeek)}>
                本周
              </Button>
            )}
            <Button
              variant={allWeeks ? "default" : "outline"}
              size="sm"
              aria-pressed={allWeeks}
              onClick={() => setAllWeeks(true)}
            >
              整学期
            </Button>
          </div>
        </div>

        {exportNotice && (
          <div
            role="status"
            className={cn(
              "rounded-xl border px-3.5 py-2.5 text-xs",
              exportNotice.ok
                ? "border-[var(--ok-border)] bg-[var(--ok-soft)] text-[var(--ok-text)]"
                : "border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn-text)]"
            )}
          >
            {exportNotice.text}
          </div>
        )}

        {kind !== "personal" && (
          <div className="flex flex-wrap items-center gap-3">
            {canCompare && (
              <label className="inline-flex min-h-8.5 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] select-none">
                <input
                  type="checkbox"
                  checked={compare}
                  onChange={(event) => setCompare(event.target.checked)}
                  className="size-4 accent-[var(--brand)]"
                />
                <span>同时显示已选课</span>
              </label>
            )}

            {compare && overlay.data && (
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs border border-[var(--brand)] bg-[var(--brand-soft)]" />
                  已选
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs border border-dashed border-[var(--text-muted)] bg-[var(--bg-subtle)]" />
                  购物车
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs border border-[var(--danger-border)] bg-[var(--danger-soft)]" />
                  同格多课
                </span>
              </div>
            )}

            {!compare && (
              <p className="text-xs text-[var(--text-muted)]">
                {kind === "recommended" ? "学校推荐排课，供选课参考" : "加入购物车后仍需正式选课"}
              </p>
            )}
          </div>
        )}

        {canCompare && compare && !overlay.error && (
          <div role="status" className="text-xs text-[var(--text-secondary)]">
            {!overlay.data
              ? "正在加载已选课…"
              : overlay.data.offline
                ? "已选课来自上次保存的个人课表。"
                : overlay.data.items.length
                  ? `已选课有 ${overlay.data.items.length} 条排课，点开同格多课可核对周次是否重叠。`
                  : "所选时段暂无已选课。"}
          </div>
        )}

        {overlay.error && <ErrorBanner message={overlay.error} onRetry={overlay.retry} />}
        {error && <ErrorBanner message={error} onRetry={handleRefresh} />}
        {schedule?.offline && (
          <OfflineBanner
            message={`正在显示离线缓存的${SOURCES[kind]}，排课可能已变化。`}
            retryLabel="重新加载"
            loading={loading}
            onRetry={() => setRetry((n) => n + 1)}
          />
        )}

        <div className="min-w-0 space-y-3">
          {!error && (
            <Card className="@container overflow-clip p-0!">
              {loading ? (
                <ScheduleSkeleton />
              ) : !schedule || schedule.items.length === 0 ? (
                <div
                  role="status"
                  className="p-6 py-12 text-center text-sm text-[var(--text-secondary)]"
                >
                  <p>{emptyTitle(kind, allWeeks)}</p>
                  {!allWeeks && (
                    <button
                      type="button"
                      onClick={() => setAllWeeks(true)}
                      className="mt-2.5 inline-flex min-h-9 items-center rounded-xl border border-[var(--brand-soft-border)] bg-[var(--brand-soft)] px-4 text-xs font-semibold text-[var(--brand-ink)]"
                    >
                      查看整学期
                    </button>
                  )}
                </div>
              ) : (
                <ScheduleGrid
                  items={displayedItems}
                  periods={periods}
                  dates={schedule.dates}
                  mobileView={mobileView}
                  personalWeek={
                    kind === "personal" && isCurrentTerm && week === currentWeek && !allWeeks
                  }
                  onSelect={setSelected}
                />
              )}
            </Card>
          )}

          {!loading && unscheduled.length > 0 && (
            <Card>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                本学期未排时间地点的课程
              </h2>
              <ul className="mt-2 divide-y divide-[var(--border-subtle)]">
                {unscheduled.map((course) => (
                  <li key={course.courseId + course.weekText}>
                    <button
                      type="button"
                      onClick={() => setSelected([course])}
                      className="group flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm transition-[color] duration-150 hover:text-[var(--brand-ink)]"
                    >
                      <span className="min-w-0 break-words font-medium">{course.courseName}</span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums">
                        <span>{course.weekText || "周次待定"}</span>
                        <IconChevronRight size={14} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
      {selected && (
        <ScheduleDetails
          courses={selected}
          source={selected[0].origin ? "课程对照" : SOURCES[kind]}
          periods={periods}
          day={WEEKDAYS[selected[0].weekday - 1]}
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}
