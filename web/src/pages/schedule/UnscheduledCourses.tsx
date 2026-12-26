import { Card } from "../../components/UI";
import { IconChevronRight } from "../../components/Icons";
import type { ScheduleCourse } from "../../lib/transport";

export function UnscheduledCourses({
  courses,
  onSelect,
}: {
  courses: ScheduleCourse[];
  onSelect: (course: ScheduleCourse) => void;
}) {
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
        本学期未排时间地点的课程
      </h2>
      <ul className="mt-2 divide-y divide-[var(--border-subtle)]">
        {courses.map((course) => (
          <li key={course.courseId + course.weekText}>
            <button
              type="button"
              onClick={() => onSelect(course)}
              className="group flex w-full items-center justify-between gap-3 py-3 text-left text-sm transition-colors duration-150 hover:text-[var(--brand-ink)]"
            >
              <span className="min-w-0 break-words font-medium text-[var(--text-primary)] group-hover:text-[var(--brand-ink)]">
                {course.courseName}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--text-muted)] tabular-nums">
                <span>{course.weekText || "周次待定"}</span>
                <IconChevronRight size={14} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
