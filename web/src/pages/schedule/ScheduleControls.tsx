import { useState } from "react";
import { Button } from "../../components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../components/ui/popover";
import { IconChevronDown, IconChevronLeft, IconChevronRight } from "../../components/Icons";
import { SCHEDULE_SOURCES } from "../../lib/schedule";
import type { ScheduleKind } from "../../lib/transport";
import { cn } from "../../lib/utils";

const MAX_WEEK = 25;
const WEEK_NUMBERS = Array.from({ length: MAX_WEEK }, (_, idx) => idx + 1);

export function ScheduleControls({
  kind,
  onKindChange,
  week,
  currentWeek,
  isCurrentTerm,
  allWeeks,
  onSelectWeek,
  onAllWeeksChange,
}: {
  kind: ScheduleKind;
  onKindChange: (kind: ScheduleKind) => void;
  week: number;
  currentWeek: number | null;
  isCurrentTerm: boolean;
  allWeeks: boolean;
  onSelectWeek: (week: number) => void;
  onAllWeeksChange: (allWeeks: boolean) => void;
}) {
  const [weekPickerOpen, setWeekPickerOpen] = useState(false);

  const selectWeek = (targetWeek: number) => {
    onSelectWeek(targetWeek);
    setWeekPickerOpen(false);
  };

  const awayFromThisWeek =
    isCurrentTerm && currentWeek != null && (week !== currentWeek || allWeeks);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <fieldset className="line-tabs grid min-w-0 flex-1 grid-cols-3 @min-[37rem]:flex-none">
        <legend className="sr-only">课表类型</legend>
        {(Object.keys(SCHEDULE_SOURCES) as ScheduleKind[]).map((key) => (
          <label key={key} className="relative cursor-pointer">
            <input
              type="radio"
              name="scheduleKind"
              value={key}
              checked={kind === key}
              onChange={() => onKindChange(key)}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span className="whitespace-nowrap px-2">{SCHEDULE_SOURCES[key]}</span>
          </label>
        ))}
      </fieldset>
      <div className="flex w-full items-center gap-1.5 @min-[37rem]:w-auto">
        <div className="flex flex-1 items-center rounded-xl border bg-card p-0.5 shadow-xs">
          <Button
            variant="ghost"
            size="icon"
            aria-label="上一周"
            disabled={allWeeks || week <= 1}
            onClick={() => selectWeek(week - 1)}
          >
            <IconChevronLeft size={17} />
          </Button>
          <Popover open={weekPickerOpen} onOpenChange={setWeekPickerOpen}>
            {/* WKWebView exposes aria-haspopup as a combobox. Keep this disclosure a button. */}
            <PopoverTrigger asChild aria-haspopup={undefined}>
              <Button
                variant={allWeeks ? "ghost" : "secondary"}
                onClick={() => onAllWeeksChange(false)}
                className="min-w-20 flex-1 gap-1 px-2 text-xs font-semibold"
              >
                第 {week} 周
                <IconChevronDown
                  size={14}
                  className={cn("transition-transform", weekPickerOpen && "rotate-180")}
                />
              </Button>
            </PopoverTrigger>
            <PopoverContent aria-label="选择教学周" className="p-3">
              <h2 className="mb-3 text-sm font-semibold">选择教学周</h2>
              <div className="grid grid-cols-5 gap-1.5">
                {WEEK_NUMBERS.map((n) => {
                  const thisWeek = isCurrentTerm && currentWeek === n;
                  const selectedWeek = !allWeeks && week === n;
                  return (
                    <Button
                      key={n}
                      size="sm"
                      variant={selectedWeek ? "default" : "ghost"}
                      aria-label={`跳至第 ${n} 周${thisWeek ? "（本周）" : ""}`}
                      aria-current={selectedWeek ? "true" : undefined}
                      onClick={() => selectWeek(n)}
                      className={cn(
                        "min-h-10 px-0 text-sm",
                        !selectedWeek &&
                          (thisWeek ? "bg-secondary text-secondary-foreground" : "text-foreground")
                      )}
                    >
                      {n}
                    </Button>
                  );
                })}
              </div>
              {isCurrentTerm && currentWeek != null && (
                <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
                  本周 · 第 {currentWeek} 周
                  {awayFromThisWeek && (
                    <Button variant="link" size="sm" onClick={() => selectWeek(currentWeek)}>
                      回到本周
                    </Button>
                  )}
                </div>
              )}
            </PopoverContent>
          </Popover>
          <Button
            variant="ghost"
            size="icon"
            aria-label="下一周"
            disabled={allWeeks || week >= MAX_WEEK}
            onClick={() => selectWeek(week + 1)}
          >
            <IconChevronRight size={17} />
          </Button>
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
      </div>
    </div>
  );
}
