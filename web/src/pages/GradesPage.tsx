import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type GradeComponent,
  type GradePage,
  type GradeSummary,
  type TermOption,
} from "../lib/transport";
import {
  Badge,
  Card,
  EmptyState,
  ErrorBanner,
  DetailPanel,
  useMedia,
  ModalCloseButton,
} from "../components/UI";
import { IconChevronRight, IconSearch } from "../components/Icons";

function formatTermLabel(term: string): string {
  const match = /^(\d{4}-\d{4})-?([123])$/.exec(term.trim());
  if (!match) return term;
  const suffix = ["秋季", "春季", "夏季学期"][Number(match[2]) - 1];
  return `${match[1]} 学年${suffix}`;
}

function scoreToneClass(score?: string, passed?: boolean): string {
  if (passed === false) return "text-[var(--danger-text)]";
  const num = Number(score);
  if (Number.isFinite(num)) {
    if (num >= 90) return "text-[var(--brand-ink)]";
    if (num < 60) return "text-[var(--danger-text)]";
  }
  return "text-[var(--text-primary)]";
}

export function GradesPage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [termCode, setTermCode] = useState("");
  const [keyword, setKeyword] = useState("");
  const [natureFilter, setNatureFilter] = useState("");
  const [summary, setSummary] = useState<GradeSummary | null>(null);
  const [page, setPage] = useState<GradePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const wide = useMedia("(min-width: 64rem)");
  const tableView = useMedia("(min-width: 48rem)");
  const [details, setDetailCourse] = useState<{
    preview: boolean;
    id: string;
    name: string;
    score?: string;
    credit?: number;
    term?: string;
    passed?: boolean;
    rank?: number;
    rankTotal?: number;
    components: GradeComponent[] | null;
    error?: string;
    loading: boolean;
  } | null>();
  const detailCourse = details?.preview && !wide ? null : details;

  useEffect(() => {
    void api
      .getTerms()
      .then(setTerms)
      .catch(() => {});
    void api
      .getGradeSummary()
      .then(setSummary)
      .catch(() => {});
  }, []);

  const request = useRef(0);
  const loadGrades = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const selected = terms.find((t) => t.code === termCode);
      const res = await api.getGrades(selected?.year ?? "", selected?.semester ?? "", keyword.trim(), 1, 100);
      if (id === request.current) setPage(res);
    } catch (e: unknown) {
      if (id !== request.current) return;
      const err = e as { isSessionExpired?: boolean; message?: string };
      if (err?.isSessionExpired) {
        onSessionExpired();
        return;
      }
      setError(err?.message ?? String(e));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [termCode, terms, keyword, onSessionExpired]);

  useEffect(() => {
    setDetailCourse(undefined);
    void loadGrades();
  }, [loadGrades]);

  const natures = useMemo(() => {
    const set = new Set<string>();
    for (const item of page?.items ?? []) {
      if (item.courseNature?.trim()) set.add(item.courseNature.trim());
    }
    return Array.from(set);
  }, [page]);

  const visibleItems = useMemo(() => {
    const items = page?.items ?? [];
    if (!natureFilter) return items;
    return items.filter((item) => item.courseNature?.trim() === natureFilter);
  }, [page, natureFilter]);

  const groupedByTerm = useMemo(() => {
    const map = new Map<string, typeof visibleItems>();
    for (const item of visibleItems) {
      const key = item.term || "其他学期";
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [visibleItems]);

  useEffect(() => setDetailCourse(undefined), [natureFilter]);

  const openComponents = useCallback(async (item: GradePage["items"][number], preview = false) => {
    const rowId = item.id || `${item.term}-${item.courseCode}`;
    setDetailCourse({
      preview,
      id: rowId,
      name: item.courseName,
      score: item.score,
      credit: item.credit,
      term: formatTermLabel(item.term),
      passed: item.passed,
      rank: item.rank,
      rankTotal: item.rankTotal,
      components: null,
      loading: true,
    });
    try {
      const comps = await api.getGradeComponents(item.taskId, item.id);
      setDetailCourse((prev) => (prev?.id === rowId ? { ...prev, components: comps, loading: false } : prev));
    } catch (e) {
      setDetailCourse((prev) =>
        prev?.id === rowId
          ? {
              ...prev,
              components: [],
              error: e instanceof Error ? e.message : String(e),
              loading: false,
            }
          : prev
      );
    }
  }, []);

  // undefined follows the first result, null retains the user's explicit dismissal.
  useEffect(() => {
    if (wide && !loading && !error && visibleItems.length && details === undefined) {
      void openComponents(visibleItems[0], true);
    }
  }, [wide, loading, error, details, visibleItems, openComponents]);

  const renderBreakdownBody = () => {
    if (!detailCourse) return null;
    if (detailCourse.loading) {
      return <div className="py-8 text-center text-sm text-[var(--text-muted)]">正在查询…</div>;
    }
    if (detailCourse.error) {
      return <ErrorBanner message={detailCourse.error} />;
    }
    if (!detailCourse.components || detailCourse.components.length === 0) {
      return <EmptyState compact title="暂无评分组成明细" />;
    }
    return (
      <div className="space-y-4">
        <ul className="space-y-5">
          {detailCourse.components.map((c, idx) => {
            const score = Number(c.score);
            const max = Number(c.maxScore);
            return (
              <li key={`${c.name}-${idx}`} className="space-y-2 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <div className="font-medium">
                    <span>{c.name || "分项"}</span>
                    {c.weight != null && <span className="ml-1 text-[var(--text-secondary)]">（{c.weight}%）</span>}
                  </div>
                  <strong className="shrink-0 tabular-nums">
                    {c.score ?? "—"}
                    {c.maxScore != null && <span className="text-xs font-normal text-[var(--text-muted)]"> / {c.maxScore}</span>}
                  </strong>
                </div>
                {max > 0 && c.score != null && Number.isFinite(score) && (
                  <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-track)]">
                    <div className="h-full rounded-full bg-[var(--brand)]" style={{width: `${Math.max(0, Math.min(100, score / max * 100))}%`}} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  return (
    <div className="study-pane">
      <div className="min-w-0 space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold leading-snug">成绩查询</h1>
          {summary && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] tabular-nums">
              <span>已获学分 <strong>{summary.earnedCredits.toFixed(1)}</strong></span>
              <span className="text-[var(--text-secondary)]">通过 / 未通过</span>
              <span className="font-semibold">{summary.passedCourses} / {summary.failedCourses} 门</span>
            </div>
          )}
        </header>
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <select
            name="gradeTerm"
            aria-label="筛选成绩学期"
            value={termCode}
            onChange={(e) => {
              setTermCode(e.target.value);
              setNatureFilter("");
            }}
            className="ui-select w-full sm:order-[-2] sm:w-44 sm:shrink-0"
          >
            <option value="">全部学期</option>
            {terms.map((t) => (
              <option key={t.code} value={t.code}>
                {t.name}
              </option>
            ))}
          </select>

          <div className="relative min-w-0 flex-1">
            <IconSearch
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              name="gradeKeyword"
              aria-label="搜索课程名或代码"
              type="search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索课程名称"
              className="ui-input w-full pr-3 pl-9"
            />
          </div>

          {natures.length > 1 && (
            <select className="ui-select min-w-0 sm:order-[-1] sm:max-w-36" aria-label="按课程性质筛选" value={natureFilter} onChange={(e) => setNatureFilter(e.target.value)}>
              <option value="">全部性质</option>
              {natures.map((nature) => <option key={nature}>{nature}</option>)}
            </select>
          )}
        </div>

        {error && <ErrorBanner message={error} onRetry={loadGrades} />}

      <Card className="overflow-hidden p-0!">
          {loading ? (
            <div className="py-12 text-center text-sm text-[var(--text-muted)]">正在加载成绩…</div>
          ) : visibleItems.length === 0 ? (
            <div className="p-5">
              <EmptyState title="暂无符合条件的成绩记录" />
            </div>
          ) : (
            <div>
              {groupedByTerm.map(([termKey, rows]) => {
                const termCredits = rows.reduce((s, r) => s + r.credit, 0);
                return (
                  <section key={termKey} className="border-b border-[var(--border-subtle)] last:border-b-0">
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-4 py-2 text-xs font-medium text-[var(--text-secondary)] sm:px-5">
                      <span>{formatTermLabel(termKey)}</span>
                      <span className="tabular-nums text-[var(--text-muted)]">
                        {rows.length} 门 · {termCredits.toFixed(1)} 学分
                      </span>
                    </div>

                    {/* Desktop Multi-Column Table (Stitch 03.05) */}
                    {tableView ? (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-sm [&_th]:whitespace-nowrap">
                          <thead>
                            <tr className="border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-muted)]">
                              <th className="py-2.5 pl-5 pr-3 font-medium">课程名称</th>
                              <th className="px-3 py-2.5 font-medium">性质</th>
                              <th className="px-3 py-2.5 text-right font-medium">学分</th>
                              <th className="px-3 py-2.5 text-right font-medium">单科排名</th>
                              <th className="py-2.5 pl-3 pr-5 text-right font-medium">总评成绩</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-subtle)]">
                            {rows.map((item) => {
                              const rowId = item.id || `${item.term}-${item.courseCode}`;
                              const isActive = detailCourse?.id === rowId;
                              return (
                                <tr
                                  key={rowId}
                                  onClick={() => void openComponents(item)}
                                  className={`cursor-pointer transition-colors duration-150 ${
                                    isActive ? "bg-[var(--brand-soft)]" : "hover:bg-[var(--bg-hover)]"
                                  }`}
                                >
                                  <td className="py-3 pl-5 pr-3">
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        aria-expanded={isActive}
                                        aria-label={[
                                          item.courseName,
                                          item.rank
                                            ? `单科排名 ${item.rank}${item.rankTotal ? ` / ${item.rankTotal}` : ""}`
                                            : "",
                                        ]
                                          .filter(Boolean)
                                          .join(" · ")}
                                        className={`text-left ${
                                          isActive
                                            ? "font-semibold text-[var(--brand-ink)]"
                                            : "font-medium text-[var(--text-primary)]"
                                        }`}
                                      >
                                        {item.courseName}
                                      </button>
                                      {item.passed === false && <Badge tone="rose">未通过</Badge>}
                                    </div>
                                    {item.courseCode && (
                                      <div className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                                        {item.courseCode}
                                        {item.examAttempt ? ` · ${item.examAttempt}` : ""}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3 py-3 text-xs text-[var(--text-secondary)]">
                                    {item.courseNature || "—"}
                                  </td>
                                  <td className="px-3 py-3 text-right text-xs text-[var(--text-secondary)] tabular-nums">
                                    {item.credit.toFixed(1)}
                                  </td>
                                  <td className="px-3 py-3 text-right text-xs text-[var(--text-secondary)] tabular-nums">
                                    {item.rank != null && item.rank > 0
                                      ? `单科排名 ${item.rank}${
                                          item.rankTotal != null && item.rankTotal > 0
                                            ? ` / ${item.rankTotal}`
                                            : ""
                                        }`
                                      : "—"}
                                  </td>
                                  <td className="py-3 pl-3 pr-5 text-right tabular-nums">
                                    <span
                                      className={`text-base font-semibold ${scoreToneClass(
                                        item.score,
                                        item.passed
                                      )}`}
                                    >
                                      {item.score || "—"}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--border-subtle)]">
                        {rows.map((item) => {
                          const rowId = item.id || `${item.term}-${item.courseCode}`;
                          const isActive = detailCourse?.id === rowId;
                          return (
                            <button
                              key={rowId}
                              type="button"
                              onClick={() => void openComponents(item)}
                              className={`group flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-[background-color] duration-150 ${
                                isActive ? "bg-[var(--brand-soft)]" : "hover:bg-[var(--bg-hover)]"
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`truncate text-sm font-semibold ${
                                      isActive ? "text-[var(--brand-ink)]" : "text-[var(--text-primary)]"
                                    }`}
                                  >
                                    {item.courseName}
                                  </span>
                                  {item.passed === false && <Badge tone="rose">未通过</Badge>}
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                                  {item.courseNature && <span>{item.courseNature}</span>}
                                  {item.courseNature && <span aria-hidden="true">·</span>}
                                  <span>{item.credit.toFixed(1)} 学分</span>
                                  {item.rank != null && item.rank > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-medium text-[var(--text-secondary)]">
                                        单科排名 {item.rank}
                                        {item.rankTotal != null && item.rankTotal > 0
                                          ? ` / ${item.rankTotal}`
                                          : ""}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="flex shrink-0 items-center gap-2">
                                <div className="text-right tabular-nums">
                                  <div
                                    className={`text-lg font-semibold leading-tight ${scoreToneClass(
                                      item.score,
                                      item.passed
                                    )}`}
                                  >
                                    {item.score || "—"}
                                  </div>
                                </div>
                                <IconChevronRight
                                  size={16}
                                  className={
                                    isActive ? "text-[var(--brand-ink)]" : "text-[var(--text-muted)]"
                                  }
                                />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </Card>

      </div>
      {detailCourse && (
        <DetailPanel
          label={detailCourse.name}
          onClose={() => setDetailCourse(null)}
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-[var(--text-muted)]">评分组成明细</div>
              <h2 className="mt-0.5 break-words text-base font-semibold leading-snug text-[var(--text-primary)]">
                {detailCourse.name}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)] tabular-nums">
                {detailCourse.term && <span>{detailCourse.term}</span>}
                {detailCourse.credit != null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{detailCourse.credit.toFixed(1)} 学分</span>
                  </>
                )}
                {!wide && detailCourse.rank != null && detailCourse.rank > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      单科排名 {detailCourse.rank}
                      {detailCourse.rankTotal != null && detailCourse.rankTotal > 0
                        ? ` / ${detailCourse.rankTotal}`
                        : ""}
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {!wide && detailCourse.score && (
                <div className="rounded-lg border border-[var(--brand-soft-border)] bg-[var(--brand-soft)] px-3 py-1.5 text-center tabular-nums">
                  <div className="text-[11px] text-[var(--text-muted)]">总评</div>
                  <div
                    className={`text-base font-semibold leading-tight ${scoreToneClass(
                      detailCourse.score,
                      detailCourse.passed
                    )}`}
                  >
                    {detailCourse.score}
                  </div>
                </div>
              )}
              <ModalCloseButton onClick={() => setDetailCourse(null)} />
            </div>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
            {wide && (
              <div className="mb-6 flex items-center justify-between gap-3 rounded-xl bg-[var(--brand-soft)] p-4 text-xs tabular-nums">
                <div>总评成绩<strong className="mt-1 block text-3xl text-[var(--brand-ink)]">{detailCourse.score || "—"}</strong></div>
                {!!detailCourse.rank && detailCourse.rank > 0 && (
                  <div className="text-right">单科排名<strong className="mt-1 block text-lg">第 {detailCourse.rank}{detailCourse.rankTotal ? ` / ${detailCourse.rankTotal}` : ""}</strong></div>
                )}
              </div>
            )}
            {renderBreakdownBody()}
          </div>
        </DetailPanel>
      )}
    </div>
  );
}
