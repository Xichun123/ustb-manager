import { BookOpen, CalendarDays, Clock3, Hash, MapPin, UserRound } from "lucide-react";
import { Badge, DetailPanel, ModalCloseButton } from "../components/UI";
import { courseTone, periodLabel, type DisplayCourse } from "../lib/schedule";
import type { ScheduleResult } from "../lib/transport";

export function ScheduleDetails({
  courses,
  source,
  day,
  periods,
  modal,
  onClose,
}: {
  courses: DisplayCourse[];
  source: string;
  day?: string;
  periods: ScheduleResult["periods"];
  modal?: boolean;
  onClose: () => void;
}) {
  const first = courses[0];
  const single = courses.length === 1;
  const heading = single ? first.courseName : (day ? "同格排课" : "未排时间") + `（${courses.length} 门）`;
  const subtitle = [source, day].filter(Boolean).join(" · ");

  return (
    <DetailPanel label={heading} modal={modal} onClose={onClose}>
      <div
        data-course={courseTone(first)}
        className="flex items-start justify-between gap-2 bg-[var(--course-bg)] p-5 text-[var(--course-ink)]"
      >
        <div className="min-w-0">
          <BookOpen size={23} className="mb-4" />
          <h2 className="text-xl font-bold leading-snug">{heading}</h2>
          <p className="mt-1.5 flex flex-wrap gap-x-1.5 text-xs font-medium">
            <span>{subtitle}</span>
            {single && (
              <>
                <span aria-hidden="true">·</span>
                <span>{periodLabel(first)}</span>
              </>
            )}
          </p>
        </div>
        <ModalCloseButton onClick={onClose} />
      </div>
      <div
        className="min-h-0 divide-y overflow-y-auto overscroll-contain px-5"
        role="region"
        aria-label="课程详情"
        tabIndex={0}
      >
        {courses.map((course, index) => {
          const start = periods.find((slot) => slot.number === course.startPeriod)?.start;
          const end = periods.find((slot) => slot.number === course.endPeriod)?.end;
          const fields = [
            { label: "上课时间", icon: Clock3, value: start && end ? `${start}–${end}` : course.periodText },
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
                <div className="flex flex-wrap items-center gap-2 py-2">
                  {!single && <h3 className="w-full font-semibold">{course.courseName}</h3>}
                  {course.origin && (
                    <Badge tone={course.origin === "已选" ? "brand" : "amber"}>{course.origin}</Badge>
                  )}
                  {!single && <span className="text-xs text-muted-foreground">{periodLabel(course)}</span>}
                </div>
              )}
              <dl className="divide-y text-sm">
                {fields.map(
                  ({ label, icon: Icon, value }) =>
                    value && (
                      <div
                        key={label}
                        className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-3.5"
                      >
                        <dt className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                          <Icon size={15} />
                          {label}
                        </dt>
                        <dd className="min-w-0 font-medium">{value}</dd>
                      </div>
                    )
                )}
              </dl>
            </section>
          );
        })}
      </div>
    </DetailPanel>
  );
}
