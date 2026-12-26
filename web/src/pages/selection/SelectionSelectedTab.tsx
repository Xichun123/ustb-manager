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
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] sm:px-5">
        <span>
          {selectedPage
            ? `已选 ${selectedPage.total} 门 · 共 ${selectedPage.totalCredits.toFixed(1)} 学分`
            : "本学期已选课程"}
        </span>
      </div>
      {loading ? (
        <SkeletonList rows={4} label="正在加载已选课程…" />
      ) : !selectedPage || selectedPage.items.length === 0 ? (
        <div className="p-5">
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
          {selectedPage.items.map((c) => (
            <div
              key={`${c.actionId}:${c.courseCode}`}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-[var(--text-primary)]">
                    {c.courseName}
                  </span>
                  {c.lotteryStatus && <Badge tone="brand">{c.lotteryStatus}</Badge>}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                  <span>{c.credits.toFixed(1)} 学分</span>
                  {c.teacher && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{c.teacher}</span>
                    </>
                  )}
                  {c.scheduleTime && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{c.scheduleTime}</span>
                    </>
                  )}
                  {c.scheduleLocation && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{c.scheduleLocation}</span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onRequestDrop(c)}
                className="min-h-9 shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-[filter] duration-150 hover:brightness-95"
              >
                退课
              </button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
