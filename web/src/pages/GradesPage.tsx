import { useCallback, useMemo, useState } from "react";
import { useCompositionState, useDebouncedValue } from "../lib/useDebounce";
import {
  extractCourseNatures,
  gradeKey,
  groupGradesByTerm,
  type GradeSortMode,
} from "../lib/grades";
import { Card, EmptyState, ErrorBanner, SkeletonList, useMedia } from "../components/UI";
import { OfflineBanner } from "../components/OfflineBanner";
import { PaginationBar } from "../components/PaginationBar";
import { Button } from "../components/ui/button";
import { GradeDetails } from "./grades/GradeDetails";
import { GradeTermSection } from "./grades/GradeTermSection";
import { GradesSummaryCard } from "./grades/GradesSummaryCard";
import { GradesToolbar } from "./grades/GradesToolbar";
import { useGradesQuery } from "./grades/useGradesQuery";

export function GradesPage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [termCode, setTermCode] = useState("");
  const [keyword, setKeyword] = useState("");
  const [natureFilter, setNatureFilter] = useState("");
  const [sortMode, setSortMode] = useState<GradeSortMode>("default");
  const [pageNumber, setPageNumber] = useState(1);
  // A desktop preview follows the first result until the user picks or closes a row.
  const [picked, setPicked] = useState<string | null>();

  const { composing, compositionProps } = useCompositionState();
  const debouncedKeyword = useDebouncedValue(keyword, 280, composing);

  const wide = useMedia("(min-width: 64rem)");
  const tableView = useMedia("(min-width: 48rem)");

  const resetPicked = useCallback(() => setPicked(undefined), []);
  const { terms, summary, page, loading, error, totalPages, retry } = useGradesQuery({
    termCode,
    keyword: debouncedKeyword,
    pageNumber,
    onSessionExpired,
    onRequestStart: resetPicked,
  });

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

  let sectionStartIndex = 0;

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

        {summary && <GradesSummaryCard summary={summary} />}

        {summary?.offline && (
          <OfflineBanner
            compact
            message="学分与通过情况来自离线缓存。"
            onRetry={retry}
            loading={loading}
          />
        )}

        <GradesToolbar
          keyword={keyword}
          onKeywordChange={(next) => {
            setKeyword(next);
            setPageNumber(1);
          }}
          compositionProps={compositionProps}
          countLabel={
            !loading && !error && page
              ? natureFilter
                ? `本页 ${visibleItems.length} 条`
                : `共 ${page.total} 条`
              : null
          }
          natures={natures}
          natureFilter={natureFilter}
          onNatureFilterChange={(nature) => {
            setNatureFilter(nature);
            setPicked(undefined);
          }}
          sortMode={sortMode}
          onSortModeChange={setSortMode}
        />

        {error && <ErrorBanner message={error} onRetry={retry} />}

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
                  const startIndex = sectionStartIndex;
                  sectionStartIndex += rows.length;
                  return (
                    <GradeTermSection
                      key={termKey}
                      termKey={termKey}
                      rows={rows}
                      startIndex={startIndex}
                      tableView={tableView}
                      showPageScope={totalPages > 1}
                      activeId={activeId}
                      onPick={setPicked}
                    />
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
