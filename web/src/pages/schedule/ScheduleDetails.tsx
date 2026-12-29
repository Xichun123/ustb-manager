import { Badge, CopyButton, Modal, ModalCloseButton, ModalTitle } from "../../components/UI";
import {
  courseTone,
  formatCourseCopyText,
  periodLabel,
  type DisplayCourse,
} from "../../lib/schedule";
import type { ScheduleResult } from "../../lib/transport";
import { cn } from "../../lib/utils";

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
  periods: ScheduleResult["periods"];
  onClose: () => void;
}) {
  const first = courses[0];
  const single = courses.length === 1;
  const hasMixedOrigins =
    !single && courses.some((c) => c.origin && c.origin !== first.origin);
  const heading = single
    ? first.courseName
    : (day ? "同格排课" : "未排时间") + `（${courses.length} 门）`;
  const subtitle = [source, day].filter(Boolean).join(" · ");
  const copyText = formatCourseCopyText(courses, periods, day);

  return (
    <Modal onClose={onClose} size={480} scrollable={false}>
      <div
        data-course={single ? courseTone(first) : undefined}
        className={cn(
          "flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6 sm:py-5",
          single
            ? "bg-[var(--course-bg)] text-[var(--course-ink)]"
            : hasMixedOrigins
              ? "bg-[var(--danger-soft)] text-[var(--danger-text)]"
              : "bg-[var(--bg-subtle)]/75 text-[var(--text-primary)]"
        )}
      >
        <div className="min-w-0">
          <ModalTitle className="text-xl font-bold leading-snug text-current wrap-anywhere">
            {heading}
          </ModalTitle>
          <p
            className={cn(
              "mt-1.5 flex flex-wrap gap-x-1.5 text-xs font-medium",
              single || hasMixedOrigins ? "text-current" : "text-[var(--text-muted)]"
            )}
          >
            <span>{subtitle}</span>
            {single && (
              <>
                <span aria-hidden="true">·</span>
                <span>{periodLabel(first)}</span>
              </>
            )}
          </p>
        </div>
        <ModalCloseButton
          onClick={onClose}
          className={cn(
            (single || hasMixedOrigins) &&
              "bg-black/6 text-current hover:bg-black/12 dark:bg-white/10 dark:hover:bg-white/18"
          )}
        />
      </div>

      <div
        className="min-h-0 flex-1 divide-y divide-[var(--border-subtle)] overflow-y-auto overscroll-contain px-4 sm:px-6"
        role="region"
        aria-label="课程详情"
        tabIndex={0}
      >
        {courses.map((course, index) => {
          const start = periods.find((slot) => slot.number === course.startPeriod)?.start;
          const end = periods.find((slot) => slot.number === course.endPeriod)?.end;
          const fields = [
            {
              label: "上课时间",
              value: start && end ? `${start}–${end}` : course.periodText,
              mono: false,
            },
            {
              label: "上课地点",
              value: [course.campus, course.location].filter(Boolean).join(" · ") || "地点待定",
              mono: false,
            },
            { label: "授课教师", value: course.teacher || "待定", mono: false },
            { label: "教学周次", value: course.weekText || "待定", mono: false },
            { label: "课程代码", value: course.courseCode, mono: true },
          ];
          return (
            <section key={index} className="py-4">
              {(!single || course.origin) && (
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  {!single && (
                    <h3 className="w-full text-[15px] font-semibold text-[var(--text-primary)] wrap-anywhere">
                      {course.courseName}
                    </h3>
                  )}
                  {course.origin && (
                    <Badge tone={course.origin === "已选" ? "brand" : "amber"}>
                      {course.origin}
                    </Badge>
                  )}
                  {!single && (
                    <span className="text-xs text-[var(--text-muted)]">{periodLabel(course)}</span>
                  )}
                </div>
              )}
              <dl className="space-y-3 text-sm">
                {fields.map(
                  ({ label, value, mono }) =>
                    value && (
                      <div
                        key={label}
                        className="grid grid-cols-[4.75rem_minmax(0,1fr)] items-baseline gap-x-3"
                      >
                        <dt className="text-xs font-medium text-[var(--text-muted)]">{label}</dt>
                        <dd
                          className={cn(
                            "min-w-0 font-medium text-[var(--text-primary)] wrap-anywhere",
                            mono && "font-mono text-[13px] break-all"
                          )}
                        >
                          {value}
                        </dd>
                      </div>
                    )
                )}
              </dl>
            </section>
          );
        })}
      </div>

      {copyText && (
        <div className="flex shrink-0 items-center justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-4 py-3.5 sm:px-6">
          <CopyButton
            text={copyText}
            label="复制课程信息"
            copiedLabel="已复制"
            variant="outline"
            size="sm"
          />
        </div>
      )}
    </Modal>
  );
}
