import { describe, expect, it } from "vitest";
import {
  courseRankPercentile,
  formatCourseRankDetail,
  groupGradesByTerm,
  sortGrades,
} from "./grades";
import type { GradeItem } from "./transport";

function makeGrade(overrides: Partial<GradeItem> = {}): GradeItem {
  return {
    id: "g-1",
    taskId: "t-1",
    term: "2025-2026-2",
    courseCode: "CS201",
    courseName: "数据结构与算法",
    credit: 4,
    score: "92",
    scoreNumeric: 92,
    courseNature: "必修",
    courseCategory: "专业核心",
    college: "计算机学院",
    examAttempt: "正常考试",
    passed: true,
    ...overrides,
  };
}

describe("grades sorting, grouping, and course rank", () => {
  const items: GradeItem[] = [
    makeGrade({ id: "a", courseName: "大学物理", score: "84", scoreNumeric: 84, credit: 4, rank: 25, rankTotal: 120 }),
    makeGrade({ id: "b", courseName: "操作系统", score: "96", scoreNumeric: 96, credit: 3.5, rank: 3, rankTotal: 50 }),
    makeGrade({ id: "c", courseName: "综合实训", score: "优秀", scoreNumeric: undefined, credit: 2 }),
    makeGrade({ id: "d", courseName: "高等数学", score: "91", scoreNumeric: 91, credit: 5, rank: 3, rankTotal: 150 }),
  ];

  it("sorts by score descending, credit descending, and course rank ascending without mutating input", () => {
    const snapshot = items.map((i) => i.id);
    expect(sortGrades(items, "default").map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
    expect(sortGrades(items, "score-desc").map((i) => i.id)).toEqual(["b", "c", "d", "a"]);
    expect(sortGrades(items, "credit-desc").map((i) => i.id)).toEqual(["d", "a", "b", "c"]);
    // Same rank=3: larger rankTotal (150 vs 50) ranks ahead; unranked items come last.
    expect(sortGrades(items, "rank-asc").map((i) => i.id)).toEqual(["d", "b", "a", "c"]);
    expect(items.map((i) => i.id)).toEqual(snapshot);
  });

  it("groups grades by term while preserving sort order within each term", () => {
    const multiTerm = [
      makeGrade({ id: "1", term: "2025-2026-2", score: "80", scoreNumeric: 80 }),
      makeGrade({ id: "2", term: "2025-2026-1", score: "88", scoreNumeric: 88 }),
      makeGrade({ id: "3", term: "2025-2026-2", score: "95", scoreNumeric: 95 }),
    ];
    const grouped = groupGradesByTerm(multiTerm, "score-desc");
    expect(grouped.map(([term]) => term)).toEqual(["2025-2026-2", "2025-2026-1"]);
    expect(grouped[0][1].map((g) => g.id)).toEqual(["3", "1"]);
  });

  it("computes single-course rank percentile and labels safely", () => {
    expect(courseRankPercentile(3, 50)).toBe(6);
    expect(courseRankPercentile(8, 142)).toBe(6);
    expect(courseRankPercentile(1, 500)).toBe(1);
    expect(courseRankPercentile(50, 50)).toBe(100);
    expect(courseRankPercentile(0, 50)).toBeNull();
    expect(courseRankPercentile(55, 50)).toBeNull();

    expect(formatCourseRankDetail(3, 50)).toBe("同课排名 3/50 · 前 6%");
    expect(formatCourseRankDetail(5)).toBe("同课排名 第 5 名");
    expect(formatCourseRankDetail(0, 50)).toBeNull();
  });
});
