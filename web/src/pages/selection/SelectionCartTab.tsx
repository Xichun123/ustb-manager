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
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-4 py-3 text-xs font-medium text-[var(--text-secondary)] sm:px-6">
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
        <div className="p-4 sm:p-6">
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
          {cartPage.items.map((c) => {
            const scheduleParts = [c.scheduleTime, c.scheduleLocation].filter(Boolean);
            const auxParts = [
              c.credits ? `${c.credits.toFixed(1)} 学分` : "",
              c.teacher,
            ].filter(Boolean);
            return (
              <div
                key={`${c.actionId}:${c.courseCode}`}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 wrap-anywhere sm:px-6"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-[15px] font-semibold leading-snug text-[var(--text-primary)] wrap-anywhere">
                    {c.courseName}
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
                  disabled={!!cartBusy}
                  onClick={() => onRemoveFromCart(c)}
                  className="shrink-0"
                >
                  移除
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
