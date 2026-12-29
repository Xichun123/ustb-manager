import type { SelectionCoursePage } from "../../lib/transport";
import type { Course } from "../../lib/selection";
import { Badge, Card, EmptyState, SkeletonList } from "../../components/UI";
import { Button } from "../../components/ui/button";

export function SelectionSelectedTab({
  loading,
  selectedPage,
  onBrowse,
  onRequestDrop,
}: {
  loading: boolean;
  selectedPage: SelectionCoursePage | null;
  onBrowse: () => void;
  onRequestDrop: (course: Course) => void;
}) {
  return (
    <Card className="overflow-hidden p-0!">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-4 py-3 text-xs font-medium text-[var(--text-secondary)] sm:px-6">
        <span>
          {selectedPage
            ? `已选 ${selectedPage.total} 门 · 共 ${selectedPage.totalCredits.toFixed(1)} 学分`
            : "本学期已选课程"}
        </span>
      </div>
      {loading ? (
        <SkeletonList rows={4} label="正在加载已选课程…" />
      ) : !selectedPage || selectedPage.items.length === 0 ? (
        <div className="p-4 sm:p-6">
          <EmptyState
            compact
            title="暂无已选课程"
            action={
              <Button size="sm" onClick={onBrowse}>
                去浏览可选课程
              </Button>
            }
          />
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {selectedPage.items.map((c) => {
            const scheduleParts = [c.scheduleTime, c.scheduleLocation].filter(Boolean);
            const auxParts = [`${c.credits.toFixed(1)} 学分`, c.teacher].filter(Boolean);
            return (
              <div
                key={`${c.actionId}:${c.courseCode}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 wrap-anywhere sm:px-6"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold leading-snug text-[var(--text-primary)] wrap-anywhere">
                      {c.courseName}
                    </span>
                    {c.lotteryStatus && <Badge tone="brand">{c.lotteryStatus}</Badge>}
                  </div>
                  {scheduleParts.length > 0 && (
                    <div className="text-[13px] leading-5 text-[var(--text-secondary)] tabular-nums">
                      {scheduleParts.join(" · ")}
                    </div>
                  )}
                  {auxParts.length > 0 && (
                    <div className="text-xs text-[var(--text-muted)] tabular-nums">
                      {auxParts.join(" · ")}
                    </div>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onRequestDrop(c)}
                  className="shrink-0 border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-text)] hover:brightness-95"
                >
                  退课
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
