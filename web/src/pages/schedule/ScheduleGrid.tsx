import { useMemo, useState } from "react";
import { WeekStrip } from "../../components/WeekStrip";
import { useClock } from "../../lib/useClock";
import {
  WEEKDAYS,
  courseTiming,
  courseTone,
  filterScheduledCourses,
  localDate,
  slotsByWeekday,
  type DisplayCourse,
} from "../../lib/schedule";
import type { ScheduleResult } from "../../lib/transport";
import { Badge, useMedia } from "../../components/UI";

function slotStyle(courses: DisplayCourse[]): string {
  const first = courses[0];
  if (!first.origin) {
    return "border-transparent bg-[var(--course-bg)] text-[var(--course-ink)]";
  }
  const hasMixedOrigins = courses.some((c) => c.origin !== first.origin);
  if (hasMixedOrigins) {
    return "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-text)]";
  }
  if (first.origin === "已选") {
    return "border-transparent bg-secondary text-secondary-foreground";
  }
  // Cart course: uniform dashed border without any one-sided stripe
  return "border-dashed border-[var(--text-muted)] bg-[var(--bg-subtle)] text-[var(--text-primary)]";
}

export function ScheduleGrid({
  items,
  periods,
  dates,
  mobileView = "grid",
  personalWeek,
  onSelect,
}: {
  items: DisplayCourse[];
  periods: ScheduleResult["periods"];
  dates: ScheduleResult["dates"];
  mobileView?: "grid" | "day";
  personalWeek: boolean;
  onSelect: (courses: DisplayCourse[]) => void;
}) {
  // Only run minute-level clock updates for the active personal teaching week.
  const now = useClock(personalWeek);
  const todayISO = localDate(now);
  const currentWeekday = now.getDay() || 7;
  const [selectedDay, setSelectedDay] = useState(currentWeekday);
  const [showEmptyEvening, setShowEmptyEvening] = useState(false);

  const scheduledItems = useMemo(() => filterScheduledCourses(items), [items]);
  const weeklySlots = useMemo(() => slotsByWeekday(scheduledItems), [scheduledItems]);

  const maxCoursePeriod = useMemo(
    () => scheduledItems.reduce((m, c) => Math.max(m, c.endPeriod), 0),
    [scheduledItems]
  );
  const hasEveningCourse = maxCoursePeriod >= 10;
  const canCollapseEvening = periods.length > 9 && !hasEveningCourse;
  const visiblePeriods = canCollapseEvening && !showEmptyEvening ? periods.slice(0, 9) : periods;
  const showDay = useMedia("(width < 40rem)") && mobileView === "day";
  const daySlots = showDay ? weeklySlots[selectedDay - 1] ?? [] : [];

  if (showDay) {
    const selectedDate = dates?.[String(selectedDay)];
    const isToday =
      personalWeek && selectedDay === currentWeekday && (!selectedDate || selectedDate === todayISO);
    const upcoming =
      isToday &&
      scheduledItems
        .filter((course) => course.weekday === selectedDay)
        .sort((a, b) => a.startPeriod - b.startPeriod)
        .find((course) => !courseTiming(course, periods, now).finished);
    return (
      <div className="p-3">
        <div className="mb-4">
          <WeekStrip day={selectedDay} onChange={setSelectedDay} dates={dates} items={scheduledItems} />
        </div>

        {daySlots.length === 0 ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 py-10 text-center text-sm text-[var(--text-muted)]">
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
                  data-course={courseTone(courses[0])}
                  type="button"
                  onClick={() => onSelect(courses)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left ${slotStyle(courses)}`}
                >
                  <div className="w-[5.75rem] shrink-0 text-left text-xs tabular-nums">
                    <div className="font-semibold">
                      第 {start === end ? start : `${start}–${end}`} 节
                    </div>
                    {startTime && endTime && (
                      <div className="mt-0.5 whitespace-nowrap text-xs">
                        {startTime}–{endTime}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {courses.map((c, idx) => {
                      const status = isToday ? courseTiming(c, periods, now) : null;
                      return (
                        <div key={idx} className={idx > 0 ? "border-t border-current/15 pt-1.5" : ""}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold">{c.courseName}</span>
                            {c.origin && <Badge tone="neutral">{c.origin}</Badge>}
                            {status?.ongoing && (
                              <Badge tone="emerald">
                                上课中{status.untilEnd > 0 ? ` · 剩 ${status.untilEnd} 分` : ""}
                              </Badge>
                            )}
                            {upcoming === c && status && status.remaining > 0 && (
                              <Badge tone="brand">下一节</Badge>
                            )}
                          </div>
                          <div className="mt-1 text-xs">
                            {[c.location, c.teacher, c.weekText].filter(Boolean).join(" · ")}
                          </div>
                          {status?.ongoing && status.duration > 0 && (
                            <span
                              aria-hidden="true"
                              className="mt-2 block h-1 w-full overflow-hidden rounded-full bg-current/15"
                            >
                              <span
                                className="block h-full rounded-full bg-emerald-600 dark:bg-emerald-400 motion-safe:transition-[width] motion-safe:duration-200"
                                style={{ width: `${status.progress}%` }}
                              />
                            </span>
                          )}
                        </div>
                      );
                    })}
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
      <div role="region" aria-label="每周课程表">
        <div className="week-grid grid grid-cols-[2rem_repeat(7,minmax(0,1fr))] sm:grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
          <div className="sticky top-0 z-20 flex h-12 items-center justify-center border-r border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-xs font-medium text-[var(--text-muted)]">
            节次
          </div>
          {WEEKDAYS.map((day, idx) => {
            const fullDate = dates?.[String(idx + 1)];
            const isToday = fullDate ? fullDate === todayISO : false;
            return (
              <div
                key={day}
                className={`sticky top-0 z-20 flex h-12 flex-col items-center justify-center border-b border-[var(--border-subtle)] px-1 text-center ${
                  idx > 0 ? "border-l border-l-[var(--border-subtle)]/70" : ""
                } ${isToday ? "bg-[var(--brand-soft)]" : "bg-muted"}`}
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
                    isToday ? "font-semibold text-[var(--brand-ink)]" : "text-[var(--text-muted)]"
                  }`}
                >
                  {fullDate ? (
                    <>
                      <span className="hidden sm:inline">{fullDate.slice(5, 8)}</span>
                      {fullDate.slice(8)}
                    </>
                  ) : (
                    "\u00A0"
                  )}
                </span>
              </div>
            );
          })}

          <div className="schedule-row-track grid auto-rows-[56px] border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center tabular-nums">
            {visiblePeriods.map((period) => {
              const isBandBreak = period.number === 4 || period.number === 9;
              return (
                <div
                  key={period.number}
                  className={`flex flex-col items-center justify-center gap-0.5 overflow-hidden py-0.5 leading-none ${
                    isBandBreak
                      ? "border-b-2 border-b-[var(--border-strong)]"
                      : "border-b border-b-[var(--border-subtle)]/70"
                  }`}
                >
                  <strong className="text-xs leading-none font-semibold text-[var(--text-primary)]">
                    {period.number}
                  </strong>
                  {period.start && (
                    <span className="hidden text-[11px] leading-none text-muted-foreground sm:block">
                      {period.start}
                    </span>
                  )}
                  {period.end && (
                    <span className="hidden text-[11px] leading-none text-muted-foreground sm:block">
                      {period.end}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {WEEKDAYS.map((day, i) => {
            const fullDate = dates?.[String(i + 1)];
            const isToday = fullDate ? fullDate === todayISO : false;
            const isActivePersonalToday =
              personalWeek &&
              i + 1 === currentWeekday &&
              (!fullDate || fullDate === todayISO);
            const daySlotsForCol = weeklySlots[i] ?? [];
            return (
              <div
                key={day}
                className={`schedule-row-track relative grid min-w-0 auto-rows-[56px] grid-cols-1 ${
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

                {daySlotsForCol.map(({ start, end, courses }) => {
                  if (start > visiblePeriods.length) return null;
                  const clampedEnd = Math.min(end, visiblePeriods.length);
                  const first = courses[0];
                  const multiple = courses.length > 1;
                  const span = clampedEnd - start + 1;
                  const isOngoing =
                    isActivePersonalToday &&
                    courses.some((course) => courseTiming(course, periods, now).ongoing);

                  return (
                    <button
                      key={start}
                      data-course={courseTone(first)}
                      data-periods={span}
                      data-origin={first.origin}
                      data-multiple={multiple || undefined}
                      data-ongoing={isOngoing || undefined}
                      aria-label={[
                        ...courses.map((c) =>
                          [c.courseName, c.location, c.teacher, c.origin].filter(Boolean).join(" ")
                        ),
                        isOngoing ? "正在上课" : "",
                        multiple ? `共 ${courses.length} 条排课` : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      type="button"
                      onClick={() => onSelect(courses)}
                      style={{ gridArea: `${start} / 1 / ${clampedEnd + 1} / 2` }}
                      className={`course-slot z-10 m-0.5 flex min-w-0 flex-col justify-between gap-1 overflow-hidden rounded-lg border p-1.5 text-left text-xs leading-snug transition-[filter] hover:brightness-95 dark:hover:brightness-110 @min-[52rem]:p-2 ${slotStyle(courses)} ${
                        isOngoing ? "ring-2 ring-[var(--brand)] ring-inset" : ""
                      }`}
                    >
                      <span className="block w-full min-w-0">
                        <strong
                          className={
                            span === 1
                              ? "line-clamp-1"
                              : "line-clamp-2 text-balance @min-[52rem]:text-sm @min-[52rem]:leading-tight"
                          }
                        >
                          {first.courseName}
                        </strong>
                        {multiple && span > 1 && (
                          <span className="mt-1 block truncate border-t border-current/20 pt-1 font-semibold">
                            {courses[1].courseName}
                          </span>
                        )}
                      </span>
                      {multiple ? (
                        <span className="block w-full truncate font-semibold">
                          <span className="hidden @min-[32rem]:inline">共 </span>
                          {courses.length} 条
                          <span className="hidden @min-[48rem]:inline">排课</span>
                        </span>
                      ) : (
                        <span className="block w-full min-w-0">
                          {span > 1 && first.origin && (
                            <span className="block font-semibold">{first.origin}</span>
                          )}
                          <span
                            className={`slot-location ${span === 1 ? "block truncate" : "line-clamp-2"}`}
                          >
                            {first.location || first.teacher || first.weekText}
                          </span>
                          {span > 1 && !first.origin && first.location && first.teacher && (
                            <span className="hidden truncate @min-[52rem]:block">
                              {first.teacher}
                            </span>
                          )}
                          {isOngoing && span > 1 && (
                            <span className="hidden truncate font-semibold text-[var(--brand-ink)] @min-[44rem]:block">
                              上课中
                            </span>
                          )}
                        </span>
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
              ? `收起晚间空节次（第 10–${periods.length} 节）`
              : `晚间第 10–${periods.length} 节无排课 · 展开完整节次`}
          </button>
        </div>
      )}
    </div>
  );
}
