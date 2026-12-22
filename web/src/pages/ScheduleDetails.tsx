import { useRef } from "react";
import { Badge, DetailPanel, ModalCloseButton } from "../components/UI";
import type { DisplayCourse } from "../lib/schedule";

export function ScheduleDetails({
  courses,
  source,
  day,
  periods,
  onClose,
}: {
  courses: DisplayCourse[];
  source: string;
  day?: string;
  periods: { start: string; end: string }[];
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const single = courses.length === 1;
  const heading = single ? courses[0].courseName : `${day ?? ""} 同格 ${courses.length} 条排课`.trim();
  const metaLine = [source, day, !single && `共 ${courses.length} 条排课`].filter(Boolean).join(" · ");

  return (
    <DetailPanel
      label={heading}
      onClose={onClose}
    >
      <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
        <div className="min-w-0">
          <div className="text-xs font-medium text-[var(--text-muted)]">{metaLine}</div>
          <h2 className="mt-0.5 break-words text-base font-semibold leading-snug text-[var(--text-primary)]">
            {heading}
          </h2>
        </div>
        <ModalCloseButton onClick={onClose} buttonRef={closeRef} />
      </div>

      <div
        className="min-h-0 divide-y divide-[var(--border-subtle)] overflow-y-auto overscroll-contain px-5 py-2"
        role="region"
        aria-label="课程详情"
        tabIndex={0}
      >
        {courses.map((course, index) => {
          const start = periods[course.startPeriod - 1]?.start;
          const end = periods[course.endPeriod - 1]?.end;
          return (
            <section key={index} className="space-y-3 py-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {!single ? (
                  <h3 className="min-w-0 break-words text-sm font-semibold text-[var(--text-primary)]">
                    {course.courseName}
                  </h3>
                ) : (
                  <span className="text-xs font-medium text-[var(--text-secondary)]">排课信息</span>
                )}
                <div className="flex items-center gap-1.5">
                  {!single && index === 0 && <Badge tone="rose">同格多课</Badge>}
                  {course.origin && (
                    <Badge tone={course.origin === "已选" ? "brand" : "amber"}>
                      {course.origin}
                    </Badge>
                  )}
                  <Badge tone="brand">
                    {course.weekday
                      ? `第 ${course.startPeriod}–${course.endPeriod} 节`
                      : "未排时间"}
                  </Badge>
                </div>
              </div>

              <dl className="divide-y divide-[var(--border-subtle)]/70 text-[13.5px] tabular-nums">
                {course.origin && (
                  <div className="flex items-baseline justify-between gap-4 py-2">
                    <dt className="shrink-0 text-xs text-[var(--text-muted)]">课程来源</dt>
                    <dd className="min-w-0 text-right font-medium text-[var(--text-primary)]">
                      {course.origin}
                    </dd>
                  </div>
                )}
                {start && end && (
                  <div className="flex items-baseline justify-between gap-4 py-2">
                    <dt className="shrink-0 text-xs text-[var(--text-muted)]">上课时间</dt>
                    <dd className="min-w-0 text-right font-medium text-[var(--text-primary)]">
                      {start}–{end}
                    </dd>
                  </div>
                )}
                <div className="flex items-baseline justify-between gap-4 py-2">
                  <dt className="shrink-0 text-xs text-[var(--text-muted)]">授课教师</dt>
                  <dd className="min-w-0 text-right font-medium text-[var(--text-primary)]">
                    {course.teacher || "—"}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-2">
                  <dt className="shrink-0 text-xs text-[var(--text-muted)]">上课地点</dt>
                  <dd className="min-w-0 break-words text-right font-medium text-[var(--text-primary)]">
                    {[course.campus, course.location].filter(Boolean).join(" · ") || "—"}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-4 py-2">
                  <dt className="shrink-0 text-xs text-[var(--text-muted)]">教学周次</dt>
                  <dd className="min-w-0 text-right font-medium text-[var(--text-primary)]">
                    {course.weekText || "—"}
                  </dd>
                </div>
                {course.courseCode && (
                  <div className="flex items-baseline justify-between gap-4 py-2">
                    <dt className="shrink-0 text-xs text-[var(--text-muted)]">课程代码</dt>
                    <dd className="min-w-0 text-right font-mono text-xs text-[var(--text-secondary)]">
                      {course.courseCode}
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          );
        })}
      </div>
    </DetailPanel>
  );
}
