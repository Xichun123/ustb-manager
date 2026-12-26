import type { SelectionCoursePage } from "../../lib/transport";
import type { Course } from "../../lib/selection";
import { Card, EmptyState, SkeletonList } from "../../components/UI";
import { Button } from "../../components/ui/button";
import { IconCalendar } from "../../components/Icons";

export function SelectionCartTab({
  loading,
  error,
  cartBusy,
  cartPage,
  onBrowse,
  onOpenCartSchedule,
  onSubmitCart,
  onRemoveFromCart,
}: {
  loading: boolean;
  error: string | null;
  cartBusy: string;
  cartPage: SelectionCoursePage | null;
  onBrowse: () => void;
  onOpenCartSchedule?: () => void;
  onSubmitCart: () => void;
  onRemoveFromCart: (course: Course) => void;
}) {
  const hasItems = Boolean(cartPage && cartPage.items.length > 0);

  return (
    <Card className="overflow-hidden p-0!">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] sm:px-5">
        <span>
          {cartPage
            ? `当前分类购物车共 ${cartPage.total} 门 · ${cartPage.totalCredits.toFixed(1)} 学分`
            : "当前分类购物车"}
        </span>
        {hasItems && (
          <div className="flex flex-wrap items-center gap-2">
            {onOpenCartSchedule && (
              <Button variant="outline" size="sm" onClick={onOpenCartSchedule}>
                <IconCalendar size={14} />
                在课表核对周次
              </Button>
            )}
            <Button
              size="sm"
              disabled={loading || !!error || !!cartBusy}
              onClick={onSubmitCart}
            >
              提交购物车
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <SkeletonList rows={3} label="正在加载购物车…" />
      ) : !hasItems || !cartPage ? (
        <div className="p-5">
          <EmptyState
            compact
            title="购物车为空"
            detail="可将意向课程先加入购物车，在课表页叠加核对周次后再统一提交"
            action={
              <Button size="sm" onClick={onBrowse}>
                去浏览可选课程
              </Button>
            }
          />
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {cartPage.items.map((c) => (
            <div
              key={`${c.actionId}:${c.courseCode}`}
              className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {c.courseName}
                </div>
                <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                  {[
                    c.credits ? `${c.credits.toFixed(1)} 学分` : "",
                    c.teacher,
                    c.scheduleTime,
                    c.scheduleLocation,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={!!cartBusy}
                onClick={() => onRemoveFromCart(c)}
              >
                移除
              </Button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
