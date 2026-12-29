import { useMemo, useState } from "react";
import { IconChevronDown } from "../../components/Icons";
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
import { Badge, ProgressBar, useMedia } from "../../components/UI";
import { cn } from "../../lib/utils";

function slotStyle(courses: DisplayCourse[]): { box: string; barColor: string | null } {
  const first = courses[0];
  if (!first.origin) {
    return {
      box: "border-transparent bg-[var(--course-bg)] text-[var(--course-ink)]",
      barColor: "var(--course-accent)",
    };
  }
  const hasMixedOrigins = courses.some((c) => c.origin !== first.origin);
  if (hasMixedOrigins) {
    return {
      box: "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-text)]",
      barColor: "var(--danger-text)",
    };
  }
  if (first.origin === "已选") {
    return {
      box: "border-transparent bg-[var(--brand-soft)] text-[var(--brand-ink)]",
      barColor: "var(--brand)",
    };
  }
  return {
    box: "border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/90 text-[var(--text-primary)]",
    barColor: null,
  };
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
      <div className="p-4">
        <div className="mb-4">
          <WeekStrip day={selectedDay} onChange={setSelectedDay} dates={dates} items={scheduledItems} />
        </div>

        {daySlots.length === 0 ? (
          <div className="rounded-2xl bg-[var(--bg-subtle)]/65 py-10 text-center text-sm text-[var(--text-muted)]">
            {WEEKDAYS[selectedDay - 1]}暂无定时排课
          </div>
        ) : (
          <div className="space-y-2.5">
            {daySlots.map(({ start, end, courses }) => {
              const startTime = periods[start - 1]?.start;
              const endTime = periods[end - 1]?.end;
              const style = slotStyle(courses);
              return (
                <button
                  key={start}
                  data-course={courseTone(courses[0])}
                  type="button"
                  onClick={() => onSelect(courses)}
                  className={cn(
                    "relative flex w-full items-start gap-3 overflow-hidden rounded-2xl border py-3.5 pr-3.5 text-left transition-[filter,background-color] duration-150 ease-out hover:brightness-97 dark:hover:brightness-110",
                    style.barColor ? "pl-4.5" : "pl-3.5",
                    style.box
                  )}
                >
                  {style.barColor && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-2.5 left-1.5 w-[3px] rounded-full"
                      style={{ backgroundColor: style.barColor }}
                    />
                  )}
                  <div className="w-[5.25rem] shrink-0 text-left text-xs tabular-nums">
                    <div className="font-semibold">
                      第 {start === end ? start : `${start}–${end}`} 节
                    </div>
                    {startTime && endTime && (
                      <div className="mt-0.5 text-[11px] font-normal whitespace-nowrap">
                        {startTime}–{endTime}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {courses.map((c, idx) => {
                      const status = isToday ? courseTiming(c, periods, now) : null;
                      return (
                        <div key={idx} className={idx > 0 ? "border-t border-current/15 pt-1.5" : ""}>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-sm font-semibold wrap-anywhere">
                              {c.courseName}
                            </span>
                            {c.origin && <Badge tone="neutral">{c.origin}</Badge>}
                            {status?.ongoing && (
                              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-ink)]">
                                <span
                                  aria-hidden="true"
                                  className="size-1.5 shrink-0 rounded-full bg-[var(--brand)]"
                                />
                                <span>
                                  上课中{status.untilEnd > 0 ? ` · 剩 ${status.untilEnd} 分` : ""}
                                </span>
                              </span>
                            )}
                            {upcoming === c && status && status.remaining > 0 && (
                              <span className="text-xs font-semibold text-[var(--brand-ink)]">
                                下一节
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-xs font-normal wrap-anywhere">
                            {[c.location, c.teacher, c.weekText].filter(Boolean).join(" · ")}
                          </div>
                          {status?.ongoing && status.duration > 0 && (
                            <div className="mt-2">
                              <ProgressBar
                                value={status.progress}
                                max={100}
                                tone="brand"
                                size="xs"
                                label={`${c.courseName}进度`}
                              />
                            </div>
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
      <div role="region" aria-label="每周课程表" className="max-sm:overflow-x-auto">
        <div className="@container min-w-[34rem] sm:min-w-0">
          <div className="week-grid grid grid-cols-[2.5rem_repeat(7,minmax(0,1fr))] sm:grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]">
            <div className="sticky top-0 z-20 flex h-13 items-center justify-center border-r border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 text-[11px] font-medium text-[var(--text-muted)] backdrop-blur-md max-sm:left-0 max-sm:z-30">
              节次
            </div>
            {WEEKDAYS.map((day, idx) => {
              const fullDate = dates?.[String(idx + 1)];
              const isToday = fullDate ? fullDate === todayISO : false;
              return (
                <div
                  key={day}
                  className={cn(
                    "sticky top-0 z-20 flex h-13 flex-col items-center justify-center border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-1 text-center backdrop-blur-md",
                    idx > 0 && "border-l border-l-[var(--border-subtle)]"
                  )}
                >
                  <span
                    className={cn(
                      "text-[11px] font-semibold",
                      isToday ? "text-[var(--brand-ink)]" : "text-[var(--text-muted)]"
                    )}
                  >
                    {day}
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 text-xs leading-none tabular-nums",
                      isToday
                        ? "inline-flex items-center justify-center rounded-full bg-[var(--brand-solid)] px-2 py-0.5 font-semibold text-white"
                        : "font-medium text-[var(--text-primary)]"
                    )}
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

            <div className="schedule-row-track grid auto-rows-[54px] border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center tabular-nums max-sm:sticky max-sm:left-0 max-sm:z-20">
            {visiblePeriods.map((period) => {
              const isBandBreak = period.number === 4 || period.number === 9;
              return (
                <div
                  key={period.number}
                  className={cn(
                    "flex flex-col items-center justify-center gap-0.5 overflow-hidden py-0.5 leading-none",
                    isBandBreak
                      ? "border-b border-b-[var(--border-strong)]"
                      : "border-b border-b-[var(--border-subtle)]"
                  )}
                >
                  <strong className="text-xs leading-none font-semibold text-[var(--text-primary)]">
                    {period.number}
                  </strong>
                  {period.start && (
                    <span className="hidden text-[10px] leading-none text-[var(--text-muted)] sm:block">
                      {period.start}
                    </span>
                  )}
                  {period.end && (
                    <span className="hidden text-[10px] leading-none text-[var(--text-muted)] sm:block">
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
                className={cn(
                  "schedule-row-track relative grid min-w-0 auto-rows-[54px] grid-cols-1",
                  i > 0 && "border-l border-[var(--border-subtle)]",
                  isToday && "bg-[var(--brand-soft)]/[0.28]"
                )}
              >
                {visiblePeriods.map((period) => {
                  const isBandBreak = period.number === 4 || period.number === 9;
                  return (
                    <div
                      key={period.number}
                      style={{ gridArea: `${period.number} / 1` }}
                      className={
                        isBandBreak
                          ? "border-b border-b-[var(--border-strong)]"
                          : "border-b border-b-[var(--border-subtle)]"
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
                  const style = slotStyle(courses);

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
                      style={{
                        gridArea: `${start} / 1 / ${clampedEnd + 1} / 2`,
                        boxShadow: isOngoing
                          ? "inset 0 0 0 1px color-mix(in srgb, var(--course-accent) 44%, transparent)"
                          : undefined,
                      }}
                      className={cn(
                        "course-slot relative z-10 m-[3px] flex min-w-0 flex-col justify-between gap-1 overflow-hidden rounded-xl border py-1.5 pr-2 text-left text-xs leading-snug transition-[filter,transform] duration-150 ease-out hover:brightness-96 dark:hover:brightness-112 @min-[52rem]:py-2 @min-[52rem]:pr-2.5",
                        style.barColor
                          ? "pl-3! @min-[52rem]:pl-3.5!"
                          : "pl-2 @min-[52rem]:pl-2.5",
                        style.box
                      )}
                    >
                      {style.barColor && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-1.5 left-1 w-[3px] rounded-full"
                          style={{ backgroundColor: style.barColor }}
                        />
                      )}
                      <span className="block w-full min-w-0">
                        <strong
                          className={
                            span === 1
                              ? "line-clamp-1 font-semibold"
                              : "line-clamp-2 font-semibold @min-[52rem]:text-[13px] @min-[52rem]:leading-tight @min-[52rem]:text-balance"
                          }
                        >
                          {first.courseName}
                        </strong>
                        {multiple && span > 1 && (
                          <span className="mt-1 block truncate border-t border-current/15 pt-1 font-semibold">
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
                            <span className="block text-[11px] font-semibold">{first.origin}</span>
                          )}
                          <span
                            className={cn(
                              "slot-location text-[11px] font-normal leading-tight",
                              span === 1 ? "block truncate" : "line-clamp-2"
                            )}
                          >
                            {first.location || first.teacher || first.weekText}
                          </span>
                          {span > 1 && !first.origin && first.location && first.teacher && (
                            <span className="hidden truncate text-[11px] font-normal leading-tight @min-[52rem]:block">
                              {first.teacher}
                            </span>
                          )}
                          {isOngoing && span > 1 && (
                            <span className="mt-1 hidden items-center gap-1 truncate font-semibold text-current @min-[44rem]:inline-flex">
                              <span
                                aria-hidden="true"
                                className="size-1.5 shrink-0 rounded-full"
                                style={{ backgroundColor: "var(--course-accent)" }}
                              />
                              <span>上课中</span>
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
      </div>

      {canCollapseEvening && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-4 py-1 text-center sm:py-1.5">
          <button
            type="button"
            onClick={() => setShowEmptyEvening((v) => !v)}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-medium text-[var(--text-muted)] transition-colors duration-150 ease-out hover:text-[var(--brand-ink)] sm:min-h-8"
          >
            <span>
              {showEmptyEvening
                ? `收起晚间空节次（第 10–${periods.length} 节）`
                : `晚间第 10–${periods.length} 节无排课 · 展开完整节次`}
            </span>
            <IconChevronDown
              size={14}
              className={cn(
                "shrink-0 transition-transform duration-150 ease-out",
                showEmptyEvening && "rotate-180"
              )}
            />
          </button>
        </div>
      )}
    </div>
  );
}
