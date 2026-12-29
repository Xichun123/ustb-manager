import { useState } from "react";
import { ActionIcon, Menu, NativeSelect, Popover, Tooltip } from "@mantine/core";
import { Clock3, MoreHorizontal } from "lucide-react";
import { Button } from "../../components/ui/button";
import {
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconRefresh,
} from "../../components/Icons";
import type { TermOption } from "../../lib/transport";
import { cn } from "../../lib/utils";

const MAX_WEEK = 25;
const WEEK_NUMBERS = Array.from({ length: MAX_WEEK }, (_, idx) => idx + 1);

export function ScheduleControls({
  terms,
  termKey,
  onSelectTerm,
  week,
  currentWeek,
  isCurrentTerm,
  allWeeks,
  onSelectWeek,
  onAllWeeksChange,
  canExport,
  exporting,
  onExport,
  unscheduledCount,
  onShowUnscheduled,
  loading,
  onRefresh,
}: {
  terms: TermOption[];
  termKey: string;
  onSelectTerm: (code: string) => void;
  week: number;
  currentWeek: number | null;
  isCurrentTerm: boolean;
  allWeeks: boolean;
  onSelectWeek: (week: number) => void;
  onAllWeeksChange: (allWeeks: boolean) => void;
  canExport: boolean;
  exporting: boolean;
  onExport: () => void;
  unscheduledCount: number;
  onShowUnscheduled: () => void;
  loading: boolean;
  onRefresh: () => void;
}) {
  const [weekPickerOpen, setWeekPickerOpen] = useState(false);

  const selectWeek = (targetWeek: number) => {
    onSelectWeek(targetWeek);
    setWeekPickerOpen(false);
  };

  const awayFromThisWeek =
    isCurrentTerm && currentWeek != null && (week !== currentWeek || allWeeks);

  const hasMoreActions = canExport || unscheduledCount > 0;

  return (
    <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <NativeSelect
        name="scheduleTerm"
        aria-label="选择学期"
        size="sm"
        radius="lg"
        rightSectionWidth={24}
        disabled={terms.length === 0}
        value={termKey}
        onChange={(e) => onSelectTerm(e.currentTarget.value)}
        data={terms.map((t) => ({ value: `${t.year}-${t.semester}`, label: t.name }))}
        className="w-full min-w-0 sm:w-auto sm:min-w-[11rem]"
        styles={{
          input: {
            fontSize: "13px",
            paddingInlineStart: "10px",
            paddingInlineEnd: "24px",
          },
        }}
      />

      <div className="flex items-center gap-2 sm:shrink-0">
        <div className="flex min-w-0 flex-1 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:flex-none">
          <ActionIcon
            variant="subtle"
            color="gray"
            size={32}
            radius="md"
            aria-label="上一周"
            disabled={allWeeks || week <= 1}
            onClick={() => selectWeek(week - 1)}
            className="text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] max-sm:size-11 max-sm:min-h-11 max-sm:min-w-11"
          >
            <IconChevronLeft size={15} />
          </ActionIcon>

          <Popover
            opened={weekPickerOpen}
            onChange={setWeekPickerOpen}
            position="bottom"
            radius={16}
            shadow="lg"
            width={284}
          >
            <Popover.Target>
              <button
                type="button"
                aria-haspopup={undefined}
                onClick={() => setWeekPickerOpen((v) => !v)}
                className={cn(
                  "inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold whitespace-nowrap transition-colors duration-150 ease-out sm:h-8 sm:min-h-8 sm:min-w-[5.5rem] sm:flex-none",
                  allWeeks
                    ? "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                )}
              >
                <span className="sm:hidden">{allWeeks ? "整学期" : `第 ${week} 周`}</span>
                <span className="hidden sm:inline">第 {week} 周</span>
                <IconChevronDown
                  size={13}
                  className={cn(
                    "transition-transform duration-150 ease-out",
                    weekPickerOpen && "rotate-180"
                  )}
                />
              </button>
            </Popover.Target>

            <Popover.Dropdown aria-label="选择教学周" className="p-3.5">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h2 className="text-[13px] font-semibold text-[var(--text-primary)]">选择教学周</h2>
                <Button
                  variant="link"
                  size="sm"
                  onClick={() => {
                    onAllWeeksChange(!allWeeks);
                    setWeekPickerOpen(false);
                  }}
                  className="sm:hidden"
                >
                  {allWeeks ? `回到第 ${week} 周` : "查看整学期"}
                </Button>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {WEEK_NUMBERS.map((n) => {
                  const thisWeek = isCurrentTerm && currentWeek === n;
                  const selectedWeek = !allWeeks && week === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-label={`跳至第 ${n} 周${thisWeek ? "（本周）" : ""}`}
                      aria-current={selectedWeek ? "true" : undefined}
                      onClick={() => selectWeek(n)}
                      className={cn(
                        "flex h-11 items-center justify-center rounded-xl text-[13px] font-medium tabular-nums transition-colors duration-150 ease-out sm:h-9",
                        selectedWeek
                          ? "bg-[var(--brand-solid)] font-semibold text-white"
                          : thisWeek
                            ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                            : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                      )}
                    >
                      {n}
                    </button>
                  );
                })}
              </div>
              {isCurrentTerm && currentWeek != null && (
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-muted)]">
                  <span>本周 · 第 {currentWeek} 周</span>
                  {awayFromThisWeek && (
                    <Button variant="link" size="sm" onClick={() => selectWeek(currentWeek)}>
                      回到本周
                    </Button>
                  )}
                </div>
              )}
            </Popover.Dropdown>
          </Popover>

          <ActionIcon
            variant="subtle"
            color="gray"
            size={32}
            radius="md"
            aria-label="下一周"
            disabled={allWeeks || week >= MAX_WEEK}
            onClick={() => selectWeek(week + 1)}
            className="text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] max-sm:size-11 max-sm:min-h-11 max-sm:min-w-11"
          >
            <IconChevronRight size={15} />
          </ActionIcon>
        </div>

        {awayFromThisWeek && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => selectWeek(currentWeek)}
            className="hidden sm:inline-flex"
          >
            本周
          </Button>
        )}

        <Button
          variant={allWeeks ? "default" : "outline"}
          size="sm"
          aria-pressed={allWeeks}
          onClick={() => onAllWeeksChange(true)}
          className="hidden sm:inline-flex"
        >
          整学期
        </Button>

        {hasMoreActions && (
          <Menu position="bottom-end" width={196} radius={16} shadow="lg" offset={6}>
            <Menu.Target>
              <ActionIcon
                variant="default"
                size={36}
                radius="lg"
                aria-label="更多课表操作"
                className="border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] max-sm:size-11 max-sm:min-h-11 max-sm:min-w-11"
              >
                <MoreHorizontal size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown className="p-1.5">
              {canExport && (
                <Menu.Item
                  disabled={exporting}
                  onClick={onExport}
                  leftSection={<IconDownload size={15} />}
                  className="rounded-lg text-[13px] font-medium text-[var(--text-primary)]"
                >
                  {exporting ? "导出中…" : "导出日历"}
                </Menu.Item>
              )}
              {unscheduledCount > 0 && (
                <Menu.Item
                  onClick={onShowUnscheduled}
                  leftSection={<Clock3 size={15} />}
                  className="rounded-lg text-[13px] font-medium text-[var(--text-primary)]"
                >
                  {unscheduledCount} 门未排时间
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        )}

        <Tooltip label="刷新课表">
          <Button
            variant="outline"
            size="icon"
            aria-label="刷新课表"
            disabled={loading}
            onClick={onRefresh}
          >
            <IconRefresh size={16} className={loading ? "motion-safe:animate-spin" : ""} />
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
