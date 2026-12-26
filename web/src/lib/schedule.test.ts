import { describe, expect, it } from "vitest";
import {
  compareCourses,
  courseTiming,
  currentWeekDates,
  filterScheduledCourses,
  formatCourseCopyText,
  mergePeriods,
  periodLabel,
  resolveScheduleInitialState,
  slotsByWeekday,
  slotsForDay,
} from "./schedule";
import type { ScheduleCourse, ScheduleResult } from "./transport";

function slot(start: number, end: number, weekday = 1, overrides: Partial<ScheduleCourse> = {}): ScheduleCourse {
  return {
    courseId: `${weekday}-${start}`,
    courseName: "实践课",
    courseCode: "",
    teacher: "",
    startPeriod: start,
    endPeriod: end,
    weekday,
    weeks: [1],
    weekText: "1周",
    location: "",
    ...overrides,
  };
}

describe("schedule grid", () => {
  it("groups partially overlapping ranges and keeps adjacent lessons and weekdays separate", () => {
    const courses = [slot(7, 8), slot(2, 4), slot(1, 2), slot(4, 6), slot(1, 4, 2)];
    const slots = slotsForDay(courses, 1);
    expect(slots.map((s) => [s.start, s.end, s.courses.length])).toEqual([
      [1, 6, 3],
      [7, 8, 1],
    ]);
    expect(slotsForDay(courses, 2)[0].courses).toEqual([courses[4]]);
    expect(courses[0].startPeriod).toBe(7);
  });

  it("filters out unscheduled or malformed period rows before building grid slots", () => {
    const valid = slot(1, 2, 3);
    const items = [
      valid,
      slot(0, 0, 3),
      slot(4, 2, 3),
      slot(1, 2, 0),
      slot(1, 2, 8),
    ];
    expect(filterScheduledCourses(items)).toEqual([valid]);
    const weekly = slotsByWeekday(items);
    expect(weekly).toHaveLength(7);
    expect(weekly[2]).toHaveLength(1);
    expect(weekly[2][0].courses).toEqual([valid]);
    expect(weekly[0]).toEqual([]);
  });

  it("keeps both sources and their original weeks without changing personal or cart data", () => {
    const cart = slot(3, 4);
    const personal = { ...slot(3, 4), weeks: [2], weekText: "2周" };
    const slots = slotsForDay(compareCourses([cart], [personal]), 1);
    expect(slots[0].courses.map((c) => [c.origin, c.weekText])).toEqual([
      ["购物车", "1周"],
      ["已选", "2周"],
    ]);
    expect(cart).not.toHaveProperty("origin");
    expect(personal).not.toHaveProperty("origin");
    expect(slotsForDay([], 1)).toEqual([]);
  });

  it("merges periods from primary and overlay schedules up to the highest endPeriod", () => {
    const base = {
      term: "2026-2027-1",
      termLabel: "秋季",
      dates: {},
      items: [slot(1, 2, 1)],
      unscheduled: [],
      periods: [{ number: 1, start: "08:00", end: "08:45" }],
    } satisfies ScheduleResult;
    const overlay = {
      ...base,
      items: [slot(4, 4, 1)],
      periods: [{ number: 4, start: "10:50", end: "11:30" }],
    } satisfies ScheduleResult;
    const merged = mergePeriods(base, overlay);
    expect(merged).toHaveLength(4);
    expect(merged[0].start).toBe("08:00");
    expect(merged[1]).toEqual({ number: 2, start: "", end: "" });
    expect(merged[3].end).toBe("11:30");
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
    expect(courseTiming(course, periods, tuesday(9, 42))).toMatchObject({
      remaining: 13,
      ongoing: false,
      progress: 0,
    });
    expect(courseTiming(course, periods, tuesday(9, 55))).toMatchObject({
      ongoing: true,
      untilEnd: 95,
      duration: 95,
      progress: 0,
    });
    expect(courseTiming(course, periods, tuesday(10, 42))).toMatchObject({
      ongoing: true,
      progress: 49,
    });
    expect(courseTiming(course, periods, tuesday(11, 30))).toMatchObject({
      ongoing: false,
      finished: true,
      progress: 100,
    });
  });

  it("does not transfer a live countdown to another day or an unknown time", () => {
    expect(courseTiming(slot(3, 4, 3), periods, tuesday(10, 15)).ongoing).toBe(false);
    expect(courseTiming(course, [], tuesday(10, 15))).toMatchObject({
      remaining: 0,
      ongoing: false,
      finished: false,
      progress: 0,
    });
    expect(periodLabel(slot(13, 13))).toBe("第 13 节");
    expect(periodLabel(slot(0, 0))).toBe("未排时间");
  });
});

describe("schedule page contracts & copy text", () => {
  it("resolves optional initialKind and initialOverlaySelected props cleanly", () => {
    expect(resolveScheduleInitialState()).toEqual({ kind: "personal", compare: false });
    expect(resolveScheduleInitialState("cart", true)).toEqual({ kind: "cart", compare: true });
    expect(resolveScheduleInitialState("personal", true)).toEqual({
      kind: "personal",
      compare: false,
    });
    expect(resolveScheduleInitialState("recommended", true)).toEqual({
      kind: "recommended",
      compare: false,
    });
  });

  it("formats single and overlaid courses for clipboard sharing", () => {
    const periods = [
      { number: 3, start: "09:55", end: "10:40" },
      { number: 4, start: "10:50", end: "11:30" },
    ];
    const single = slot(3, 4, 2, {
      courseName: "操作系统原理",
      campus: "学院路",
      location: "机电楼 304",
      teacher: "张明远",
      weekText: "1-16周",
    });
    expect(formatCourseCopyText([single], periods, "周二")).toBe(
      "操作系统原理 · 周二 第 3–4 节（09:55–11:30） · 学院路 · 机电楼 304 · 张明远 · 1-16周"
    );

    const mixed = compareCourses(
      [slot(3, 4, 2, { courseName: "大学摄影", location: "艺术楼 201", teacher: "教师甲" })],
      [slot(3, 4, 2, { courseName: "操作系统原理", location: "机电楼 304", teacher: "张明远" })]
    );
    const copy = formatCourseCopyText(mixed, periods, "周二");
    expect(copy.split("\n")).toHaveLength(2);
    expect(copy).toContain("[购物车] 大学摄影");
    expect(copy).toContain("[已选] 操作系统原理");
  });
});

it("keeps Monday through Sunday aligned across New Year and the Sunday boundary", () => {
  const week = currentWeekDates(new Date(2027, 0, 3, 23, 59));
  expect(week[1]).toBe("2026-12-28");
  expect(week[5]).toBe("2027-01-01");
  expect(week[7]).toBe("2027-01-03");
  expect(currentWeekDates(new Date(2027, 0, 4))[1]).toBe("2027-01-04");
});
