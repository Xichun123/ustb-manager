import type { CompositionEventHandler } from "react";
import { Checkbox, Divider, NativeSelect, Popover, TextInput } from "@mantine/core";
import type { SelectionContext } from "../../lib/transport";
import {
  ANY_FREE_TIME,
  type FreeTimeFilter,
  type SelectionSortMode,
} from "../../lib/selection";
import { WEEKDAYS } from "../../lib/schedule";
import { Badge, Modal, ModalCloseButton, ModalTitle, useMedia } from "../../components/UI";
import { Button } from "../../components/ui/button";
import { IconClose, IconFilter, IconSearch } from "../../components/Icons";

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
  const hasAnyResettable =
    activeFilterCount > 0 || keyword.trim() !== "" || onlyAvailable;

  const collegeName = college
    ? ctx?.colleges.find((opt) => opt.code === college)?.name || college
    : "";
  const categoryName = category
    ? ctx?.categories.find((opt) => opt.code === category)?.name || category
    : "";
  const campusName = campus
    ? ctx?.campuses.find((opt) => opt.code === campus)?.name || campus
    : "";
  const timeLabel =
    time.freeWeekday > 0
      ? `${WEEKDAYS[time.freeWeekday - 1]}${
          time.freeStartPeriod > 0
            ? ` 第 ${time.freeStartPeriod}${time.freeEndPeriod > time.freeStartPeriod ? `–${time.freeEndPeriod}` : ""} 节`
            : ""
        }`
      : "";
  const sortLabel =
    sort === "remaining" ? "余量优先" : sort === "credits" ? "学分由高到低" : "";

  const activeChips: { key: string; label: string; tone: "brand" | "neutral"; onClear: () => void }[] = [];
  if (collegeName) {
    activeChips.push({
      key: "college",
      label: collegeName,
      tone: "brand",
      onClear: () => onCollegeChange(""),
    });
  }
  if (categoryName) {
    activeChips.push({
      key: "category",
      label: categoryName,
      tone: "brand",
      onClear: () => onCategoryChange(""),
    });
  }
  if (campusName) {
    activeChips.push({
      key: "campus",
      label: campusName,
      tone: "brand",
      onClear: () => onCampusChange(""),
    });
  }
  if (timeLabel) {
    activeChips.push({
      key: "time",
      label: timeLabel,
      tone: "brand",
      onClear: () => onTimeChange(ANY_FREE_TIME),
    });
  }
  if (sortLabel) {
    activeChips.push({
      key: "sort",
      label: sortLabel,
      tone: "neutral",
      onClear: () => onSortChange("default"),
    });
  }

  const filterFields = (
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
            label: {
              fontSize: "12px",
              fontWeight: 500,
              color: "var(--text-secondary)",
              marginBottom: "4px",
            },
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
            label: {
              fontSize: "12px",
              fontWeight: 500,
              color: "var(--text-secondary)",
              marginBottom: "4px",
            },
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
            label: {
              fontSize: "12px",
              fontWeight: 500,
              color: "var(--text-secondary)",
              marginBottom: "4px",
            },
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
            label: {
              fontSize: "12px",
              fontWeight: 500,
              color: "var(--text-secondary)",
              marginBottom: "4px",
            },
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
                  className="-mx-2 inline-flex min-h-11 items-center px-2 text-xs font-medium text-[var(--brand-ink)] hover:underline sm:mx-0 sm:min-h-7 sm:px-1"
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
    </div>
  );

  const filterFooter = (
    <>
      <Button
        variant="ghost"
        size="sm"
        disabled={!hasAnyResettable}
        onClick={onClearFilters}
      >
        重置条件
      </Button>
      <Button size="sm" onClick={() => onFiltersOpenChange(false)}>
        完成
      </Button>
    </>
  );

  const filterButton = (
    <Button
      variant={filtersOpen || activeFilterCount > 0 ? "secondary" : "outline"}
      size="sm"
      aria-expanded={filtersOpen}
      onClick={() => onFiltersOpenChange(!filtersOpen)}
      className="min-h-11 gap-1.5 md:min-h-9.5"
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
    <div className="space-y-2.5">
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

        <div className="flex items-center gap-2.5 sm:gap-3">
          <Checkbox
            name="onlyAvailable"
            size="xs"
            radius="sm"
            label="仅看有余量"
            checked={onlyAvailable}
            onChange={(e) => onOnlyAvailableChange(e.currentTarget.checked)}
            className="flex min-h-11 items-center sm:min-h-9.5"
            styles={{
              body: { alignItems: "center", minHeight: "inherit" },
              labelWrapper: { display: "flex", alignItems: "center", minHeight: "inherit" },
              label: {
                display: "inline-flex",
                alignItems: "center",
                minHeight: "inherit",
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
              {filtersOpen && (
                <Modal scrollable={false} onClose={() => onFiltersOpenChange(false)}>
                  <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 pt-1 pb-3">
                    <ModalTitle>筛选课程</ModalTitle>
                    <ModalCloseButton onClick={() => onFiltersOpenChange(false)} />
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
                    {filterFields}
                  </div>
                  <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-4 py-3">
                    {filterFooter}
                  </div>
                </Modal>
              )}
            </>
          ) : (
            <Popover
              opened={filtersOpen}
              onChange={onFiltersOpenChange}
              position="bottom-end"
              width={440}
              radius={16}
              shadow="lg"
              offset={8}
            >
              <Popover.Target>{filterButton}</Popover.Target>
              <Popover.Dropdown className="space-y-4 p-4">
                {filterFields}
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                  {filterFooter}
                </div>
              </Popover.Dropdown>
            </Popover>
          )}
        </div>
      </div>

      {activeFilterCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-xs text-[var(--text-muted)]">
          <div className="flex flex-wrap items-center gap-2">
            <span>已选 {activeFilterCount} 项筛选</span>
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                aria-label={`清除筛选：${chip.label}`}
                onClick={chip.onClear}
                className={
                  chip.tone === "brand"
                    ? "inline-flex min-h-11 items-center gap-1 rounded-full bg-[var(--brand-soft)] px-3 text-xs font-medium text-[var(--brand-ink)] transition-colors duration-150 ease-out hover:brightness-95 sm:min-h-7 sm:px-2.5"
                    : "inline-flex min-h-11 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 ease-out hover:bg-[var(--bg-hover)] sm:min-h-7 sm:px-2.5"
                }
              >
                <span className="max-w-44 truncate">{chip.label}</span>
                <IconClose size={12} aria-hidden="true" className="shrink-0" />
              </button>
            ))}
          </div>
          <Button variant="link" size="sm" onClick={onClearFilters}>
            清除筛选
          </Button>
        </div>
      )}
    </div>
  );
}
