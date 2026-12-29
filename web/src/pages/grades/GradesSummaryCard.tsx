import { BookOpenCheck, GraduationCap } from "lucide-react";
import { Card } from "../../components/UI";
import type { GradeSummary } from "../../lib/transport";

export function GradesSummaryCard({ summary }: { summary: GradeSummary }) {
  return (
    <Card className="grid grid-cols-2 divide-x divide-[var(--border-subtle)] p-0!">
      <div className="flex items-center gap-3.5 px-4 py-4 sm:px-6 sm:py-5">
        <span className="hidden size-11 shrink-0 place-items-center rounded-2xl bg-[var(--brand-soft)] text-[var(--brand-ink)] sm:grid">
          <GraduationCap size={21} />
        </span>
        <div className="min-w-0">
          <span className="text-xs font-medium text-[var(--text-muted)]">累计已获学分</span>
          <strong className="mt-1 block text-2xl font-bold leading-tight tracking-tight text-[var(--brand-ink)] tabular-nums sm:text-[28px]">
            {summary.earnedCredits.toFixed(1)}
          </strong>
        </div>
      </div>

      <div className="flex items-center gap-3.5 px-4 py-4 sm:px-6 sm:py-5">
        <span className="hidden size-11 shrink-0 place-items-center rounded-2xl bg-[var(--ok-soft)] text-[var(--ok-text)] sm:grid">
          <BookOpenCheck size={20} />
        </span>
        <div className="min-w-0">
          <span className="text-xs font-medium text-[var(--text-muted)]">
            <span className="hidden sm:inline">累计</span>
            <span>通过 / 未通过</span>
          </span>
          <strong className="mt-1 block text-2xl font-bold leading-tight tracking-tight text-[var(--text-primary)] tabular-nums sm:text-[28px]">
            {summary.passedCourses} / {summary.failedCourses} 门
          </strong>
        </div>
      </div>
    </Card>
  );
}
