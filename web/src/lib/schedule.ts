import type { ScheduleCourse } from "./transport";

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
