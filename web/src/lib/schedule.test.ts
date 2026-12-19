import { describe, expect, it } from "vitest";
import { compareCourses, slotsForDay } from "./schedule";
import type { ScheduleCourse } from "./transport";

function slot(start: number, end: number, weekday = 1): ScheduleCourse {
  return {
    courseId: `${weekday}-${start}`, courseName: "实践课", courseCode: "", teacher: "",
    startPeriod: start, endPeriod: end, weekday, weeks: [1], weekText: "1周", location: "",
  };
}

describe("schedule grid", () => {
  it("groups partially overlapping ranges and keeps adjacent lessons and weekdays separate", () => {
    const courses = [slot(7, 8), slot(2, 4), slot(1, 2), slot(4, 6), slot(1, 4, 2)];
    const slots = slotsForDay(courses, 1);
    expect(slots.map((s) => [s.start, s.end, s.courses.length])).toEqual([[1, 6, 3], [7, 8, 1]]);
    expect(slotsForDay(courses, 2)[0].courses).toEqual([courses[4]]);
    expect(courses[0].startPeriod).toBe(7);
  });

  it("keeps both sources and their original weeks without changing personal or cart data", () => {
    const cart = slot(3, 4);
    const personal = { ...slot(3, 4), weeks: [2], weekText: "2周" };
    const slots = slotsForDay(compareCourses([cart], [personal]), 1);
    expect(slots[0].courses.map((c) => [c.origin, c.weekText])).toEqual([["购物车", "1周"], ["已选", "2周"]]);
    expect(cart).not.toHaveProperty("origin");
    expect(personal).not.toHaveProperty("origin");
    expect(slotsForDay([], 1)).toEqual([]);
  });
});
