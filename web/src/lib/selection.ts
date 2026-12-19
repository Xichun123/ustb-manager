import type { GradePage, SelectionCoursePage } from "./transport";

export type Course = SelectionCoursePage["items"][number];
export type Attempt = Pick<GradePage["items"][number], "term" | "score" | "examAttempt">;
export type CourseHistory = Map<string, Attempt[]>;

export function groupCourses(items: Course[]) {
  const groups: Record<"pending" | "selected" | "passed", Course[]> = { pending: [], selected: [], passed: [] };
  for (const course of items) {
    if (course.isSelected) groups.selected.push(course);
    else if (course.previousScore && course.previousPassed === true) groups.passed.push(course);
    else groups.pending.push(course);
  }
  return groups;
}

function termLabel(term: string) {
  const match = /^(\d{4}-\d{4})-?([123])$/.exec(term.trim());
  if (!match) return term;
  return `${match[1]} 学年${["秋季", "春季", "夏季学期"][Number(match[2]) - 1]}`;
}

// One transcript for all expanded records. Never use a name to match different course codes.
export async function loadCourseHistory(readPage: (page: number) => Promise<GradePage>, cancelled: () => boolean) {
  const history: CourseHistory = new Map();
  let count = 0;
  for (let page = 1; !cancelled(); page++) {
    const result = await readPage(page);
    for (const item of result.items) {
      const code = item.courseCode.trim();
      if (!code || !item.score.trim()) continue;
      const attempts = history.get(code) ?? [];
      attempts.push({ term: termLabel(item.term), examAttempt: item.examAttempt, score: item.score });
      history.set(code, attempts);
    }
    count += result.items.length;
    if (count >= result.total || !result.items.length) break;
  }
  return history;
}
