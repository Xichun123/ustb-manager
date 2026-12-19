import { describe, expect, it, vi } from "vitest";
import { groupCourses, loadCourseHistory, type Course } from "./selection";
import type { GradePage } from "./transport";

function course(fields: Partial<Course>): Course {
  return { courseName: "实践", isSelected: false, ...fields } as Course;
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
    expect(groupCourses(items)).toEqual({ pending: [unknown, failed, fresh, missing], selected: [selected], passed: [passed] });
    expect(groupCourses([passed]).pending).toHaveLength(0);
  });

  function page(n: number): GradePage {
    const record = { courseName: "实践", courseCode: "P01", term: "2025-20261", score: "52", examAttempt: "正考" };
    return {
      items: n === 1 ? [record, { ...record, courseCode: "P02" }, { ...record, courseCode: "" }]
        : [{ ...record, courseCode: " P01 ", term: "2025-2026-2", score: "合格", examAttempt: "重修" }],
      pageSize: 3, total: 4, page: n,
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
    const read = vi.fn(async (n: number) => { left = true; return page(n); });
    await loadCourseHistory(read, () => left);
    expect(read).toHaveBeenCalledTimes(1);
    const empty = vi.fn(async () => ({ ...page(1), items: [] }));
    await loadCourseHistory(empty, () => false);
    expect(empty).toHaveBeenCalledTimes(1);
  });
});
