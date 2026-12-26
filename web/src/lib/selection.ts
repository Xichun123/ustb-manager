import { termLabel } from "./schedule";
import type { GradePage, SelectionCoursePage } from "./transport";

export type Course = SelectionCoursePage["items"][number];
export type Attempt = Pick<GradePage["items"][number], "term" | "score" | "examAttempt">;
export type CourseHistory = Map<string, Attempt[]>;
export type SelectionSortMode = "default" | "remaining" | "credits";

export interface FreeTimeFilter {
  freeWeekday: number;
  freeStartPeriod: number;
  freeEndPeriod: number;
}

export const ANY_FREE_TIME: FreeTimeFilter = {
  freeWeekday: 0,
  freeStartPeriod: 0,
  freeEndPeriod: 0,
};

export function resolveDropMethodCode(
  course: Pick<Course, "methodCode">,
  fallbackMethodCode: string
): string {
  const own = course.methodCode?.trim();
  return own || fallbackMethodCode.trim();
}

export function remainingSeats(
  course: Pick<Course, "capacity" | "selectedCount">
): number | null {
  if (course.capacity == null || course.capacity <= 0) return null;
  return Math.max(0, course.capacity - (course.selectedCount ?? 0));
}

export function hasAvailableSeats(
  course: Pick<Course, "capacity" | "selectedCount">
): boolean {
  const remaining = remainingSeats(course);
  return remaining === null || remaining > 0;
}

export function filterAndSortCourses(
  items: readonly Course[],
  options: { onlyAvailable?: boolean; sort?: SelectionSortMode } = {}
): Course[] {
  const filtered = options.onlyAvailable
    ? items.filter((course) => hasAvailableSeats(course))
    : items.slice();

  const sort = options.sort ?? "default";
  if (sort === "default") return filtered;

  return filtered
    .map((course, index) => ({ course, index }))
    .sort((a, b) => {
      if (sort === "credits") {
        const diff = (b.course.credits ?? 0) - (a.course.credits ?? 0);
        return diff !== 0 ? diff : a.index - b.index;
      }
      // "remaining": positive known seats (desc) -> unknown capacity -> full (0 seats)
      const remA = remainingSeats(a.course);
      const remB = remainingSeats(b.course);
      const rankA = remA === null ? 1 : remA > 0 ? 2 : 0;
      const rankB = remB === null ? 1 : remB > 0 ? 2 : 0;
      if (rankA !== rankB) return rankB - rankA;
      if (remA !== null && remB !== null && remA !== remB) {
        return remB - remA;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.course);
}

export function groupCourses(items: readonly Course[]) {
  const groups: Record<"pending" | "selected" | "passed", Course[]> = {
    pending: [],
    selected: [],
    passed: [],
  };
  for (const course of items) {
    if (course.isSelected) groups.selected.push(course);
    else if (course.previousScore && course.previousPassed === true) groups.passed.push(course);
    else groups.pending.push(course);
  }
  return groups;
}

export function logBadgeTone(action?: string): "emerald" | "rose" | "amber" | "neutral" {
  const text = action ?? "";
  if (text.includes("成功") || text.includes("选入")) return "emerald";
  if (text.includes("失败") || text.includes("冲突") || text.includes("禁止")) return "rose";
  if (text.includes("退")) return "amber";
  return "neutral";
}

// One transcript for all expanded records. Never use a name to match different course codes.
export async function loadCourseHistory(
  readPage: (page: number) => Promise<GradePage>,
  cancelled: () => boolean
) {
  const history: CourseHistory = new Map();
  let count = 0;
  for (let page = 1; !cancelled(); page++) {
    const result = await readPage(page);
    for (const item of result.items) {
      const code = item.courseCode.trim();
      if (!code || !item.score.trim()) continue;
      const attempts = history.get(code) ?? [];
      attempts.push({
        term: termLabel(item.term),
        examAttempt: item.examAttempt,
        score: item.score,
      });
      history.set(code, attempts);
    }
    count += result.items.length;
    if (count >= result.total || !result.items.length) break;
  }
  return history;
}
