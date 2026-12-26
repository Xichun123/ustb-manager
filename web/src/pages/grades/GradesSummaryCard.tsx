import { BookOpenCheck, GraduationCap } from "lucide-react";
import { Card } from "../../components/UI";
import type { GradeSummary } from "../../lib/transport";

export function GradesSummaryCard({ summary }: { summary: GradeSummary }) {
  return (
    <Card className="grid grid-cols-2 gap-4 divide-x">
      <div className="flex items-center gap-3">
        <span className="hidden size-11 shrink-0 place-items-center rounded-xl bg-secondary text-secondary-foreground sm:grid">
          <GraduationCap size={23} />
        </span>
        <div>
          <span className="text-xs text-muted-foreground">累计已获学分</span>
          <strong className="mt-1 block text-2xl font-bold text-secondary-foreground tabular-nums">
            {summary.earnedCredits.toFixed(1)}
          </strong>
        </div>
      </div>
      <div className="flex items-center gap-3 sm:pl-2">
        <span className="hidden size-11 shrink-0 place-items-center rounded-xl bg-[var(--ok-soft)] text-[var(--ok-text)] sm:grid">
          <BookOpenCheck size={22} />
        </span>
        <div>
          <span className="text-xs text-muted-foreground">
            <span className="hidden sm:inline">累计</span>
            <span>通过 / 未通过</span>
          </span>
          <strong className="mt-1 block text-xl font-bold tabular-nums sm:text-2xl">
            {summary.passedCourses} / {summary.failedCourses} 门
          </strong>
        </div>
      </div>
    </Card>
  );
}
