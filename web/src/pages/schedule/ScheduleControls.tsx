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

  const hasMoreMenu = canExport || unscheduledCount > 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <NativeSelect
        name="scheduleTerm"
        aria-label="选择学期"
        size="sm"
        radius="lg"
        disabled={terms.length === 0}
        value={termKey}
        onChange={(e) => onSelectTerm(e.currentTarget.value)}
        data={terms.map((t) => ({ value: `${t.year}-${t.semester}`, label: t.name }))}
        className="min-w-[11rem] flex-1 sm:flex-none"
      />

      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        <div className="flex flex-1 items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] sm:flex-none">
          <ActionIcon
            variant="subtle"
            color="gray"
            size={32}
            radius="md"
            aria-label="上一周"
            disabled={allWeeks || week <= 1}
            onClick={() => selectWeek(week - 1)}
            className="text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <IconChevronLeft size={16} />
          </ActionIcon>

          <Popover
            opened={weekPickerOpen}
            onChange={setWeekPickerOpen}
            position="bottom"
            radius={18}
            shadow="lg"
            width={280}
          >
            <Popover.Target>
              <button
                type="button"
                aria-haspopup={undefined}
                onClick={() => {
                  onAllWeeksChange(false);
                  setWeekPickerOpen((v) => !v);
                }}
                className={cn(
                  "inline-flex h-8 min-w-[5.5rem] flex-1 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors sm:flex-none",
                  allWeeks
                    ? "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                )}
              >
                <span>第 {week} 周</span>
                <IconChevronDown
                  size={13}
                  className={cn("transition-transform", weekPickerOpen && "rotate-180")}
                />
              </button>
            </Popover.Target>

            <Popover.Dropdown aria-label="选择教学周" className="p-3.5">
              <h2 className="mb-3 text-[13px] font-semibold text-[var(--text-primary)]">
                选择教学周
              </h2>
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
                        "flex h-9 items-center justify-center rounded-xl text-[13px] font-medium tabular-nums transition-colors",
                        selectedWeek
                          ? "bg-[var(--brand)] font-semibold text-white"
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
            className="text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          >
            <IconChevronRight size={16} />
          </ActionIcon>
        </div>

        {awayFromThisWeek && (
          <Button variant="outline" size="sm" onClick={() => selectWeek(currentWeek)}>
            本周
          </Button>
        )}

        <Button
          variant={allWeeks ? "default" : "outline"}
          size="sm"
          aria-pressed={allWeeks}
          onClick={() => onAllWeeksChange(true)}
        >
          整学期
        </Button>

        {hasMoreMenu && (
          <Menu position="bottom-end" width={192} radius={14} shadow="lg" offset={6}>
            <Menu.Target>
              <ActionIcon
                variant="default"
                size={36}
                radius="lg"
                aria-label="更多课表操作"
                className="border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <MoreHorizontal size={17} />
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
