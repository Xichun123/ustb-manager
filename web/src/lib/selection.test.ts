import { describe, expect, it, vi } from "vitest";
import {
  filterAndSortCourses,
  groupCourses,
  hasAvailableSeats,
  loadCourseHistory,
  remainingSeats,
  resolveDropMethodCode,
  type Course,
} from "./selection";
import type { GradePage } from "./transport";

function course(fields: Partial<Course>): Course {
  return {
    courseName: "实践",
    isSelected: false,
    credits: 2,
    methodCode: "",
    ...fields,
  } as Course;
}

describe("selection history", () => {
  it("keeps unknown and failed results visible and prioritizes current selection over earlier attempts", () => {
    const fresh = course({});
    const unknown = course({ previousScore: "待定" });
    const failed = course({ previousScore: "0", previousPassed: false });
    const passed = course({ credits: 0, previousScore: "合格", previousPassed: true });
    const selected = course({ ...passed, isSelected: true });
    const missing = course({ previousPassed: true });
    const items = [selected, unknown, passed, failed, fresh, missing];
    expect(groupCourses(items)).toEqual({
      pending: [unknown, failed, fresh, missing],
      selected: [selected],
      passed: [passed],
    });
    expect(groupCourses([passed]).pending).toHaveLength(0);
  });

  function page(n: number): GradePage {
    const record = {
      courseName: "实践",
      courseCode: "P01",
      term: "2025-20261",
      score: "52",
      examAttempt: "正考",
    };
    return {
      items:
        n === 1
          ? [record, { ...record, courseCode: "P02" }, { ...record, courseCode: "" }]
          : [
              {
                ...record,
                courseCode: " P01 ",
                term: "2025-2026-2",
                score: "合格",
                examAttempt: "重修",
              },
            ],
      pageSize: 3,
      total: 4,
      page: n,
    } as GradePage;
  }

  it("groups multiple attempts across pages by exact, nonempty course code", async () => {
    const read = vi.fn(async (n: number) => page(n));
    const history = await loadCourseHistory(read, () => false);
    expect(read).toHaveBeenCalledTimes(2);
    expect(history.get("P01")).toEqual([
      { term: "2025-2026 学年秋季", score: "52", examAttempt: "正考" },
      { term: "2025-2026 学年春季", score: "合格", examAttempt: "重修" },
    ]);
    expect(history.get("P02")).toHaveLength(1);
    expect(history.has("")).toBe(false);
  });

  it("stops paging on navigation and on empty responses", async () => {
    let left = false;
    const read = vi.fn(async (n: number) => {
      left = true;
      return page(n);
    });
    await loadCourseHistory(read, () => left);
    expect(read).toHaveBeenCalledTimes(1);
    const empty = vi.fn(async () => ({ ...page(1), items: [] }));
    await loadCourseHistory(empty, () => false);
    expect(empty).toHaveBeenCalledTimes(1);
  });
});

describe("selection drop method resolution", () => {
  it("prefers the selected course's own methodCode over the active browse tab methodCode", () => {
    const elective = course({ methodCode: "xx-b-b" });
    expect(resolveDropMethodCode(elective, "bx-b-b")).toBe("xx-b-b");

    const trimmed = course({ methodCode: " ggxxk " });
    expect(resolveDropMethodCode(trimmed, "bx-b-b")).toBe("ggxxk");

    const missing = course({ methodCode: "" });
    expect(resolveDropMethodCode(missing, "bx-b-b")).toBe("bx-b-b");
  });
});

describe("selection client-side seat filtering and sorting", () => {
  const full = course({ courseName: "满员课", capacity: 60, selectedCount: 60, credits: 4 });
  const overfull = course({ courseName: "超员课", capacity: 30, selectedCount: 32, credits: 3 });
  const tight = course({ courseName: "紧张课", capacity: 50, selectedCount: 45, credits: 2.5 });
  const plenty = course({ courseName: "充裕课", capacity: 80, selectedCount: 20, credits: 1.5 });
  const unlimited = course({ courseName: "未限额", capacity: undefined, selectedCount: 10, credits: 3 });

  it("filters out full courses while retaining available and unlimited-capacity courses", () => {
    expect(remainingSeats(full)).toBe(0);
    expect(remainingSeats(overfull)).toBe(0);
    expect(remainingSeats(tight)).toBe(5);
    expect(remainingSeats(unlimited)).toBeNull();

    expect(hasAvailableSeats(full)).toBe(false);
    expect(hasAvailableSeats(overfull)).toBe(false);
    expect(hasAvailableSeats(tight)).toBe(true);
    expect(hasAvailableSeats(unlimited)).toBe(true);

    const list = [full, overfull, tight, plenty, unlimited];
    const available = filterAndSortCourses(list, { onlyAvailable: true });
    expect(available.map((c) => c.courseName)).toEqual(["紧张课", "充裕课", "未限额"]);
    // Never mutates source array.
    expect(list).toHaveLength(5);
  });

  it("sorts stably by remaining seats (desc, unknown after positive, full last) and by credits", () => {
    const list = [full, unlimited, tight, plenty, overfull];

    const byRemaining = filterAndSortCourses(list, { sort: "remaining" });
    expect(byRemaining.map((c) => c.courseName)).toEqual([
      "充裕课",
      "紧张课",
      "未限额",
      "满员课",
      "超员课",
    ]);

    const byCredits = filterAndSortCourses(list, { sort: "credits" });
    expect(byCredits.map((c) => c.courseName)).toEqual([
      "满员课",
      "未限额",
      "超员课",
      "紧张课",
      "充裕课",
    ]);
  });
});
