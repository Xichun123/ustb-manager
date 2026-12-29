import { NativeSelect, TextInput } from "@mantine/core";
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
      <div className="min-w-0 flex-1 basis-40 max-sm:basis-full">
        <TextInput
          name="gradeKeyword"
          aria-label="搜索课程名称"
          type="search"
          size="sm"
          radius="lg"
          leftSection={<IconSearch size={15} className="text-[var(--text-muted)]" />}
          value={keyword}
          {...compositionProps}
          onChange={(e) => onKeywordChange(e.currentTarget.value)}
          placeholder="搜索课程名称"
        />
      </div>

      {countLabel && (
        <span className="shrink-0 text-xs font-medium text-[var(--text-muted)] tabular-nums">
          {countLabel}
        </span>
      )}

      {(natures.length > 1 || natureFilter) && (
        <NativeSelect
          aria-label="按课程性质筛选"
          size="sm"
          radius="lg"
          value={natureFilter}
          onChange={(e) => onNatureFilterChange(e.currentTarget.value)}
          data={[
            { value: "", label: "全部性质" },
            ...natures.map((nature) => ({ value: nature, label: nature })),
          ]}
          className="min-w-[8.5rem] max-w-full max-sm:flex-1 sm:w-36"
        />
      )}

      <NativeSelect
        aria-label="成绩排序方式"
        size="sm"
        radius="lg"
        value={sortMode}
        onChange={(e) => onSortModeChange(e.currentTarget.value as GradeSortMode)}
        data={GRADE_SORT_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label }))}
        className="min-w-[8.5rem] max-w-full max-sm:flex-1 sm:w-40"
      />
    </div>
  );
}
