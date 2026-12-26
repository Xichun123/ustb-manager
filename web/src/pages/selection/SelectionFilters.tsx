import type { CompositionEventHandler } from "react";
import { Checkbox, Divider, Drawer, NativeSelect, Popover, TextInput } from "@mantine/core";
import type { SelectionContext } from "../../lib/transport";
import {
  ANY_FREE_TIME,
  type FreeTimeFilter,
  type SelectionSortMode,
} from "../../lib/selection";
import { WEEKDAYS } from "../../lib/schedule";
import { Badge, Card, useMedia } from "../../components/UI";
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
  filtersOpen: boolean;
  onFiltersOpenChange: (open: boolean) => void;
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
  filtersOpen,
  onFiltersOpenChange,
  activeFilterCount,
  onClearFilters,
}: SelectionFiltersProps) {
  const isMobile = useMedia("(max-width: 47.999rem)");
  const periods = ctx?.periodNumbers ?? [];
  const totalConditionCount =
    activeFilterCount + (keyword.trim() ? 1 : 0) + (onlyAvailable ? 1 : 0);

  const filterFormBody = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NativeSelect
          name="selectionCollege"
          label="开课学院"
          aria-label="筛选学院"
          size="sm"
          radius="lg"
          value={college}
          onChange={(e) => onCollegeChange(e.currentTarget.value)}
          data={[
            { value: "", label: "全部学院" },
            ...(ctx?.colleges ?? []).map((opt) => ({ value: opt.code, label: opt.name })),
          ]}
          styles={{
            label: { fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "4px" },
          }}
        />
        <NativeSelect
          name="selectionCategory"
          label="课程类别"
          aria-label="筛选课程类别"
          size="sm"
          radius="lg"
          value={category}
          onChange={(e) => onCategoryChange(e.currentTarget.value)}
          data={[
            { value: "", label: "全部课程类别" },
            ...(ctx?.categories ?? []).map((opt) => ({ value: opt.code, label: opt.name })),
          ]}
          styles={{
            label: { fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "4px" },
          }}
        />
        <NativeSelect
          name="selectionCampus"
          label="校区"
          aria-label="筛选校区"
          size="sm"
          radius="lg"
          value={campus}
          onChange={(e) => onCampusChange(e.currentTarget.value)}
          data={[
            { value: "", label: "全部校区" },
            ...(ctx?.campuses ?? []).map((opt) => ({ value: opt.code, label: opt.name })),
          ]}
          styles={{
            label: { fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "4px" },
          }}
        />
        <NativeSelect
          name="selectionSort"
          label="本页排序"
          aria-label="本页排序方式"
          size="sm"
          radius="lg"
          value={sort}
          onChange={(e) => onSortChange(e.currentTarget.value as SelectionSortMode)}
          data={[
            { value: "default", label: "默认排序" },
            { value: "remaining", label: "余量优先" },
            { value: "credits", label: "学分由高到低" },
          ]}
          styles={{
            label: { fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "4px" },
          }}
        />
      </div>

      {periods.length > 0 && (
        <>
          <Divider color="var(--border-subtle)" />
          <fieldset className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <legend className="text-xs font-semibold text-[var(--text-secondary)]">
                按空闲时段筛选
              </legend>
              {time.freeWeekday > 0 && (
                <button
                  type="button"
                  onClick={() => onTimeChange(ANY_FREE_TIME)}
                  className="text-xs font-medium text-[var(--brand-ink)] hover:underline"
                >
                  清除时间
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <NativeSelect
                name="freeWeekday"
                aria-label="空闲星期"
                size="sm"
                radius="lg"
                value={String(time.freeWeekday)}
                onChange={(e) =>
                  onTimeChange(
                    +e.currentTarget.value
                      ? { ...time, freeWeekday: +e.currentTarget.value }
                      : ANY_FREE_TIME
                  )
                }
                data={[
                  { value: "0", label: "不限星期" },
                  ...WEEKDAYS.map((day, i) => ({ value: String(i + 1), label: day })),
                ]}
              />
              <NativeSelect
                name="freeStartPeriod"
                aria-label="起始节次"
                size="sm"
                radius="lg"
                disabled={!time.freeWeekday}
                value={String(time.freeStartPeriod)}
                onChange={(e) => {
                  const start = Number(e.currentTarget.value);
                  onTimeChange({
                    ...time,
                    freeStartPeriod: start,
                    freeEndPeriod:
                      start && time.freeEndPeriod >= start ? time.freeEndPeriod : 0,
                  });
                }}
                data={[
                  { value: "0", label: "起始节次" },
                  ...periods.map((p) => ({ value: String(p), label: `第 ${p} 节` })),
                ]}
              />
              <NativeSelect
                name="freeEndPeriod"
                aria-label="结束节次"
                size="sm"
                radius="lg"
                disabled={!time.freeStartPeriod}
                value={String(time.freeEndPeriod)}
                onChange={(e) =>
                  onTimeChange({ ...time, freeEndPeriod: Number(e.currentTarget.value) })
                }
                data={[
                  { value: "0", label: "结束节次" },
                  ...periods
                    .filter((p) => p >= time.freeStartPeriod)
                    .map((p) => ({ value: String(p), label: `第 ${p} 节` })),
                ]}
              />
            </div>
          </fieldset>
        </>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
        <Button
          variant="ghost"
          size="sm"
          disabled={totalConditionCount === 0}
          onClick={onClearFilters}
        >
          重置条件
        </Button>
        <Button size="sm" onClick={() => onFiltersOpenChange(false)}>
          完成
        </Button>
      </div>
    </div>
  );

  const filterButton = (
    <Button
      variant={filtersOpen || activeFilterCount > 0 ? "secondary" : "outline"}
      size="sm"
      aria-expanded={filtersOpen}
      onClick={() => onFiltersOpenChange(!filtersOpen)}
      className="min-h-9.5 gap-1.5"
    >
      <IconFilter size={14} />
      <span>筛选</span>
      {activeFilterCount > 0 && (
        <Badge tone="brand" className="px-1.5 py-0 text-[10px]">
          {activeFilterCount}
        </Badge>
      )}
    </Button>
  );

  return (
    <Card className="space-y-3 p-3.5 sm:px-5 sm:py-4">
      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
        <div className="min-w-0 flex-1 basis-48">
          <TextInput
            name="selectionKeyword"
            aria-label="搜索课程"
            type="search"
            size="sm"
            radius="lg"
            leftSection={<IconSearch size={15} className="text-[var(--text-muted)]" />}
            value={keyword}
            onChange={(event) => onKeywordChange(event.currentTarget.value)}
            {...compositionProps}
            placeholder="课程名 / 代码 / 教师"
          />
        </div>

        <div className="flex items-center gap-3">
          <Checkbox
            name="onlyAvailable"
            size="xs"
            radius="sm"
            label="仅看有余量"
            checked={onlyAvailable}
            onChange={(e) => onOnlyAvailableChange(e.currentTarget.checked)}
            styles={{
              label: {
                fontSize: "13px",
                fontWeight: 500,
                color: "var(--text-secondary)",
                cursor: "pointer",
                whiteSpace: "nowrap",
              },
            }}
          />

          {isMobile ? (
            <>
              {filterButton}
              <Drawer
                opened={filtersOpen}
                onClose={() => onFiltersOpenChange(false)}
                position="bottom"
                size="auto"
                withCloseButton={false}
                overlayProps={{ backgroundOpacity: 0.36, blur: 6 }}
                styles={{
                  content: {
                    borderRadius: "24px 24px 0 0",
                    maxHeight: "88dvh",
                  },
                  body: { padding: "16px 20px 24px" },
                }}
              >
                <div
                  aria-hidden="true"
                  className="mx-auto mb-3.5 h-1 w-9 rounded-full bg-[var(--border-strong)]"
                />
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">筛选课程</h2>
                </div>
                {filterFormBody}
              </Drawer>
            </>
          ) : (
            <Popover
              opened={filtersOpen}
              onChange={onFiltersOpenChange}
              position="bottom-end"
              width={440}
              radius={18}
              shadow="lg"
              offset={8}
            >
              <Popover.Target>{filterButton}</Popover.Target>
              <Popover.Dropdown className="p-4">{filterFormBody}</Popover.Dropdown>
            </Popover>
          )}
        </div>
      </div>

      {totalConditionCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>已选 {totalConditionCount} 项筛选条件</span>
            {time.freeWeekday > 0 && (
              <Badge tone="brand">
                {WEEKDAYS[time.freeWeekday - 1]}
                {time.freeStartPeriod > 0
                  ? ` 第 ${time.freeStartPeriod}${time.freeEndPeriod > time.freeStartPeriod ? `–${time.freeEndPeriod}` : ""} 节`
                  : ""}
              </Badge>
            )}
            {sort !== "default" && (
              <Badge tone="neutral">
                {sort === "remaining" ? "余量优先" : "学分由高到低"}
              </Badge>
            )}
          </div>
          <Button variant="link" size="sm" onClick={onClearFilters}>
            清除筛选
          </Button>
        </div>
      )}
    </Card>
  );
}
