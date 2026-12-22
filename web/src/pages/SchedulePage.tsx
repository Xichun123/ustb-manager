import { useEffect, useId, useRef, useState } from "react";
import { api, type ScheduleKind, type ScheduleResult, type TermOption } from "../lib/transport";
import { Card, ErrorBanner, useMedia } from "../components/UI";
import { compareCourses, slotsForDay, type DisplayCourse } from "../lib/schedule";
import { ScheduleGrid, WEEKDAYS } from "./ScheduleGrid";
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
  const weekPickerId = useId();
  const weekPickerRef = useRef<HTMLDivElement>(null);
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

  const displayedItems = overlay.data
    ? compareCourses(schedule?.items ?? [], overlay.data.items)
    : (schedule?.items ?? []);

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
    try {
      weekPickerRef.current?.hidePopover?.();
    } catch {
      // ignore if already closed
    }
  };

  return (
    <div className="study-pane">
      <div className="@container min-w-0 space-y-3">
        {/* Compact Unified Toolbar (fits in 1-2 tight rows even on 1440x720 wide-short desktop) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex w-full items-center justify-between gap-2 sm:w-auto">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <h1 className="text-xl font-semibold leading-snug text-[var(--text-primary)]">课程表</h1>
              <div
                role="status"
                className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-secondary)] tabular-nums"
              >
                <span>
                  {schedule
                    ? `${kind === "cart" ? "购物车 " : ""}${schedule.items.length} 条排课`
                    : loading
                      ? "正在加载…"
                      : "选择学期与教学周"}
                </span>
                {unscheduled.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelected(unscheduled)}
                    className="rounded-md border border-[var(--brand-soft-border)] bg-[var(--brand-soft)] px-2 py-0.5 text-xs font-medium text-[var(--brand-ink)] transition-[background-color] duration-150 hover:bg-[var(--brand)] hover:text-white"
                  >
                    {unscheduled.length} 门未排时间
                  </button>
                )}
              </div>
            </div>

            {/* Mobile quick switch moved into Row 1 to save vertical height */}
            <div className="inline-flex shrink-0 gap-1 text-[13px] sm:hidden">
              <button
                type="button"
                aria-pressed={mobileView === "grid"}
                onClick={() => setMobileView("grid")}
                className={`min-h-10 rounded-md px-2 py-1 font-medium ${
                  mobileView === "grid"
                    ? "bg-[var(--bg-segment-active)] font-semibold text-[var(--brand-ink)]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                周视图
              </button>
              <button
                type="button"
                aria-pressed={mobileView === "day"}
                onClick={() => setMobileView("day")}
                className={`min-h-10 rounded-md px-2 py-1 font-medium ${
                  mobileView === "day"
                    ? "bg-[var(--bg-segment-active)] font-semibold text-[var(--brand-ink)]"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                日视图
              </button>
            </div>
          </div>

          {/* Right Controls: Term + Week Stepper */}
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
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
              className="ui-select min-w-0 flex-1 sm:flex-none"
            >
              {terms.map((t) => (
                <option key={t.code} value={`${t.year}-${t.semester}`}>
                  {t.name}
                </option>
              ))}
            </select>

            <div className="flex w-full items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs sm:w-auto dark:bg-[var(--bg-subtle)]">
              <div className="flex flex-1 items-center sm:flex-none">
                <button
                  type="button"
                  aria-label="上一周"
                  disabled={allWeeks || week <= 1}
                  onClick={() => setWeek((w) => Math.max(1, w - 1))}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
                >
                  <IconChevronLeft size={15} />
                </button>
                <button
                  type="button"
                  popoverTarget={weekPickerId}
                  onClick={() => {
                    if (allWeeks) setAllWeeks(false);
                  }}
                  title="点击快速跳转教学周"
                  className={`inline-flex min-h-8 flex-1 items-center justify-center gap-1 rounded-lg px-2.5 font-medium tabular-nums transition-[background-color,color] duration-150 sm:w-[5.5rem] sm:flex-none ${
                    !allWeeks
                      ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span>第 {week} 周</span>
                  <IconChevronDown
                    size={12}
                    className={`shrink-0 opacity-75 transition-transform duration-150 ${
                      weekPickerOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
                <button
                  type="button"
                  aria-label="下一周"
                  disabled={allWeeks || week >= MAX_WEEK}
                  onClick={() => setWeek((w) => Math.min(MAX_WEEK, w + 1))}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-35"
                >
                  <IconChevronRight size={15} />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setAllWeeks(true)}
                className={`min-h-8 shrink-0 rounded-lg px-3 font-medium transition-[background-color,color] duration-150 ${
                  allWeeks
                    ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                整学期
              </button>
            </div>

            {/* Native Top-Layer Week Quick-Jump Popover */}
            <div
              ref={weekPickerRef}
              id={weekPickerId}
              popover="auto"
              aria-label="选择教学周"
              onToggle={(e) => {
                const ev = e.nativeEvent as Event & { newState?: string };
                setWeekPickerOpen(ev.newState === "open");
              }}
              className="ui-popover week-picker w-80"
            >
              <div className="p-3">
                <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">选择教学周</span>
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">1 – {MAX_WEEK} 周</span>
                </div>

                <div className="grid grid-cols-5 gap-1.5">
                  {WEEK_NUMBERS.map((n) => {
                    const isSelected = !allWeeks && week === n;
                    const isTodayWeek = isCurrentTerm && currentWeek === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        aria-label={`跳至第 ${n} 周${isTodayWeek ? "（本周）" : ""}`}
                        onClick={() => selectWeek(n)}
                        className={`relative flex h-9 flex-col items-center justify-center rounded-lg border text-xs tabular-nums transition-[background-color,color,border-color] duration-150 ${
                          isSelected
                            ? "border-transparent bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                            : isTodayWeek
                              ? "border-transparent font-semibold text-[var(--brand-ink)] hover:brightness-95"
                              : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                        }`}
                      >
                        <span>{n}</span>
                        {isTodayWeek && (
                          <span aria-hidden="true" className="mt-0.5 h-1 w-1 rounded-full bg-[var(--brand)]" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {isCurrentTerm && currentWeek != null && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)] tabular-nums">
                      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--brand)]" />
                      本周 · 第 {currentWeek} 周
                    </span>
                    {(allWeeks || week !== currentWeek) && (
                      <button
                        type="button"
                        onClick={() => selectWeek(currentWeek)}
                        className="font-semibold text-[var(--brand-ink)] hover:underline underline-offset-2"
                      >
                        回到本周
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Second Compact Row: Source Segmented Radios + Cart Overlay & Legend + Mobile Day/Week Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
            <fieldset className="grid w-full min-w-0 grid-cols-3 border-b border-[var(--border-subtle)] sm:w-auto">
              <legend className="sr-only">课表类型</legend>
              {(Object.keys(SOURCES) as ScheduleKind[]).map((key) => (
                <label key={key} className="relative">
                  <input
                    type="radio"
                    name="scheduleKind"
                    value={key}
                    checked={kind === key}
                    onChange={() => {
                      setCompare(false);
                      setKind(key);
                    }}
                    className="peer absolute inset-0 h-full w-full cursor-pointer appearance-none border-b-2 border-transparent checked:border-[var(--brand)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--border-focus)]"
                  />
                  <span className="pointer-events-none relative flex min-h-10 items-center justify-center px-2 text-sm font-medium text-[var(--text-secondary)] transition-[color] duration-150 peer-checked:font-semibold peer-checked:text-[var(--brand-ink)] sm:px-3.5">
                    {SOURCES[key]}
                  </span>
                </label>
              ))}
            </fieldset>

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

            {kind !== "personal" && !compare && (
              <p className="text-xs text-[var(--text-muted)]">
                {kind === "recommended" ? "学校推荐排课，供选课参考" : "加入购物车后仍需正式选课"}
              </p>
            )}
          </div>
        </div>

        {compare && !overlay.error && (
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
            <Card className="@container overflow-hidden p-0!">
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
