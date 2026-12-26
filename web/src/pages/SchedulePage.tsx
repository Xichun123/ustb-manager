import { useEffect, useMemo, useState } from "react";
import { api, type ScheduleKind, type ScheduleResult, type TermOption } from "../lib/transport";
import { Button } from "../components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { cn } from "../lib/utils";
import { Card, ErrorBanner, useMedia } from "../components/UI";
import { WEEKDAYS, compareCourses, slotsForDay, type DisplayCourse } from "../lib/schedule";
import { ScheduleGrid } from "./ScheduleGrid";
import { ScheduleDetails } from "./ScheduleDetails";
import { IconChevronDown, IconChevronLeft, IconChevronRight, IconWifiOff } from "../components/Icons";

const MAX_WEEK = 25;
const WEEK_NUMBERS = Array.from({ length: MAX_WEEK }, (_, idx) => idx + 1);

const SOURCES = {
  personal: "个人课表",
  recommended: "推荐课表",
  cart: "购物车课表",
} satisfies Record<ScheduleKind, string>;

function emptyTitle(kind: ScheduleKind, allWeeks: boolean) {
  const when = allWeeks ? "本学期" : "本周";
  if (kind === "cart") return `教务系统未返回${when}的购物车排课`;
  if (kind === "recommended") return `${when}暂无推荐排课`;
  return allWeeks ? "本学期暂无定时课程" : "当前周暂无定时课程";
}

function timetable(schedule: ScheduleResult | null, personal: ScheduleResult | null) {
  const byNumber = new Map(
    [...(personal?.periods ?? []), ...(schedule?.periods ?? [])].map((p) => [p.number, p])
  );
  const last = Math.max(
    0,
    ...byNumber.keys(),
    ...(schedule?.items ?? []).map((c) => c.endPeriod),
    ...(personal?.items ?? []).map((c) => c.endPeriod)
  );
  return Array.from(
    { length: last },
    (_, index) => byNumber.get(index + 1) ?? { number: index + 1, start: "", end: "" }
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
  useEffect(() => {
    setResult(null);
    if (!cart || cart.term !== `${year}-${semester}`) return;
    let active = true;
    api
      .getSchedule(year, semester, cart.week ?? 0, "personal")
      .then((data) => {
        if (active) setResult({ cart, data });
      })
      .catch((err) => {
        if (!active) return;
        if (err?.isSessionExpired) return onSessionExpired();
        setResult({ cart, error: "已选课暂时无法加载，当前只显示购物车排课。" });
      });
    return () => {
      active = false;
    };
  }, [cart, year, semester, onSessionExpired, retry]);
  const current = result?.cart === cart ? result : null;
  return {
    data: current?.data ?? null,
    error: current?.error,
    retry: () => setRetry((n) => n + 1),
  };
}

export function SchedulePage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [week, setWeek] = useState<number>(1);
  const [currentWeek, setCurrentWeek] = useState<number | null>(null);
  const [currentTermKey, setCurrentTermKey] = useState("");
  const [allWeeks, setAllWeeks] = useState(false);
  const [weekPickerOpen, setWeekPickerOpen] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleResult | null>(null);
  const [kind, setKind] = useState<ScheduleKind>("personal");
  const wide = useMedia("(min-width: 64rem)");
  const [picked, setSelected] = useState<DisplayCourse[] | null | undefined>();
  const [compare, setCompare] = useState(false);
  const [mobileView, setMobileView] = useState<"grid" | "day">("day");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const canCompare = kind === "cart" && !!schedule?.items.length;
  const overlay = usePersonalOverlay(
    canCompare && compare ? schedule : null,
    year,
    semester,
    onSessionExpired
  );
  const periods = timetable(schedule, overlay.data);
  const unscheduled = schedule?.unscheduled ?? [];

  const [initRetry, setInitRetry] = useState(0);
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [termList, ac] = await Promise.all([api.getTerms(), api.getAcademicContext()]);
        if (!mounted) return;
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
          if (resolvedYear && resolvedSemester) {
            setCurrentTermKey(`${resolvedYear}-${resolvedSemester}`);
          }
        }
      } catch (e: unknown) {
        if (!mounted) return;
        const err = e as { isSessionExpired?: boolean; message?: string };
        if (err?.isSessionExpired) {
          onSessionExpired();
          return;
        }
        setError(err?.message ?? String(e));
        setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [onSessionExpired, initRetry]);

  useEffect(() => {
    if (!year || !semester) return;
    let active = true;
    setLoading(true);
    setError(null);
    setSchedule(null);
    api
      .getSchedule(year, semester, allWeeks ? 0 : week, kind)
      .then((res) => {
        if (active) setSchedule(res);
      })
      .catch((err) => {
        if (!active) return;
        if (err?.isSessionExpired) return onSessionExpired();
        setError(err?.message ?? String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [year, semester, week, allWeeks, kind, onSessionExpired, retry]);

  const displayedItems = useMemo(() => {
    const items = schedule?.items ?? [];
    return overlay.data ? compareCourses(items, overlay.data.items) : items;
  }, [schedule, overlay.data]);

  const isCurrentTerm = Boolean(currentTermKey && `${year}-${semester}` === currentTermKey);

  useEffect(() => setSelected(undefined), [kind, compare, week, allWeeks, year, semester, schedule, overlay.data]);

  // Preview the nearest occupied slot on desktop without opening a modal on mobile.
  function previewSlot() {
    if (!wide || loading || error || !schedule) return;
    const now = new Date();
    const today = !allWeeks && isCurrentTerm && week === currentWeek ? now.getDay() || 7 : 0;
    const clock = now.toTimeString().slice(0, 5);
    const slots = WEEKDAYS.flatMap((_, index) => slotsForDay(displayedItems, index + 1));
    const next = slots.find(({ courses, end }) => {
      const day = courses[0].weekday;
      return day > today || (day === today && periods[end - 1]?.end > clock);
    });
    return (next ?? slots[0])?.courses;
  }
  const selected = picked === undefined ? previewSlot() : picked;

  const selectWeek = (targetWeek: number) => {
    setAllWeeks(false);
    setWeek(targetWeek);
    setWeekPickerOpen(false);
  };

  const awayFromThisWeek = isCurrentTerm && currentWeek != null && (week !== currentWeek || allWeeks);

  return (
    <div className="study-pane">
      <div className="@container min-w-0 space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <h1>课程表</h1>
            <span role="status" className="text-xs text-muted-foreground">
              {schedule ? `${kind === "cart" ? "购物车 " : ""}${schedule.items.length} 条排课` : loading ? "正在加载…" : ""}
            </span>
          </div>
          <div className="line-tabs grid grid-cols-2 sm:hidden" role="group" aria-label="显示方式">
            <button type="button" aria-pressed={mobileView === "grid"} onClick={() => setMobileView("grid")} className="px-2">周视图</button>
            <button type="button" aria-pressed={mobileView === "day"} onClick={() => setMobileView("day")} className="px-2">日视图</button>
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
              value={`${year}-${semester}`}
              onChange={(e) => {
                const found = terms.find((t) => `${t.year}-${t.semester}` === e.target.value);
                if (found) {
                  setYear(found.year);
                  setSemester(found.semester);
                }
              }}
              className="ui-select min-w-0 flex-1 max-[360px]:basis-full sm:flex-none"
            >
              {terms.map((t) => <option key={t.code} value={`${t.year}-${t.semester}`}>{t.name}</option>)}
            </select>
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
              <Button variant="ghost" size="icon" aria-label="上一周" disabled={allWeeks || week <= 1} onClick={() => selectWeek(week - 1)}>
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
                    <IconChevronDown size={14} className={cn("transition-transform", weekPickerOpen && "rotate-180")} />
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
                          className={cn("min-h-10 px-0 text-sm", !selectedWeek && (thisWeek ? "bg-secondary text-secondary-foreground" : "text-foreground"))}
                        >
                          {n}
                        </Button>
                      );
                    })}
                  </div>
                  {isCurrentTerm && currentWeek != null && (
                    <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
                      本周 · 第 {currentWeek} 周
                      {awayFromThisWeek && <Button variant="link" size="sm" onClick={() => selectWeek(currentWeek)}>回到本周</Button>}
                    </div>
                  )}
                </PopoverContent>
              </Popover>
              <Button variant="ghost" size="icon" aria-label="下一周" disabled={allWeeks || week >= MAX_WEEK} onClick={() => selectWeek(week + 1)}>
                <IconChevronRight size={17} />
              </Button>
            </div>
            {awayFromThisWeek && <Button variant="outline" size="sm" onClick={() => selectWeek(currentWeek)}>本周</Button>}
            <Button variant={allWeeks ? "default" : "outline"} size="sm" aria-pressed={allWeeks} onClick={() => setAllWeeks(true)}>整学期</Button>
          </div>
        </div>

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
                  <span className="h-2.5 w-2.5 rounded-xs border border-[var(--danger-text)] bg-[var(--danger-soft)]" />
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
        {error && (
          <ErrorBanner message={error} onRetry={() => (year ? setRetry : setInitRetry)((n) => n + 1)} />
        )}
        {schedule?.offline && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--warn-border)] bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs text-[var(--warn-text)]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <IconWifiOff size={15} className="shrink-0" />
              <span>正在显示离线缓存的{SOURCES[kind]}，排课可能已变化。</span>
            </div>
            <button
              type="button"
              className="min-h-8 shrink-0 rounded-lg border border-[var(--warn-border)] bg-[var(--bg-surface)]/80 px-2.5 font-medium text-[var(--warn-text)] transition-[background-color] duration-150 hover:bg-[var(--bg-surface)]"
              onClick={() => setRetry((n) => n + 1)}
            >
              重新加载
            </button>
          </div>
        )}

        <div className="min-w-0 space-y-3">
          {!error && (
            <Card className="@container overflow-clip p-0!">
              {loading ? (
                <div className="py-14 text-center text-sm text-[var(--text-muted)]">正在加载课表…</div>
              ) : !schedule || schedule.items.length === 0 ? (
                <div role="status" className="p-6 py-12 text-center text-sm text-[var(--text-secondary)]">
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
                  active={selected}
                  items={displayedItems}
                  periods={periods}
                  dates={schedule.dates}
                  mobileView={mobileView}
                  personalWeek={kind === "personal" && isCurrentTerm && week === currentWeek && !allWeeks}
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
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
