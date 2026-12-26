import type { ScheduleCourse, ScheduleResult } from "./transport";

export const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export function termLabel(term?: string) {
  if (!term) return "";
  const match = /^(\d{4}-\d{4})-?([123])$/.exec(term.trim());
  if (!match) return term;
  return `${match[1]} 学年${["秋季", "春季", "夏季学期"][Number(match[2]) - 1]}`;
}

export function localDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

// The Today strip always represents this local calendar week, even when school
// dates are missing or stale. The teaching term and week still select the lessons.
export function currentWeekDates(today: Date): ScheduleResult["dates"] {
  const dates: ScheduleResult["dates"] = {};
  const monday = today.getDate() - (today.getDay() || 7) + 1;
  WEEKDAYS.forEach((_, index) => {
    dates[index + 1] = localDate(new Date(today.getFullYear(), today.getMonth(), monday + index));
  });
  return dates;
}

// Keep a course identifiable across the day list and different teaching weeks.
export function courseTone(course: ScheduleCourse) {
  const key = course.courseCode || course.courseName;
  let seed = 0;
  for (const letter of key) seed = (seed * 31 + letter.charCodeAt(0)) >>> 0;
  return ["blue", "teal", "violet", "gold", "sky"][seed % 5];
}

export function periodLabel({ startPeriod, endPeriod }: ScheduleCourse) {
  if (!startPeriod) return "未排时间";
  return startPeriod === endPeriod ? `第 ${startPeriod} 节` : `第 ${startPeriod}–${endPeriod} 节`;
}

function clockMinutes(clock?: string) {
  const parts = /^(\d{1,2}):(\d{2})/.exec(clock ?? "");
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) : undefined;
}

export function courseTiming(course: ScheduleCourse, periods: ScheduleResult["periods"], now: Date) {
  const start = periods.find((period) => period.number === course.startPeriod)?.start;
  const end = periods.find((period) => period.number === course.endPeriod)?.end;
  const from = clockMinutes(start);
  const to = clockMinutes(end);
  const sameDay = course.weekday === (now.getDay() || 7);
  const minute = now.getHours() * 60 + now.getMinutes();
  const finished = sameDay && to !== undefined && to <= minute;
  const ongoing = sameDay && from !== undefined && from <= minute && to !== undefined && !finished;
  const remaining = sameDay && from !== undefined && from > minute ? from - minute : 0;
  const untilEnd = ongoing ? to - minute : 0;
  return { start, end, finished, ongoing, remaining, untilEnd };
}

export type DisplayCourse = ScheduleCourse & { origin?: "购物车" | "已选" };

export function compareCourses(cart: ScheduleCourse[], personal: ScheduleCourse[]): DisplayCourse[] {
  return [
    ...cart.map((course) => ({ ...course, origin: "购物车" as const })),
    ...personal.map((course) => ({ ...course, origin: "已选" as const })),
  ];
}

type Slot = { start: number; end: number; courses: DisplayCourse[] };

// Overlapping grid cells cover one another, especially across different weeks
// in a term view. Group the displayed ranges without declaring a conflict.
export function slotsForDay(items: DisplayCourse[], weekday: number): Slot[] {
  const courses = items.filter((c) => c.weekday === weekday)
    .sort((a, b) => a.startPeriod - b.startPeriod || a.endPeriod - b.endPeriod);
  const slots: Slot[] = [];
  for (const course of courses) {
    const last = slots[slots.length - 1];
    if (last && course.startPeriod <= last.end) {
      last.end = Math.max(last.end, course.endPeriod);
      last.courses.push(course);
    } else {
      slots.push({ start: course.startPeriod, end: course.endPeriod, courses: [course] });
    }
  }
  return slots;
}
