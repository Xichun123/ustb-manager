import type { CompositionEventHandler } from "react";
import type { SelectionContext } from "../../lib/transport";
import {
  ANY_FREE_TIME,
  type FreeTimeFilter,
  type SelectionSortMode,
} from "../../lib/selection";
import { WEEKDAYS } from "../../lib/schedule";
import { Card } from "../../components/UI";
import { Button } from "../../components/ui/button";
import { IconFilter, IconSearch } from "../../components/Icons";

export interface SelectionFiltersProps {
  ctx: SelectionContext | null;
  keyword: string;
  onKeywordChange: (value: string) => void;
  compositionProps: {
    onCompositionStart: CompositionEventHandler<HTMLInputElement>;
    onCompositionEnd: CompositionEventHandler<HTMLInputElement>;
  };
  college: string;
  onCollegeChange: (value: string) => void;
  category: string;
  onCategoryChange: (value: string) => void;
  campus: string;
  onCampusChange: (value: string) => void;
  time: FreeTimeFilter;
  onTimeChange: (next: FreeTimeFilter) => void;
  onlyAvailable: boolean;
  onOnlyAvailableChange: (value: boolean) => void;
  sort: SelectionSortMode;
  onSortChange: (value: SelectionSortMode) => void;
  mobileFiltersOpen: boolean;
  onToggleMobileFilters: () => void;
  activeFilterCount: number;
  onClearFilters: () => void;
}

export function SelectionFilters({
  ctx,
  keyword,
  onKeywordChange,
  compositionProps,
  college,
  onCollegeChange,
  category,
  onCategoryChange,
  campus,
  onCampusChange,
  time,
  onTimeChange,
  onlyAvailable,
  onOnlyAvailableChange,
  sort,
  onSortChange,
  mobileFiltersOpen,
  onToggleMobileFilters,
  activeFilterCount,
  onClearFilters,
}: SelectionFiltersProps) {
  const periods = ctx?.periodNumbers ?? [];
  const totalConditionCount =
    activeFilterCount +
    (keyword.trim() ? 1 : 0) +
    (onlyAvailable ? 1 : 0) +
    (sort !== "default" ? 1 : 0);

  return (
    <Card className="p-3 sm:p-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))]">
        <div className="col-span-full flex min-w-0 items-center gap-2 lg:col-span-1">
          <div className="relative min-w-0 flex-1">
            <IconSearch
              size={16}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground max-[360px]:left-2.5"
            />
            <input
              name="selectionKeyword"
              aria-label="搜索课程"
              type="search"
              value={keyword}
              onChange={(event) => onKeywordChange(event.target.value)}
              {...compositionProps}
              placeholder="课程名 / 代码 / 教师"
              className="ui-input w-full pr-3 pl-9 max-[360px]:pr-2 max-[360px]:pl-8 max-[360px]:placeholder:text-xs"
            />
          </div>
          <Button
            variant={
              mobileFiltersOpen || activeFilterCount || onlyAvailable || sort !== "default"
                ? "secondary"
                : "outline"
            }
            size="sm"
            aria-expanded={mobileFiltersOpen}
            onClick={onToggleMobileFilters}
            className="min-h-11 sm:hidden"
          >
            <IconFilter size={15} />
            筛选
          </Button>
        </div>

        <div className={mobileFiltersOpen ? "contents" : "hidden sm:contents"}>
          {[
            {
              name: "selectionCollege",
              label: "学院",
              value: college,
              set: onCollegeChange,
              options: ctx?.colleges,
            },
            {
              name: "selectionCategory",
              label: "课程类别",
              value: category,
              set: onCategoryChange,
              options: ctx?.categories,
            },
            {
              name: "selectionCampus",
              label: "校区",
              value: campus,
              set: onCampusChange,
              options: ctx?.campuses,
            },
          ].map((filter) => (
            <select
              key={filter.name}
              name={filter.name}
              aria-label={`筛选${filter.label}`}
              value={filter.value}
              onChange={(event) => filter.set(event.target.value)}
              className="ui-select min-w-0 first:col-span-full max-[360px]:col-span-full sm:first:col-span-1"
            >
              <option value="">全部{filter.label}</option>
              {filter.options?.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name}
                </option>
              ))}
            </select>
          ))}
        </div>
      </div>

      <div
        className={`mt-2.5 flex flex-col gap-2.5 border-t border-[var(--border-subtle)] pt-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between ${
          mobileFiltersOpen ? "flex" : "hidden sm:flex"
        }`}
      >
        {periods.length > 0 && (
          <fieldset className="min-w-0">
            <legend className="sr-only">按空闲时间筛选</legend>
            <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
              <span className="hidden text-xs font-medium text-muted-foreground sm:inline">
                空闲时段
              </span>
              <label className="col-span-2 min-w-0">
                <span className="sr-only">空闲星期</span>
                <select
                  name="freeWeekday"
                  aria-label="空闲星期"
                  className="ui-select w-full sm:w-28"
                  value={time.freeWeekday}
                  onChange={(e) =>
                    onTimeChange(
                      +e.target.value
                        ? { ...time, freeWeekday: +e.target.value }
                        : ANY_FREE_TIME
                    )
                  }
                >
                  <option value={0}>不限星期</option>
                  {WEEKDAYS.map((day, i) => (
                    <option key={day} value={i + 1}>
                      {day}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-0">
                <span className="sr-only">起始节次</span>
                <select
                  name="freeStartPeriod"
                  aria-label="起始节次"
                  className="ui-select w-full sm:w-28"
                  value={time.freeStartPeriod}
                  disabled={!time.freeWeekday}
                  onChange={(e) => {
                    const start = Number(e.target.value);
                    onTimeChange({
                      ...time,
                      freeStartPeriod: start,
                      freeEndPeriod:
                        start && time.freeEndPeriod >= start ? time.freeEndPeriod : 0,
                    });
                  }}
                >
                  <option value={0}>起始节次</option>
                  {periods.map((p) => (
                    <option key={p} value={p}>
                      第 {p} 节
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-0">
                <span className="sr-only">结束节次</span>
                <select
                  name="freeEndPeriod"
                  aria-label="结束节次"
                  className="ui-select w-full sm:w-28"
                  value={time.freeEndPeriod}
                  disabled={!time.freeStartPeriod}
                  onChange={(e) =>
                    onTimeChange({ ...time, freeEndPeriod: Number(e.target.value) })
                  }
                >
                  <option value={0}>结束节次</option>
                  {periods
                    .filter((p) => p >= time.freeStartPeriod)
                    .map((p) => (
                      <option key={p} value={p}>
                        第 {p} 节
                      </option>
                    ))}
                </select>
              </label>
              {time.freeWeekday > 0 && (
                <button
                  type="button"
                  onClick={() => onTimeChange(ANY_FREE_TIME)}
                  className="min-h-8.5 rounded-lg px-2.5 text-xs font-medium text-[var(--brand-ink)] hover:bg-[var(--brand-soft)]"
                >
                  清除时间
                </button>
              )}
            </div>
          </fieldset>
        )}

        <div className="flex flex-wrap items-center gap-2.5 sm:ml-auto">
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-1 text-xs font-medium text-[var(--text-secondary)] select-none hover:text-[var(--text-primary)]">
            <input
              type="checkbox"
              name="onlyAvailable"
              checked={onlyAvailable}
              onChange={(e) => onOnlyAvailableChange(e.target.checked)}
              className="size-4 cursor-pointer accent-[var(--brand)]"
            />
            <span>仅看有余量</span>
          </label>
          <select
            name="selectionSort"
            aria-label="本页排序方式"
            value={sort}
            onChange={(e) => onSortChange(e.target.value as SelectionSortMode)}
            className="ui-select min-w-0 flex-1 sm:w-32 sm:flex-none"
          >
            <option value="default">默认排序</option>
            <option value="remaining">余量优先</option>
            <option value="credits">学分由高到低</option>
          </select>
        </div>
      </div>

      {totalConditionCount > 0 && (
        <div className="mt-2 flex items-center justify-between gap-3 border-t pt-2 text-xs text-muted-foreground">
          <span>已选 {totalConditionCount} 项筛选条件</span>
          <Button variant="link" size="sm" onClick={onClearFilters}>
            清除筛选
          </Button>
        </div>
      )}
    </Card>
  );
}
