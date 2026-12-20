import { useState } from "react";
import { slotsForDay, type DisplayCourse } from "../lib/schedule";
import type { ScheduleResult } from "../lib/transport";
import { Badge } from "../components/UI";

export const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

// Curated low-glare academic mineral palette calibrated for BOTH light & dark modes
const COURSE_PALETTE = [
  "border-l-[#133C7A] border-[#133C7A]/18 bg-[#EDF3FC] text-[#0D2B59] dark:border-l-[#63A2FF] dark:border-[#63A2FF]/25 dark:bg-[#172844] dark:text-[#E2EEFF]",
  "border-l-[#0F766E] border-[#0F766E]/18 bg-[#EBF7F6] text-[#0E4A45] dark:border-l-[#2DD4BF] dark:border-[#2DD4BF]/25 dark:bg-[#122D32] dark:text-[#D9FAF5]",
  "border-l-[#9A6408] border-[#9A6408]/20 bg-[#FDF6E7] text-[#5C3A04] dark:border-l-[#F3C252] dark:border-[#F3C252]/25 dark:bg-[#2F2616] dark:text-[#FEF0C7]",
  "border-l-[#3F6212] border-[#3F6212]/18 bg-[#F2F7EB] text-[#28400B] dark:border-l-[#84CC16] dark:border-[#84CC16]/22 dark:bg-[#1D2B19] dark:text-[#E7F8CC]",
  "border-l-[#6D28D9] border-[#6D28D9]/18 bg-[#F3EEFD] text-[#3F1982] dark:border-l-[#A78BFA] dark:border-[#A78BFA]/25 dark:bg-[#241E3B] dark:text-[#EDE9FE]",
  "border-l-[#0369A1] border-[#0369A1]/18 bg-[#ECF6FC] text-[#0B4163] dark:border-l-[#38BDF8] dark:border-[#38BDF8]/25 dark:bg-[#13293D] dark:text-[#E0F2FE]",
];

function colorForCourse(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return COURSE_PALETTE[Math.abs(h) % COURSE_PALETTE.length];
}

function slotStyle(courses: DisplayCourse[]): string {
  const first = courses[0];
  if (!first.origin) {
    return `${colorForCourse(first.courseName)} border-l-[3px]`;
  }
  const hasMixedOrigins = courses.some((c) => c.origin !== first.origin);
  if (hasMixedOrigins) {
    // High-contrast Rose/Crimson alert cue — clearly decoupled from Ginkgo Gold cart items, zero noisy hatch behind multi-line text!
    return "border-l-[3px] border-l-rose-600 border-rose-400/65 bg-[#FFF1F3] text-[#881337] dark:border-l-rose-400 dark:border-rose-400/50 dark:bg-[#2F1620] dark:text-[#FECDD3]";
  }
  if (first.origin === "已选") {
    return `${COURSE_PALETTE[0]} border-l-[3px]`;
  }
  // Cart course: dashed warm Ginkgo Gold border + subtle diagonal hatch
  return "schedule-cart-hatch border-dashed border-[1.5px] border-[#C58A14] bg-[#FEF8EA] text-[#5C3A04] dark:border-[#F3C252]/70 dark:bg-[#292113] dark:text-[#FDE68A]";
}

function originPillClass(origin: DisplayCourse["origin"]) {
  return origin === "已选"
    ? "bg-[#133C7A]/12 text-[#0C2C5E] dark:bg-[#63A2FF]/20 dark:text-[#B8D7FF]"
    : "bg-[#B87A0B]/15 text-[#7C4F04] dark:bg-[#F3C252]/20 dark:text-[#FDE68A]";
}

function todayISOString(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function ScheduleGrid({
  items,
  periods,
  dates,
  mobileView = "grid",
  onSelect,
}: {
  items: DisplayCourse[];
  periods: ScheduleResult["periods"];
  dates: ScheduleResult["dates"];
  mobileView?: "grid" | "day";
  onSelect: (courses: DisplayCourse[]) => void;
}) {
  const todayISO = todayISOString();
  const currentWeekday = new Date().getDay() || 7;
  const [selectedDay, setSelectedDay] = useState(currentWeekday);
  const [showEmptyEvening, setShowEmptyEvening] = useState(false);

  const maxCoursePeriod = items.reduce((m, c) => Math.max(m, c.endPeriod), 0);
  const hasEveningCourse = maxCoursePeriod >= 10;
  const canCollapseEvening = periods.length > 9 && !hasEveningCourse;
  const visiblePeriods =
    canCollapseEvening && !showEmptyEvening ? periods.slice(0, 9) : periods;

  // Mobile Day Agenda View (only rendered when mobile user switches to "按日查看")
  if (mobileView === "day") {
    const daySlots = slotsForDay(items, selectedDay);
    return (
      <div className="p-3 sm:hidden">
        <div className="mb-3 grid grid-cols-7 gap-1">
          {WEEKDAYS.map((day, idx) => {
            const wd = idx + 1;
            const hasClass = items.some((c) => c.weekday === wd);
            const active = selectedDay === wd;
            const dateShort = dates?.[String(wd)]?.slice(8);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedDay(wd)}
                className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl py-1.5 text-xs transition-[background-color,color] duration-150 ${
                  active
                    ? "bg-[var(--brand)] font-semibold text-white"
                    : "bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                }`}
              >
                <span>{day.slice(1)}</span>
                {dateShort && <span className="mt-0.5 tabular-nums opacity-85">{dateShort}</span>}
                <span
                  aria-hidden="true"
                  className={`mt-1 h-1 w-1 rounded-full ${
                    hasClass
                      ? active
                        ? "bg-[#F3C252]"
                        : "bg-[var(--brand)] dark:bg-[#63A2FF]"
                      : "bg-transparent"
                  }`}
                />
              </button>
            );
          })}
        </div>

        {daySlots.length === 0 ? (
          <div className="rounded-xl bg-[var(--bg-subtle)]/75 py-10 text-center text-sm text-[var(--text-muted)]">
            {WEEKDAYS[selectedDay - 1]}暂无定时排课
          </div>
        ) : (
          <div className="space-y-2.5">
            {daySlots.map(({ start, end, courses }) => {
              const startTime = periods[start - 1]?.start;
              const endTime = periods[end - 1]?.end;
              return (
                <button
                  key={start}
                  type="button"
                  onClick={() => onSelect(courses)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left ${slotStyle(courses)}`}
                >
                  <div className="w-16 shrink-0 text-right text-xs tabular-nums opacity-85">
                    <div className="font-semibold">
                      第 {start}–{end} 节
                    </div>
                    {startTime && endTime && (
                      <div className="mt-0.5 opacity-80">
                        {startTime}–{endTime}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {courses.map((c, idx) => (
                      <div key={idx} className={idx > 0 ? "border-t border-current/15 pt-1.5" : ""}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold">{c.courseName}</span>
                          {c.origin && <Badge tone="neutral">{c.origin}</Badge>}
                        </div>
                        <div className="mt-0.5 text-xs opacity-80">
                          {[c.location, c.teacher, c.weekText].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative">
      <div
        className="scroll-fade-x overflow-x-auto"
        role="region"
        aria-label="每周课程表"
        tabIndex={0}
      >
        <div className="grid min-w-[600px] grid-cols-[46px_repeat(7,minmax(0,1fr))] md:min-w-0 lg:grid-cols-[54px_repeat(7,minmax(0,1fr))]">
          {/* Sticky Header Row (Fixed height whether dates shown or not -> zero jump!) */}
          <div className="sticky left-0 z-20 flex h-12 items-center justify-center border-r border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-muted)]">
            节次
          </div>
          {WEEKDAYS.map((day, idx) => {
            const fullDate = dates?.[String(idx + 1)];
            const isToday = fullDate ? fullDate === todayISO : false;
            return (
              <div
                key={day}
                className={`flex h-12 flex-col items-center justify-center border-b border-[var(--border-subtle)] px-1 text-center ${
                  idx > 0 ? "border-l border-l-[var(--border-subtle)]/70" : ""
                } ${
                  isToday
                    ? "bg-[var(--brand-soft)]"
                    : "bg-[var(--bg-subtle)]/75"
                }`}
              >
                <span
                  className={`text-xs font-semibold ${
                    isToday ? "text-[var(--brand-ink)]" : "text-[var(--text-primary)]"
                  }`}
                >
                  {day}
                </span>
                <span
                  className={`mt-0.5 text-xs leading-none tabular-nums ${
                    isToday
                      ? "font-semibold text-[var(--brand-ink)]"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  {fullDate ? fullDate.slice(5) : "\u00A0"}
                </span>
              </div>
            );
          })}

          {/* Sticky Left Period Ruler */}
          <div className="sticky left-0 z-20 grid auto-rows-[54px] border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center tabular-nums">
            {visiblePeriods.map((period) => {
              const isBandBreak = period.number === 4 || period.number === 9;
              return (
                <div
                  key={period.number}
                  className={`flex flex-col items-center justify-center px-1 leading-tight ${
                    isBandBreak
                      ? "border-b-2 border-b-[var(--border-strong)]"
                      : "border-b border-b-[var(--border-subtle)]/70"
                  }`}
                >
                  <strong className="text-xs font-semibold text-[var(--text-primary)]">
                    {period.number}
                  </strong>
                  {period.start && (
                    <span className="mt-0.5 text-[11px] leading-tight text-[var(--text-muted)]">
                      {period.start}
                    </span>
                  )}
                  {period.end && (
                    <span className="text-[11px] leading-tight text-[var(--text-muted)] opacity-85">
                      {period.end}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* 7 Weekday Columns — Clean 1px Hairline Grid (ZERO 91 dashed empty boxes!) */}
          {WEEKDAYS.map((day, i) => {
            const fullDate = dates?.[String(i + 1)];
            const isToday = fullDate ? fullDate === todayISO : false;
            return (
              <div
                key={day}
                className={`relative grid auto-rows-[54px] grid-cols-1 ${
                  i > 0 ? "border-l border-[var(--border-subtle)]" : ""
                } ${isToday ? "bg-[var(--brand-soft)]/35" : ""}`}
              >
                {visiblePeriods.map((period) => {
                  const isBandBreak = period.number === 4 || period.number === 9;
                  return (
                    <div
                      key={period.number}
                      style={{ gridArea: `${period.number} / 1` }}
                      className={
                        isBandBreak
                          ? "border-b-2 border-b-[var(--border-strong)]"
                          : "border-b border-b-[var(--border-subtle)]/60"
                      }
                    />
                  );
                })}

                {slotsForDay(items, i + 1).map(({ start, end, courses }) => {
                  if (start > visiblePeriods.length) return null;
                  const clampedEnd = Math.min(end, visiblePeriods.length);
                  const first = courses[0];
                  const multiple = courses.length > 1;
                  const span = clampedEnd - start + 1;

                  return (
                    <button
                      key={start}
                      type="button"
                      onClick={() => onSelect(courses)}
                      style={{ gridArea: `${start} / 1 / ${clampedEnd + 1} / 2` }}
                      className={`z-10 m-0.5 flex min-w-0 flex-col justify-between overflow-hidden rounded-lg border p-1.5 text-left text-xs leading-snug transition-[filter,transform] duration-150 hover:brightness-[0.96] active:scale-[0.99] dark:hover:brightness-110 ${slotStyle(courses)}`}
                    >
                      {multiple ? (
                        <>
                          <div className="min-w-0 space-y-1">
                            {courses.slice(0, span > 1 ? 2 : 1).map((course, index) => (
                              <span
                                key={index}
                                className={`block w-full ${
                                  index > 0 ? "border-t border-current/15 pt-0.5" : ""
                                }`}
                              >
                                <span className="block truncate font-semibold">
                                  {course.courseName}
                                </span>
                                {span > 1 && (
                                  <span className="block truncate text-[11px] opacity-85">
                                    {course.origin ?? course.weekText}
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                          <span className="mt-0.5 inline-flex w-fit max-w-full items-center truncate rounded bg-black/8 px-1.5 py-0.5 text-[11px] font-semibold dark:bg-white/12">
                            共 {courses.length} 条排课 ›
                          </span>
                        </>
                      ) : (
                        <>
                          <div className="min-w-0">
                            <span
                              className={`${span === 1 ? "block truncate" : "line-clamp-2"} font-semibold leading-[1.28]`}
                            >
                              {first.courseName}
                            </span>
                            {span >= 2 && first.location && (
                              <span className="mt-0.5 block truncate text-[11px] leading-[1.35] opacity-85">
                                {first.location}
                              </span>
                            )}
                            {span >= 2 && first.teacher && (
                              <span className="mt-0.5 block truncate text-[11px] leading-[1.35] opacity-75">
                                {first.teacher}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-1 pt-0.5">
                            <span className="min-w-0 truncate text-[11px] leading-[1.35] opacity-75">
                              {span === 1
                                ? first.location || first.teacher || first.weekText
                                : first.weekText}
                            </span>
                            {first.origin && (
                              <span
                                className={`shrink-0 rounded px-1 py-0.5 text-[11px] font-semibold leading-none ${originPillClass(first.origin)}`}
                              >
                                {first.origin}
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* Collapsible empty evening periods banner (when periods 10-13 have zero classes) */}
      {canCollapseEvening && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 px-3 py-1.5 text-center">
          <button
            type="button"
            onClick={() => setShowEmptyEvening((v) => !v)}
            className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--brand-ink)]"
          >
            {showEmptyEvening
              ? "收起晚间空节次（第 10–13 节）"
              : `晚间第 10–${periods.length} 节无排课 · 展开完整节次`}
          </button>
        </div>
      )}
    </div>
  );
}
