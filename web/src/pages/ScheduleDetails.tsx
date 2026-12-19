import { useEffect, useRef } from "react";
import { Badge, Modal } from "../components/UI";
import type { DisplayCourse } from "../lib/schedule";

export function ScheduleDetails({ courses, source, day, periods, onClose }: {
  courses: DisplayCourse[];
  source: string;
  day?: string;
  periods: { start: string; end: string }[];
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const trigger = document.activeElement;
    close.current?.focus({ preventScroll: true });
    return () => {
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, []);

  const title = [source, day, courses.length > 1 && `${courses.length} 条排课`].filter(Boolean).join(" · ");
  return (
    <Modal label={courses.length === 1 ? courses[0].courseName : title} onClose={onClose}
      className="flex max-h-[85dvh] w-full max-w-md flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-2 dark:border-slate-800">
        <h2 className="text-sm font-medium text-slate-600 dark:text-slate-300">{title}</h2>
        <button ref={close} type="button" onClick={onClose}
          className="min-h-11 shrink-0 rounded-lg px-3 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">关闭</button>
      </div>
      <div className="min-h-0 divide-y divide-slate-200 overflow-y-auto overscroll-contain dark:divide-slate-800"
        role="region" aria-label="课程详情" tabIndex={0}>
        {courses.map((course, index) => {
          const start = periods[course.startPeriod - 1]?.start;
          const end = periods[course.endPeriod - 1]?.end;
          return (
            <section key={index} className="space-y-3 py-4 last:pb-1">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="min-w-0 break-words font-semibold">{course.courseName}</h3>
                <Badge tone="indigo">
                  {course.weekday ? `第 ${course.startPeriod}–${course.endPeriod} 节` : "未排时间"}
                </Badge>
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm tabular-nums [&>dd]:min-w-0 [&>dd]:text-right [&>dd]:break-words [&>dt]:text-slate-600 dark:[&>dt]:text-slate-400">
                {course.origin && <><dt>课程来源</dt><dd>{course.origin}</dd></>}
                {start && end && <><dt>上课时间</dt><dd>{start}–{end}</dd></>}
                <dt>授课教师</dt><dd>{course.teacher || "—"}</dd>
                <dt>上课地点</dt><dd>{[course.campus, course.location].filter(Boolean).join(" · ") || "—"}</dd>
                <dt>教学周次</dt><dd>{course.weekText || "—"}</dd>
                {course.courseCode && <><dt>课程代码</dt><dd>{course.courseCode}</dd></>}
              </dl>
            </section>
          );
        })}
      </div>
    </Modal>
  );
}
