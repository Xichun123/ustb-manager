import { CalendarDays, Clock3, Hash, MapPin, UserRound } from "lucide-react";
import { Badge, CopyButton, Modal, ModalCloseButton, ModalTitle } from "../../components/UI";
import {
  courseTone,
  formatCourseCopyText,
  periodLabel,
  type DisplayCourse,
} from "../../lib/schedule";
import type { ScheduleResult } from "../../lib/transport";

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
  const heading = single
    ? first.courseName
    : (day ? "同格排课" : "未排时间") + `（${courses.length} 门）`;
  const subtitle = [source, day].filter(Boolean).join(" · ");
  const copyText = formatCourseCopyText(courses, periods, day);

  return (
    <Modal onClose={onClose} size={480} className="flex flex-col overflow-hidden p-0!">
      <div
        data-course={courseTone(first)}
        className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--course-bg)] px-6 py-5 text-[var(--course-ink)]"
      >
        <div className="min-w-0">
          <ModalTitle className="text-xl font-bold leading-snug text-current">{heading}</ModalTitle>
          <p className="mt-1.5 flex flex-wrap gap-x-1.5 text-xs font-medium opacity-85">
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
          className="bg-black/6 text-current hover:bg-black/12 dark:bg-white/10 dark:hover:bg-white/18"
        />
      </div>

      <div
        className="min-h-0 divide-y divide-[var(--border-subtle)] overflow-y-auto overscroll-contain px-6"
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
              icon: Clock3,
              value: start && end ? `${start}–${end}` : course.periodText,
            },
            {
              label: "上课地点",
              icon: MapPin,
              value: [course.campus, course.location].filter(Boolean).join(" · ") || "地点待定",
            },
            { label: "授课教师", icon: UserRound, value: course.teacher || "待定" },
            { label: "教学周次", icon: CalendarDays, value: course.weekText || "待定" },
            { label: "课程代码", icon: Hash, value: course.courseCode },
          ];
          return (
            <section key={index} className="py-2">
              {(!single || course.origin) && (
                <div className="flex flex-wrap items-center gap-2 py-2.5">
                  {!single && (
                    <h3 className="w-full text-[15px] font-semibold text-[var(--text-primary)]">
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
              <dl className="divide-y divide-[var(--border-subtle)] text-sm">
                {fields.map(
                  ({ label, icon: Icon, value }) =>
                    value && (
                      <div
                        key={label}
                        className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-3.5"
                      >
                        <dt className="flex shrink-0 items-center gap-2 text-xs text-[var(--text-muted)]">
                          <Icon size={15} />
                          {label}
                        </dt>
                        <dd className="min-w-0 font-medium text-[var(--text-primary)]">{value}</dd>
                      </div>
                    )
                )}
              </dl>
            </section>
          );
        })}
      </div>

      {copyText && (
        <div className="flex shrink-0 items-center justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-6 py-3.5">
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
