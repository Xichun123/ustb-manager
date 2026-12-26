import type {
  CalendarDay,
  CalendarMonth,
  CreditCategory,
  ExamItem,
  GradeSummary,
  ProgressModule,
  ProgressSnapshot,
} from "./transport";

// ---- Exams helpers ----

export function formatExamPlace(building?: string, room?: string): string {
  const b = (building ?? "").trim();
  const r = (room ?? "").trim();
  if (b && r) {
    if (r.startsWith(b)) return `${b} ${r.slice(b.length).trim()}`.trim();
    return `${b} · ${r}`;
  }
  return r || b || "考场待定";
}

export function splitExamDate(dateStr?: string, display?: string): { month: string; day: string } {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec((dateStr ?? "").trim());
  if (iso) {
    return { month: `${Number(iso[2])}月`, day: iso[3].padStart(2, "0") };
  }
  const zh = /^(\d{1,2})\s*月\s*(\d{1,2})\s*日?$/.exec((display ?? "").trim());
  if (zh) {
    return { month: `${Number(zh[1])}月`, day: zh[2].padStart(2, "0") };
  }
  return { month: "考试", day: display || "待定" };
}

export interface ExamCountdown {
  text: string;
  tone: "brand" | "gold" | "neutral";
  diffDays: number;
}

export function examCountdown(dateStr?: string, now: Date = new Date()): ExamCountdown | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(dateStr.trim());
  if (!match) return null;
  const target = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (diffDays < 0) return { text: "已结束", tone: "neutral", diffDays };
  if (diffDays === 0) return { text: "今天考试", tone: "gold", diffDays };
  if (diffDays <= 7) return { text: `${diffDays} 天后`, tone: "gold", diffDays };
  return { text: `${diffDays} 天后`, tone: "brand", diffDays };
}

function examStartMinutes(timeStr?: string): number {
  const match = /(\d{1,2}):(\d{2})/.exec((timeStr ?? "").trim());
  if (!match) return Number.MAX_SAFE_INTEGER;
  return Number(match[1]) * 60 + Number(match[2]);
}

// Keep upcoming/today exams at the top in chronological order, undated exams next,
// and finished exams below (most recently finished first).
export function sortExams(exams: readonly ExamItem[], now: Date = new Date()): ExamItem[] {
  const indexed = exams.map((exam, idx) => ({
    exam,
    idx,
    countdown: examCountdown(exam.date, now),
    startMin: examStartMinutes(exam.time),
  }));

  indexed.sort((a, b) => {
    const rank = (c: ExamCountdown | null) => {
      if (!c) return 1;
      return c.diffDays >= 0 ? 0 : 2;
    };
    const ra = rank(a.countdown);
    const rb = rank(b.countdown);
    if (ra !== rb) return ra - rb;

    if (ra === 0 && a.countdown && b.countdown) {
      if (a.countdown.diffDays !== b.countdown.diffDays) {
        return a.countdown.diffDays - b.countdown.diffDays;
      }
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
    } else if (ra === 2 && a.countdown && b.countdown) {
      if (a.countdown.diffDays !== b.countdown.diffDays) {
        return b.countdown.diffDays - a.countdown.diffDays;
      }
      if (a.startMin !== b.startMin) return b.startMin - a.startMin;
    }
    return a.idx - b.idx;
  });

  return indexed.map((entry) => entry.exam);
}

export function summarizeExams(exams: readonly ExamItem[], now: Date = new Date()): string {
  if (exams.length === 0) return "查看考试时间、考场与座次";
  let upcomingCount = 0;
  let nearestDays = Number.POSITIVE_INFINITY;
  let finishedCount = 0;

  for (const exam of exams) {
    const c = examCountdown(exam.date, now);
    if (!c) continue;
    if (c.diffDays >= 0) {
      upcomingCount++;
      if (c.diffDays < nearestDays) nearestDays = c.diffDays;
    } else {
      finishedCount++;
    }
  }

  if (upcomingCount > 0) {
    const nearest = nearestDays === 0 ? "今天有考试" : `最近一场 ${nearestDays} 天后`;
    return `还剩 ${upcomingCount} 场待考 · ${nearest}`;
  }
  if (finishedCount === exams.length) {
    return `本学期 ${exams.length} 场考试已全部结束`;
  }
  return `本学期共 ${exams.length} 场考试`;
}

export function formatExamCopyText(exam: ExamItem): string {
  const place = formatExamPlace(exam.building, exam.room);
  return [
    exam.courseName,
    [exam.date || exam.dateDisplay, exam.time].filter(Boolean).join(" "),
    place,
    exam.seatNumber ? `座位 ${exam.seatNumber}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

// ---- Calendar helpers ----

export interface CalendarWeekRow {
  weekNo: number | null;
  days: (CalendarDay | null)[];
}

// Align days strictly to Monday..Sunday. A missing day leaves its own cell blank
// rather than shifting subsequent dates left.
export function buildCalendarWeekRows(cal: CalendarMonth | null): CalendarWeekRow[] {
  const dates = cal?.dates ?? [];
  if (!dates.length) return [];

  const first = dates[0];
  const leadingBlanks = (((first.weekday - (first.day % 7)) % 7) + 7) % 7;
  const maxDay = dates.reduce((max, d) => Math.max(max, d.day), cal?.daysInMonth ?? 0);
  const cells = Array<CalendarDay | null>(leadingBlanks + maxDay).fill(null);
  for (const date of dates) {
    if (date.day >= 1) {
      cells[leadingBlanks + date.day - 1] = date;
    }
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const rows: CalendarWeekRow[] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const slice = cells.slice(i, i + 7);
    const foundWeek = slice.find((d) => d?.week != null)?.week ?? null;
    rows.push({ weekNo: foundWeek, days: slice });
  }
  return rows;
}

export function calendarWeekRangeText(
  rows: readonly CalendarWeekRow[],
  cal: CalendarMonth | null
): string {
  const nums = rows.map((r) => r.weekNo).filter((n): n is number => n != null);
  if (!nums.length) return cal?.label || "教学周与日期对照";
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const range = min === max ? `第 ${min} 周` : `第 ${min}–${max} 周`;
  const monthLabel = cal?.label || (cal?.year ? `${cal.year}年${cal.month}月` : "");
  return monthLabel ? `${monthLabel} · ${range}` : range;
}

const TERM_REGULAR_MONTHS: Record<string, readonly number[]> = {
  "1": [9, 10, 11, 12, 1],
  "2": [2, 3, 4, 5, 6, 7],
  "3": [7, 8],
};

export function regularMonthsForTerm(termCode: string): readonly number[] | null {
  const match = /^\d{4}-\d{4}-?([123])$/.exec(termCode.trim());
  if (!match) return null;
  return TERM_REGULAR_MONTHS[match[1]] ?? null;
}

export function resolveMonthForTerm(
  termCode: string,
  currentMonth: number,
  currentTermCode?: string
): number {
  if (currentTermCode && termCode === currentTermCode) return currentMonth;
  const regular = regularMonthsForTerm(termCode);
  if (!regular || regular.includes(currentMonth)) return currentMonth;
  return regular[0];
}

// ---- Training Progress helpers ----

export function creditDeficit(completed?: number, required?: number): number {
  if (required == null || !Number.isFinite(required) || required <= 0) return 0;
  const done = completed != null && Number.isFinite(completed) ? completed : 0;
  const gap = required - done;
  if (gap <= 0) return 0;
  return Number(gap.toFixed(2));
}

export function formatCreditNumber(value: number): string {
  return Number(value.toFixed(2)).toString();
}

export function isCategoryMet(category: CreditCategory): boolean {
  if (category.requiredCredits == null || category.requiredCredits <= 0) return false;
  return (category.completedCredits ?? 0) >= category.requiredCredits;
}

export function isModuleMet(mod: ProgressModule): boolean {
  if (mod.passed === true) return true;
  if (mod.passed === false) return false;
  if (mod.requiredCredits != null && mod.requiredCredits > 0) {
    return (mod.completedCredits ?? 0) >= mod.requiredCredits;
  }
  if (mod.children?.length) {
    return mod.children.every((child) => isModuleMet(child));
  }
  return false;
}

export function filterUnmetCategories(
  categories: readonly CreditCategory[]
): CreditCategory[] {
  return categories.filter((category) => !isCategoryMet(category));
}

export function filterUnmetModules(modules: readonly ProgressModule[]): ProgressModule[] {
  const result: ProgressModule[] = [];
  for (const mod of modules) {
    const filteredChildren = mod.children?.length ? filterUnmetModules(mod.children) : [];
    const ownRequired = mod.requiredCredits != null && mod.requiredCredits > 0;
    const ownMet =
      mod.passed === true ||
      (mod.passed !== false &&
        ownRequired &&
        (mod.completedCredits ?? 0) >= (mod.requiredCredits ?? 0));
    const keep = mod.children?.length ? !ownMet || filteredChildren.length > 0 : !ownMet;
    if (keep) {
      result.push({ ...mod, children: filteredChildren });
    }
  }
  return result;
}

export function computeProgressOverview(
  progress: ProgressSnapshot | null,
  gradeSummary: GradeSummary | null
) {
  const hasPlanTotals = Boolean(
    progress &&
      ((progress.requiredCredits ?? 0) > 0 ||
        (progress.completedCredits ?? 0) > 0 ||
        (progress.requiredCourses ?? 0) > 0 ||
        (progress.completedCourses ?? 0) > 0)
  );

  const tracked = (progress?.categories ?? []).filter(
    (c) => c.requiredCredits != null && c.requiredCredits > 0
  );
  const reached = tracked.filter(
    (c) => (c.completedCredits ?? 0) >= (c.requiredCredits ?? 0)
  ).length;
  const pending = Math.max(0, tracked.length - reached);
  const categoryStats = { total: tracked.length, reached, pending };

  const metrics: [string, string | undefined][] = hasPlanTotals
    ? [
        ["要求学分", progress?.requiredCredits?.toFixed(1)],
        ["已完成学分", progress?.completedCredits?.toFixed(1)],
        ["剩余学分", progress?.remainingCredits?.toFixed(1)],
        [
          "课程完成",
          progress?.completedCourses != null && progress.requiredCourses != null
            ? `${progress.completedCourses} / ${progress.requiredCourses}`
            : undefined,
        ],
      ]
    : [
        ["已获总学分", gradeSummary?.earnedCredits.toFixed(1)],
        ["已通过课程", gradeSummary ? `${gradeSummary.passedCourses} 门` : undefined],
        [
          "已达标类别",
          categoryStats.total ? `${categoryStats.reached} / ${categoryStats.total}` : undefined,
        ],
        ["待补类别", categoryStats.total ? `${categoryStats.pending} 项` : undefined],
      ];

  return {
    hasPlanTotals,
    categoryStats,
    metrics,
    completed: hasPlanTotals ? progress?.completedCredits : categoryStats.reached,
    required: hasPlanTotals ? progress?.requiredCredits : categoryStats.total,
    progressLabel: hasPlanTotals ? "总学分完成度" : "学分类别达标进度",
  };
}
