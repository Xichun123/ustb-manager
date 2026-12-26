import { WEEKDAYS } from "../lib/schedule";
import type { ScheduleResult } from "../lib/transport";
import { cn } from "../lib/utils";

export function WeekStrip({
  items,
  dates,
  day,
  onChange,
}: Pick<ScheduleResult, "items" | "dates"> & { day: number; onChange: (day: number) => void }) {
  const occupied = new Set(items.map((course) => course.weekday));
  return (
    <div className="grid grid-cols-7 gap-1 sm:gap-2" role="group" aria-label="按星期查看课程">
      {WEEKDAYS.map((label, index) => {
        const weekday = index + 1;
        const date = dates?.[String(weekday)];
        const dayNumber = date && Number(date.split("-").at(-1));
        const hasClass = occupied.has(weekday);
        return (
          <button
            key={label}
            type="button"
            onClick={() => onChange(weekday)}
            aria-pressed={day === weekday}
            title={date}
            className="group flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-accent aria-pressed:bg-primary aria-pressed:text-white"
          >
            <span>{label}</span>
            {!!dayNumber && (
              <time dateTime={date} className="text-base font-semibold leading-tight">
                {dayNumber}
                <span className="sr-only">日</span>
              </time>
            )}
            <span className="sr-only">{hasClass ? "有课" : "无课"}</span>
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 size-1 rounded-full",
                hasClass && "bg-[var(--brand-ink)] group-aria-pressed:bg-white"
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
