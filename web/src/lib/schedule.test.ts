import { describe, expect, it } from "vitest";
import { compareCourses, courseTiming, currentWeekDates, periodLabel, slotsForDay } from "./schedule";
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

describe("course timing", () => {
  const periods = [
    { number: 3, start: "09:55", end: "10:40" },
    { number: 4, start: "10:50", end: "11:30" },
  ];
  const course = slot(3, 4, 2);
  const tuesday = (hour: number, minute: number) => new Date(2026, 11, 22, hour, minute);

  it("changes from upcoming to in progress to finished at the exact class boundaries", () => {
    expect(courseTiming(course, periods, tuesday(9, 42)).remaining).toBe(13);
    expect(courseTiming(course, periods, tuesday(9, 55))).toMatchObject({ ongoing: true, untilEnd: 95 });
    expect(courseTiming(course, periods, tuesday(11, 30))).toMatchObject({ ongoing: false, finished: true });
  });

  it("does not transfer a live countdown to another day or an unknown time", () => {
    expect(courseTiming(slot(3, 4, 3), periods, tuesday(10, 15)).ongoing).toBe(false);
    expect(courseTiming(course, [], tuesday(10, 15))).toMatchObject({ remaining: 0, ongoing: false, finished: false });
    expect(periodLabel(slot(13, 13))).toBe("第 13 节");
    expect(periodLabel(slot(0, 0))).toBe("未排时间");
  });
});

it("keeps Monday through Sunday aligned across New Year and the Sunday boundary", () => {
  const week = currentWeekDates(new Date(2027, 0, 3, 23, 59));
  expect(week[1]).toBe("2026-12-28");
  expect(week[5]).toBe("2027-01-01");
  expect(week[7]).toBe("2027-01-03");
  expect(currentWeekDates(new Date(2027, 0, 4))[1]).toBe("2027-01-04");
});
