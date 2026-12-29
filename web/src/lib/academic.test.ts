import { describe, expect, it } from "vitest";
import {
  buildCalendarWeekRows,
  computeProgressOverview,
  creditDeficit,
  examCountdown,
  filterUnmetCategories,
  filterUnmetModules,
  formatCreditNumber,
  formatExamCopyText,
  formatExamPlace,
  isModuleMet,
  resolveMonthForTerm,
  sortExams,
  summarizeExams,
} from "./academic";
import type { CalendarMonth, CreditCategory, ExamItem, ProgressModule } from "./transport";

function makeExam(overrides: Partial<ExamItem> = {}): ExamItem {
  return {
    id: "e1",
    term: "2026-2027-1",
    courseCode: "CS201",
    courseName: "数据结构",
    examType: "期末考试",
    date: "2027-01-10",
    dateDisplay: "1月10日",
    time: "09:00–11:00",
    weekdayName: "周日",
    building: "教学楼",
    room: "教学楼 201",
    seatNumber: "18",
    college: "计算机学院",
    ...overrides,
  };
}

describe("calendar week alignment and term month selection", () => {
  it("keeps later dates aligned to their real weekday when a day is missing (FB-013)", () => {
    // 2026-12-01 is Tuesday (weekday=2); Dec 2 (Wed) is missing; Dec 3 is Thursday (weekday=4).
    const cal: CalendarMonth = {
      term: "2026-2027-1",
      year: 2026,
      month: 12,
      label: "2026年12月",
      daysInMonth: 5,
      dates: [
        { date: "2026-12-01", day: 1, weekday: 2, week: 14 },
        { date: "2026-12-03", day: 3, weekday: 4, week: 14 },
        { date: "2026-12-04", day: 4, weekday: 5, week: 14 },
      ],
    };
    const rows = buildCalendarWeekRows(cal);
    expect(rows).toHaveLength(1);
    expect(rows[0].weekNo).toBe(14);
    expect(rows[0].days.map((d) => d?.day ?? null)).toEqual([null, 1, null, 3, 4, null, null]);
  });

  it("handles cross-year January calendar alignment cleanly", () => {
    // 2027-01-01 is Friday (weekday=5) -> 4 leading blanks (Mon..Thu).
    const cal: CalendarMonth = {
      term: "2026-2027-1",
      year: 2027,
      month: 1,
      label: "2027年1月",
      daysInMonth: 4,
      dates: [
        { date: "2027-01-01", day: 1, weekday: 5, week: 18 },
        { date: "2027-01-02", day: 2, weekday: 6, week: 18 },
        { date: "2027-01-03", day: 3, weekday: 7, week: 18 },
        { date: "2027-01-04", day: 4, weekday: 1, week: 19 },
      ],
    };
    const rows = buildCalendarWeekRows(cal);
    expect(rows).toHaveLength(2);
    expect(rows[0].days.map((d) => d?.day ?? null)).toEqual([null, null, null, null, 1, 2, 3]);
    expect(rows[1].weekNo).toBe(19);
    expect(rows[1].days[0]?.day).toBe(4);
  });

  it("jumps to the term start month only when switching to an out-of-range term", () => {
    // Current term keeps current month.
    expect(resolveMonthForTerm("2026-2027-1", 6, "2026-2027-1")).toBe(6);
    // Switching from June (6) to an autumn term (-1: 9..1) jumps to September (9).
    expect(resolveMonthForTerm("2025-2026-1", 6, "2026-2027-2")).toBe(9);
    // Switching from December (12) to a spring term (-2: 2..7) jumps to February (2).
    expect(resolveMonthForTerm("2025-2026-2", 12, "2026-2027-1")).toBe(2);
    // Switching from December (12) to a summer term (-3: 7..8) jumps to July (7).
    expect(resolveMonthForTerm("2025-2026-3", 12, "2026-2027-1")).toBe(7);
    // Switching from January (1) to an autumn term (-1: 9..1) keeps January (1).
    expect(resolveMonthForTerm("2025-2026-1", 1, "2026-2027-1")).toBe(1);
    // Switching from April (4) to a spring term (-2: 2..7) keeps April (4).
    expect(resolveMonthForTerm("2024-2025-2", 4, "2026-2027-2")).toBe(4);
  });
});

describe("exam sorting, countdown, and copy formatting", () => {
  const now = new Date(2027, 0, 8, 10, 0);

  it("places upcoming exams first chronologically and finished exams at the bottom", () => {
    const exams = [
      makeExam({ id: "past-old", courseName: "近代史", date: "2027-01-03", time: "08:00–10:00" }),
      makeExam({ id: "later", courseName: "计算机网络", date: "2027-01-12", time: "14:00–16:00" }),
      makeExam({ id: "today-pm", courseName: "线性代数", date: "2027-01-08", time: "14:30–16:30" }),
      makeExam({ id: "today-am", courseName: "操作系统", date: "2027-01-08", time: "09:00–11:00" }),
      makeExam({ id: "past-recent", courseName: "大学英语", date: "2027-01-06", time: "09:00–11:00" }),
      makeExam({ id: "tbd", courseName: "实践答辩", date: "", time: "" }),
    ];

    const sorted = sortExams(exams, now);
    expect(sorted.map((e) => e.id)).toEqual([
      "today-am",
      "today-pm",
      "later",
      "tbd",
      "past-recent",
      "past-old",
    ]);
    expect(summarizeExams([], now)).toBe("");
    expect(summarizeExams(exams, now)).toBe("还剩 3 场待考 · 今天有考试");
    expect(summarizeExams([makeExam({ date: "2027-01-11" })], now)).toBe("还剩 1 场待考 · 最近一场 3 天后");
    expect(summarizeExams([makeExam({ date: "2027-01-02" })], now)).toBe("本学期 1 场考试已全部结束");
    expect(examCountdown("2027-01-08", now)?.text).toBe("今天考试");
    expect(formatExamPlace("教学楼", "教学楼201")).toBe("教学楼 201");
    expect(formatExamCopyText(makeExam())).toBe("数据结构 · 2027-01-10 09:00–11:00 · 教学楼 201 · 座位 18");
  });
});

describe("training progress deficit and unmet filters", () => {
  it("computes credit deficits and filters unmet categories and nested modules", () => {
    expect(creditDeficit(12.5, 16)).toBe(3.5);
    expect(creditDeficit(16, 16)).toBe(0);
    expect(creditDeficit(18, 16)).toBe(0);
    expect(creditDeficit(0, undefined)).toBe(0);
    expect(formatCreditNumber(3.5)).toBe("3.5");
    expect(formatCreditNumber(4.0)).toBe("4");

    const categories: CreditCategory[] = [
      { code: "c1", name: "通识必修", requiredCredits: 20, completedCredits: 20 },
      { code: "c2", name: "实践教学", requiredCredits: 10, completedCredits: 6.5 },
    ];
    expect(filterUnmetCategories(categories).map((c) => c.code)).toEqual(["c2"]);

    const modules: ProgressModule[] = [
      {
        id: "m1",
        name: "通识教育",
        requiredCredits: 30,
        completedCredits: 30,
        passed: true,
        children: [],
      },
      {
        id: "m2",
        name: "专业教育",
        requiredCredits: 60,
        completedCredits: 48,
        passed: false,
        children: [
          { id: "m2a", name: "专业必修", requiredCredits: 40, completedCredits: 40, passed: true, children: [] },
          { id: "m2b", name: "专业选修", requiredCredits: 20, completedCredits: 8, passed: false, children: [] },
        ],
      },
    ];
    const unmet = filterUnmetModules(modules);
    expect(unmet.map((m) => m.id)).toEqual(["m2"]);
    expect(unmet[0].children.map((c) => c.id)).toEqual(["m2b"]);

    // Module with passed=false (e.g. credits reached but required courses still unmet) must stay visible.
    const creditFullButUnpassed: ProgressModule[] = [
      {
        id: "m-req-unpassed",
        name: "必修未满门数",
        requiredCredits: 20,
        completedCredits: 22,
        passed: false,
        children: [],
      },
      {
        id: "m-no-flag-met",
        name: "无标志按学分达标",
        requiredCredits: 10,
        completedCredits: 10,
        children: [],
      },
    ];
    expect(isModuleMet(creditFullButUnpassed[0])).toBe(false);
    expect(isModuleMet(creditFullButUnpassed[1])).toBe(true);
    expect(filterUnmetModules(creditFullButUnpassed).map((m) => m.id)).toEqual(["m-req-unpassed"]);

    const overview = computeProgressOverview(
      {
        modules,
        categories,
        categoriesUnavailable: false,
      },
      { earnedCredits: 88.5, passedCourses: 34, failedCourses: 0 }
    );
    expect(overview.hasPlanTotals).toBe(false);
    expect(overview.categoryStats).toEqual({ total: 2, reached: 1, pending: 1 });
    expect(overview.progressLabel).toBe("学分类别达标进度");
  });
});
