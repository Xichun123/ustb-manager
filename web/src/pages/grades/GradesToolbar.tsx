import { IconSearch } from "../../components/Icons";
import { GRADE_SORT_OPTIONS, type GradeSortMode } from "../../lib/grades";
import type { useCompositionState } from "../../lib/useDebounce";

export function GradesToolbar({
  keyword,
  onKeywordChange,
  compositionProps,
  countLabel,
  natures,
  natureFilter,
  onNatureFilterChange,
  sortMode,
  onSortModeChange,
}: {
  keyword: string;
  onKeywordChange: (keyword: string) => void;
  compositionProps: ReturnType<typeof useCompositionState>["compositionProps"];
  countLabel: string | null;
  natures: string[];
  natureFilter: string;
  onNatureFilterChange: (nature: string) => void;
  sortMode: GradeSortMode;
  onSortModeChange: (mode: GradeSortMode) => void;
}) {
  return (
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
          onChange={(e) => onKeywordChange(e.target.value)}
          placeholder="搜索课程名称"
          className="ui-input w-full pr-3 pl-9"
        />
      </div>

      {countLabel && (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{countLabel}</span>
      )}

      {(natures.length > 1 || natureFilter) && (
        <select
          className="ui-select min-w-0 max-w-full sm:max-w-40"
          aria-label="按课程性质筛选"
          value={natureFilter}
          onChange={(e) => onNatureFilterChange(e.target.value)}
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
        onChange={(e) => onSortModeChange(e.target.value as GradeSortMode)}
      >
        {GRADE_SORT_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}
