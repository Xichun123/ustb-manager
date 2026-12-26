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
        const active = day === weekday;
        return (
          <button
            key={label}
            type="button"
            onClick={() => onChange(weekday)}
            aria-pressed={active}
            title={date}
            className={cn(
              "group flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-2xl py-2 text-xs transition-all duration-150",
              active
                ? "bg-[var(--brand)] text-white shadow-[0_2px_10px_rgba(0,113,227,0.28)]"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            )}
          >
            <span className={cn("text-[11px] font-medium", active && "text-white/85")}>
              {label}
            </span>
            {!!dayNumber && (
              <time
                dateTime={date}
                className={cn(
                  "text-[15px] font-semibold leading-tight tabular-nums",
                  active ? "text-white" : "text-[var(--text-primary)]"
                )}
              >
                {dayNumber}
                <span className="sr-only">日</span>
              </time>
            )}
            <span className="sr-only">{hasClass ? "有课" : "无课"}</span>
            <span
              aria-hidden="true"
              className={cn(
                "mt-0.5 size-1 rounded-full transition-opacity",
                hasClass
                  ? active
                    ? "bg-white"
                    : "bg-[var(--brand)]"
                  : "opacity-0"
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
