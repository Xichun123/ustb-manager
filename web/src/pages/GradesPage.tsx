import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type GradeComponent,
  type GradeItem,
  type GradePage,
  type GradeSummary,
  type TermOption,
} from "../lib/transport";
import { sessionCache } from "../lib/cache";
import { useCompositionState, useDebouncedValue } from "../lib/useDebounce";
import {
  GRADE_SORT_OPTIONS,
  extractCourseNatures,
  formatCourseRankDetail,
  gradeKey,
  groupGradesByTerm,
  scoreToneClass,
  type GradeSortMode,
} from "../lib/grades";
import {
  Badge,
  Card,
  DetailPanel,
  EmptyState,
  ErrorBanner,
  ModalCloseButton,
  ProgressBar,
  SkeletonList,
  useMedia,
} from "../components/UI";
import { OfflineBanner } from "../components/OfflineBanner";
import { PaginationBar } from "../components/PaginationBar";
import { BookOpenCheck, GraduationCap } from "lucide-react";
import { Button } from "../components/ui/button";
import { termLabel } from "../lib/schedule";
import { IconChevronRight, IconSearch } from "../components/Icons";

const TERMS_CACHE_KEY = "academic:terms";

function GradeDetails({
  course,
  onClose,
  onSessionExpired,
}: {
  course: GradeItem;
  onClose: () => void;
  onSessionExpired: () => void;
}) {
  const [components, setComponents] = useState<GradeComponent[]>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(undefined);
    void api
      .getGradeComponents(course.taskId, course.id, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setComponents(result);
      })
      .catch((cause) => {
        if (controller.signal.aborted || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) {
          onSessionExpired();
          return;
        }
        setError(getErrorMessage(cause, "暂时无法查询评分明细"));
      });
    return () => {
      controller.abort();
    };
  }, [course.id, course.taskId, attempt, onSessionExpired]);

  const rankDetail = formatCourseRankDetail(course.rank, course.rankTotal);

  return (
    <DetailPanel label={course.courseName} onClose={onClose}>
      <div className="border-b p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold leading-snug">{course.courseName}</h2>
            <p className="mt-1.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
              <span>{termLabel(course.term)}</span>
              <span>{course.credit.toFixed(1)} 学分</span>
            </p>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>
        <dl className="mt-5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <dt className="text-xs text-muted-foreground">教务总评成绩</dt>
            <dd className={`mt-1 text-3xl font-bold ${scoreToneClass(course.score, course.passed)}`}>
              {course.score || "—"}
            </dd>
          </div>
          {rankDetail && (
            <div className="text-right">
              <dt className="text-xs text-muted-foreground">单科排名</dt>
              <dd className="mt-1 text-base font-semibold tabular-nums">{rankDetail}</dd>
            </div>
          )}
        </dl>
      </div>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-5">
        <h3 className="text-sm font-semibold">评分组成明细</h3>
        {error ? (
          <ErrorBanner message={error} onRetry={() => setAttempt((number) => number + 1)} />
        ) : !components ? (
          <SkeletonList rows={3} label="正在查询评分明细…" className="px-0 py-1" />
        ) : !components.length ? (
          <EmptyState compact title="暂无评分组成明细" />
        ) : (
          <ul className="space-y-5">
            {components.map((part, index) => (
              <li key={index} className="space-y-2 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span>
                    <span>{part.name || "分项"}</span>
                    {part.weight != null && `（${part.weight}%）`}
                  </span>
                  <strong className="shrink-0 font-semibold tabular-nums">
                    {part.score ?? "—"}
                    {part.maxScore != null && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {" "}
                        / {part.maxScore}
                      </span>
                    )}
                  </strong>
                </div>
                {part.maxScore != null && part.maxScore > 0 && part.score != null && (
                  <ProgressBar label={part.name || "分项"} value={part.score} max={part.maxScore} />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </DetailPanel>
  );
}

export function GradesPage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [termCode, setTermCode] = useState("");
  const [keyword, setKeyword] = useState("");
  const [natureFilter, setNatureFilter] = useState("");
  const [sortMode, setSortMode] = useState<GradeSortMode>("default");
  const [summary, setSummary] = useState<GradeSummary | null>(null);
  const [page, setPage] = useState<GradePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const { composing, compositionProps } = useCompositionState();
  const debouncedKeyword = useDebouncedValue(keyword, 280, composing);

  const wide = useMedia("(min-width: 64rem)");
  const tableView = useMedia("(min-width: 48rem)");
  // A desktop preview follows the first result until the user picks or closes a row.
  const [picked, setPicked] = useState<string | null>();
  const [pageNumber, setPageNumber] = useState(1);
  const totalPages = page?.pageSize ? Math.ceil(page.total / page.pageSize) : 1;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    void sessionCache
      .getOrLoad(TERMS_CACHE_KEY, 5 * 60_000, () => api.getTerms(), { signal })
      .then((list) => {
        if (!signal.aborted) setTerms(list);
      })
      .catch((cause) => {
        if (signal.aborted || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) onSessionExpired();
      });

    void api
      .getGradeSummary({ signal })
      .then((res) => {
        if (!signal.aborted) setSummary(res);
      })
      .catch((cause) => {
        if (signal.aborted || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) onSessionExpired();
      });

    return () => {
      controller.abort();
    };
  }, [onSessionExpired, retryCount]);

  const selectedTerm = useMemo(
    () => terms.find((option) => option.code === termCode),
    [terms, termCode]
  );

  const requestSeq = useRef(0);
  const loadGrades = useCallback(
    (signal: AbortSignal) => {
      const id = ++requestSeq.current;
      setLoading(true);
      setError(null);
      return api
        .getGrades(
          selectedTerm?.year ?? "",
          selectedTerm?.semester ?? "",
          debouncedKeyword.trim(),
          pageNumber,
          100,
          { signal }
        )
        .then((res) => {
          if (!signal.aborted && id === requestSeq.current) setPage(res);
        })
        .catch((cause) => {
          if (signal.aborted || id !== requestSeq.current || isAbortError(cause)) return;
          if (isSessionExpiredError(cause)) {
            onSessionExpired();
            return;
          }
          setError(getErrorMessage(cause, "成绩加载失败，请重试"));
        })
        .finally(() => {
          if (!signal.aborted && id === requestSeq.current) setLoading(false);
        });
    },
    [selectedTerm, debouncedKeyword, pageNumber, onSessionExpired]
  );

  useEffect(() => {
    const controller = new AbortController();
    setPicked(undefined);
    void loadGrades(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadGrades, retryCount]);

  const natures = useMemo(
    () => extractCourseNatures(page?.items ?? [], natureFilter),
    [page, natureFilter]
  );

  const visibleItems = useMemo(() => {
    const items = page?.items ?? [];
    if (!natureFilter) return items;
    return items.filter((item) => item.courseNature?.trim() === natureFilter);
  }, [page, natureFilter]);

  const groupedByTerm = useMemo(
    () => groupGradesByTerm(visibleItems, sortMode),
    [visibleItems, sortMode]
  );

  const orderedItems = useMemo(
    () => groupedByTerm.flatMap(([, rows]) => rows),
    [groupedByTerm]
  );

  const detailCourse =
    picked === undefined && wide
      ? orderedItems[0]
      : orderedItems.find((item) => gradeKey(item) === picked);
  const activeId = detailCourse && gradeKey(detailCourse);

  function changePage(next: number) {
    setNatureFilter("");
    setPageNumber(next);
  }

  let runningRowIndex = 0;

  return (
    <div className="study-pane">
      <div className="min-w-0 space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h1>成绩查询</h1>
          <select
            name="gradeTerm"
            aria-label="筛选成绩学期"
            value={termCode}
            onChange={(e) => {
              setTermCode(e.target.value);
              setNatureFilter("");
              setPageNumber(1);
            }}
            className="ui-select max-w-full min-w-0 max-sm:max-w-[60%]"
          >
            <option value="">全部学期</option>
            {terms.map((t) => (
              <option key={t.code} value={t.code}>
                {t.name}
              </option>
            ))}
          </select>
        </header>

        {summary && (
          <Card className="grid grid-cols-2 gap-4 divide-x">
            <div className="flex items-center gap-3">
              <span className="hidden size-11 shrink-0 place-items-center rounded-xl bg-secondary text-secondary-foreground sm:grid">
                <GraduationCap size={23} />
              </span>
              <div>
                <span className="text-xs text-muted-foreground">累计已获学分</span>
                <strong className="mt-1 block text-2xl font-bold text-secondary-foreground tabular-nums">
                  {summary.earnedCredits.toFixed(1)}
                </strong>
              </div>
            </div>
            <div className="flex items-center gap-3 sm:pl-2">
              <span className="hidden size-11 shrink-0 place-items-center rounded-xl bg-[var(--ok-soft)] text-[var(--ok-text)] sm:grid">
                <BookOpenCheck size={22} />
              </span>
              <div>
                <span className="text-xs text-muted-foreground">
                  <span className="hidden sm:inline">累计</span>
                  <span>通过 / 未通过</span>
                </span>
                <strong className="mt-1 block text-xl font-bold tabular-nums sm:text-2xl">
                  {summary.passedCourses} / {summary.failedCourses} 门
                </strong>
              </div>
            </div>
          </Card>
        )}

        {summary?.offline && (
          <OfflineBanner
            compact
            message="学分与通过情况来自离线缓存。"
            onRetry={() => setRetryCount((n) => n + 1)}
            loading={loading}
          />
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-0 flex-1 basis-36">
            <IconSearch
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              name="gradeKeyword"
              aria-label="搜索课程名称"
              type="search"
              value={keyword}
              {...compositionProps}
              onChange={(e) => {
                setKeyword(e.target.value);
                setPageNumber(1);
              }}
              placeholder="搜索课程名称"
              className="ui-input w-full pr-3 pl-9"
            />
          </div>

          {!loading && !error && page && (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {natureFilter ? `本页 ${visibleItems.length} 条` : `共 ${page.total} 条`}
            </span>
          )}

          {(natures.length > 1 || natureFilter) && (
            <select
              className="ui-select min-w-0 max-w-full sm:max-w-40"
              aria-label="按课程性质筛选"
              value={natureFilter}
              onChange={(e) => {
                setNatureFilter(e.target.value);
                setPicked(undefined);
              }}
            >
              <option value="">全部性质</option>
              {natures.map((nature) => (
                <option key={nature}>{nature}</option>
              ))}
            </select>
          )}

          <select
            className="ui-select min-w-0 max-w-full sm:max-w-40"
            aria-label="成绩排序方式"
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as GradeSortMode)}
          >
            {GRADE_SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {error && <ErrorBanner message={error} onRetry={() => setRetryCount((n) => n + 1)} />}

        {!error && (
          <Card className="overflow-hidden p-0!">
            {loading ? (
              <SkeletonList rows={6} label="正在加载成绩…" />
            ) : visibleItems.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  title="暂无符合条件的成绩记录"
                  action={
                    (keyword || natureFilter || termCode || sortMode !== "default") && (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setKeyword("");
                          setTermCode("");
                          setSortMode("default");
                          changePage(1);
                        }}
                      >
                        清除筛选
                      </Button>
                    )
                  }
                />
              </div>
            ) : (
              <div>
                {groupedByTerm.map(([termKey, rows]) => {
                  const termCredits = rows.reduce((s, r) => s + r.credit, 0);
                  const sectionStartIndex = runningRowIndex;
                  runningRowIndex += rows.length;
                  return (
                    <section
                      key={termKey}
                      className={`border-b border-[var(--border-subtle)] last:border-b-0 ${
                        tableView && sectionStartIndex >= 12 ? "list-row-deferred" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-4 py-2 text-xs font-medium text-[var(--text-secondary)] sm:px-5">
                        <span>{termLabel(termKey)}</span>
                        <span className="tabular-nums text-[var(--text-muted)]">
                          {totalPages > 1 && "本页 "}
                          {rows.length} 门 · {termCredits.toFixed(1)} 学分
                        </span>
                      </div>

                      {tableView ? (
                        <div className="overflow-x-auto">
                          <table className="grades-table w-full border-collapse text-left text-sm [&_th]:whitespace-nowrap">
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
                                const rowId = gradeKey(item);
                                const isActive = activeId === rowId;
                                return (
                                  <tr
                                    key={rowId}
                                    onClick={() => setPicked(rowId)}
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
                                        <div className="mt-1 text-xs text-muted-foreground">
                                          {item.courseCode}
                                          {item.examAttempt ? ` · ${item.examAttempt}` : ""}
                                        </div>
                                      )}
                                    </td>
                                    <td className="px-3 py-3 text-xs text-[var(--text-secondary)]">
                                      <span className="inline-block w-max max-w-24">
                                        {item.courseNature || "—"}
                                      </span>
                                    </td>
                                    <td className="px-3 py-3 text-right text-xs text-[var(--text-secondary)] tabular-nums">
                                      {item.credit.toFixed(1)}
                                    </td>
                                    <td className="px-3 py-3 text-right text-xs whitespace-nowrap text-[var(--text-secondary)] tabular-nums">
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
                          {rows.map((item, idx) => {
                            const rowId = gradeKey(item);
                            const isActive = activeId === rowId;
                            const deferred = sectionStartIndex + idx >= 12;
                            return (
                              <button
                                key={rowId}
                                type="button"
                                onClick={() => setPicked(rowId)}
                                className={`group flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-[background-color] duration-150 ${
                                  isActive ? "bg-[var(--brand-soft)]" : "hover:bg-[var(--bg-hover)]"
                                } ${deferred ? "list-row-deferred" : ""}`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`break-words text-sm font-semibold ${
                                        isActive
                                          ? "text-[var(--brand-ink)]"
                                          : "text-[var(--text-primary)]"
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
                                      isActive
                                        ? "text-[var(--brand-ink)]"
                                        : "text-[var(--text-muted)]"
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
        )}

        {!loading && !error && (
          <PaginationBar
            page={pageNumber}
            totalPages={totalPages}
            label="成绩翻页"
            onPageChange={changePage}
          />
        )}
      </div>

      {!loading && !error && detailCourse && (
        <GradeDetails
          key={activeId}
          course={detailCourse}
          onClose={() => setPicked(null)}
          onSessionExpired={onSessionExpired}
        />
      )}
    </div>
  );
}
