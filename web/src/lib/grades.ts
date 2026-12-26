import type { GradeItem } from "./transport";

export type GradeSortMode = "default" | "score-desc" | "credit-desc" | "rank-asc";

export const GRADE_SORT_OPTIONS: readonly { value: GradeSortMode; label: string }[] = [
  { value: "default", label: "默认顺序" },
  { value: "score-desc", label: "成绩由高到低" },
  { value: "credit-desc", label: "学分由高到低" },
  { value: "rank-asc", label: "单科排名优先" },
];

const LEVEL_SCORE_ORDER: Record<string, number> = {
  优秀: 95,
  优: 95,
  良好: 85,
  良: 85,
  中等: 75,
  中: 75,
  及格: 65,
  合格: 65,
  通过: 65,
  不及格: 0,
  不合格: 0,
  未通过: 0,
};

export function gradeKey(item: GradeItem): string {
  return item.id || [item.term, item.courseCode, item.taskId, item.examAttempt].join("-");
}

export function scoreToneClass(score?: string, passed?: boolean): string {
  if (passed === false) return "text-[var(--danger-text)]";
  const num = Number(score);
  if (Number.isFinite(num) && (score ?? "").trim() !== "") {
    if (num >= 90) return "text-[var(--brand-ink)]";
    if (num < 60) return "text-[var(--danger-text)]";
  }
  return "text-[var(--text-primary)]";
}

export function scoreSortValue(item: Pick<GradeItem, "score" | "scoreNumeric">): number | null {
  if (typeof item.scoreNumeric === "number" && Number.isFinite(item.scoreNumeric)) {
    return item.scoreNumeric;
  }
  const raw = (item.score ?? "").trim();
  if (!raw) return null;
  const num = Number(raw);
  if (Number.isFinite(num)) return num;
  if (raw in LEVEL_SCORE_ORDER) return LEVEL_SCORE_ORDER[raw];
  return null;
}

export function courseRankPercentile(rank?: number, rankTotal?: number): number | null {
  if (
    rank == null ||
    rankTotal == null ||
    !Number.isFinite(rank) ||
    !Number.isFinite(rankTotal) ||
    rank <= 0 ||
    rankTotal <= 0 ||
    rank > rankTotal
  ) {
    return null;
  }
  return Math.max(1, Math.min(100, Math.ceil((rank / rankTotal) * 100)));
}

export function formatCourseRankDetail(rank?: number, rankTotal?: number): string | null {
  if (rank == null || !Number.isFinite(rank) || rank <= 0) return null;
  if (rankTotal != null && Number.isFinite(rankTotal) && rankTotal > 0) {
    const pct = courseRankPercentile(rank, rankTotal);
    return pct != null
      ? `同课排名 ${rank}/${rankTotal} · 前 ${pct}%`
      : `同课排名 ${rank}/${rankTotal}`;
  }
  return `同课排名 第 ${rank} 名`;
}

export function sortGrades(items: readonly GradeItem[], mode: GradeSortMode): GradeItem[] {
  if (mode === "default") return [...items];
  const indexed = items.map((item, idx) => ({ item, idx }));
  indexed.sort((a, b) => {
    if (mode === "score-desc") {
      const sa = scoreSortValue(a.item);
      const sb = scoreSortValue(b.item);
      if (sa != null && sb != null && sa !== sb) return sb - sa;
      if (sa != null && sb == null) return -1;
      if (sa == null && sb != null) return 1;
      if (b.item.credit !== a.item.credit) return b.item.credit - a.item.credit;
      return a.idx - b.idx;
    }
    if (mode === "credit-desc") {
      if (b.item.credit !== a.item.credit) return b.item.credit - a.item.credit;
      const sa = scoreSortValue(a.item);
      const sb = scoreSortValue(b.item);
      if (sa != null && sb != null && sa !== sb) return sb - sa;
      return a.idx - b.idx;
    }
    // rank-asc: ranked courses first, ordered by rank ascending (larger class wins ties).
    const ra = a.item.rank != null && a.item.rank > 0 ? a.item.rank : null;
    const rb = b.item.rank != null && b.item.rank > 0 ? b.item.rank : null;
    if (ra != null && rb != null) {
      if (ra !== rb) return ra - rb;
      const ta = a.item.rankTotal ?? 0;
      const tb = b.item.rankTotal ?? 0;
      if (ta !== tb) return tb - ta;
      return a.idx - b.idx;
    }
    if (ra != null) return -1;
    if (rb != null) return 1;
    return a.idx - b.idx;
  });
  return indexed.map((entry) => entry.item);
}

export function extractCourseNatures(
  items: readonly GradeItem[],
  currentFilter: string
): string[] {
  const set = new Set<string>();
  for (const item of items) {
    const nature = item.courseNature?.trim();
    if (nature) set.add(nature);
  }
  if (currentFilter) set.add(currentFilter);
  return Array.from(set);
}

export function groupGradesByTerm(
  items: readonly GradeItem[],
  sortMode: GradeSortMode
): [string, GradeItem[]][] {
  const map = new Map<string, GradeItem[]>();
  for (const item of items) {
    const key = item.term || "其他学期";
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }
  return Array.from(map.entries(), ([termKey, rows]) => [
    termKey,
    sortGrades(rows, sortMode),
  ]);
}
