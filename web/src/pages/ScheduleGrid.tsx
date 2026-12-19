import { slotsForDay, type DisplayCourse } from "../lib/schedule";
import type { ScheduleResult } from "../lib/transport";

export const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

const CARD_PALETTE = [
  "bg-indigo-50 border-indigo-200/80 text-indigo-900 dark:bg-indigo-950/60 dark:border-indigo-800/70 dark:text-indigo-100",
  "bg-sky-50 border-sky-200/80 text-sky-900 dark:bg-sky-950/60 dark:border-sky-800/70 dark:text-sky-100",
  "bg-emerald-50 border-emerald-200/80 text-emerald-900 dark:bg-emerald-950/60 dark:border-emerald-800/70 dark:text-emerald-100",
  "bg-amber-50 border-amber-200/80 text-amber-900 dark:bg-amber-950/60 dark:border-amber-800/70 dark:text-amber-100",
  "bg-violet-50 border-violet-200/80 text-violet-900 dark:bg-violet-950/60 dark:border-violet-800/70 dark:text-violet-100",
];

function colorForCourse(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return CARD_PALETTE[Math.abs(h) % CARD_PALETTE.length];
}

function originText(origin: DisplayCourse["origin"]) {
  return origin === "已选" ? "text-sky-900 dark:text-sky-200" : "text-amber-900 dark:text-amber-200";
}

function slotColor(courses: DisplayCourse[]) {
  const first = courses[0];
  if (!first.origin) return colorForCourse(first.courseName);
  if (courses.some((c) => c.origin !== first.origin)) {
    return "bg-slate-100 border-slate-300 text-slate-800 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100";
  }
  return first.origin === "已选" ? CARD_PALETTE[1] : CARD_PALETTE[3];
}

export function ScheduleGrid({ items, periods, dates, onSelect }: {
  items: DisplayCourse[];
  periods: ScheduleResult["periods"];
  dates: ScheduleResult["dates"];
  onSelect: (courses: DisplayCourse[]) => void;
}) {
  return (
    <>
      <p className="px-3 pt-3 text-center text-[13px] text-slate-600 @min-[732px]:hidden dark:text-slate-300">← 左右滑动查看整周课表 →</p>
      <div className="overflow-x-auto py-3 pr-3" role="region" aria-label="每周课程表" tabIndex={0}>
        <div className="grid min-w-[720px] grid-cols-[60px_repeat(7,minmax(0,1fr))] gap-1.5">
          <div className="sticky left-0 z-20 flex items-center justify-center bg-white text-xs text-slate-500 dark:bg-[#131924] dark:text-slate-400">节次</div>
          {WEEKDAYS.map((day, idx) => (
            <div key={day} className="py-1 text-center text-xs font-medium">
              {day}
              <div className="text-slate-500 tabular-nums dark:text-slate-400">
                {dates?.[String(idx + 1)]?.slice(5)}
              </div>
            </div>
          ))}
          <div className="sticky left-0 z-20 grid auto-rows-[60px] gap-1.5 bg-white text-center tabular-nums dark:bg-[#131924]">
            {periods.map((period) => (
              <div key={period.number} className="flex flex-col justify-center text-[11px] leading-4 text-slate-500 dark:text-slate-400">
                <strong className="text-sm text-slate-800 dark:text-slate-100">{period.number}</strong>
                {period.start && <span>{period.start}</span>}
                {period.end && <span>{period.end}</span>}
              </div>
            ))}
          </div>
          {WEEKDAYS.map((day, i) => (
            <div key={day} className="grid auto-rows-[60px] grid-cols-1 gap-1.5">
              {periods.map((period) => (
                <div key={period.number} style={{ gridArea: `${period.number} / 1` }}
                  className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/40" />
              ))}
              {slotsForDay(items, i + 1).map(({ start, end, courses }) => {
                const first = courses[0];
                const multiple = courses.length > 1;
                return (
                  <button
                    key={start}
                    type="button"
                    onClick={() => onSelect(courses)}
                    style={{ gridArea: `${start} / 1 / ${end + 1} / 2` }}
                    className={`z-10 flex min-w-0 flex-col justify-between overflow-hidden rounded-lg border p-1.5 text-left text-xs leading-tight hover:brightness-95 ${slotColor(courses)}`}
                  >
                    {multiple ? (
                      <>
                        {courses.slice(0, end > start ? 2 : 1).map((course, index) => (
                          <span key={index} className={`block w-full ${course.origin ? originText(course.origin) : ""}`}>
                            <span className="block truncate font-semibold">{course.courseName}</span>
                            {end > start && <span className="block truncate">{course.origin ?? course.weekText}</span>}
                          </span>
                        ))}
                        <span className="w-full truncate font-medium">共 {courses.length} 条排课 ›</span>
                      </>
                    ) : (
                      <>
                        <span className="line-clamp-2 font-semibold">{first.courseName}</span>
                        <span className="w-full truncate">{first.origin || first.location || first.teacher || first.weekText}</span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
