import type { ScheduleKind, ScheduleResult } from "../../lib/transport";

// Cart / recommended timetables can be overlaid with the personal one for comparison.
export function ScheduleCompareBar({
  kind,
  canCompare,
  compare,
  onCompareChange,
  overlay,
  overlayError,
}: {
  kind: ScheduleKind;
  canCompare: boolean;
  compare: boolean;
  onCompareChange: (compare: boolean) => void;
  overlay: ScheduleResult | null;
  overlayError?: string;
}) {
  return (
    <>
      {kind !== "personal" && (
        <div className="flex flex-wrap items-center gap-3">
          {canCompare && (
            <label className="inline-flex min-h-8.5 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] select-none">
              <input
                type="checkbox"
                checked={compare}
                onChange={(event) => onCompareChange(event.target.checked)}
                className="size-4 accent-[var(--brand)]"
              />
              <span>同时显示已选课</span>
            </label>
          )}

          {compare && overlay && (
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs border border-[var(--brand)] bg-[var(--brand-soft)]" />
                已选
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs border border-dashed border-[var(--text-muted)] bg-[var(--bg-subtle)]" />
                购物车
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs border border-[var(--danger-border)] bg-[var(--danger-soft)]" />
                同格多课
              </span>
            </div>
          )}

          {!compare && (
            <p className="text-xs text-[var(--text-muted)]">
              {kind === "recommended" ? "学校推荐排课，供选课参考" : "加入购物车后仍需正式选课"}
            </p>
          )}
        </div>
      )}

      {canCompare && compare && !overlayError && (
        <div role="status" className="text-xs text-[var(--text-secondary)]">
          {!overlay
            ? "正在加载已选课…"
            : overlay.offline
              ? "已选课来自上次保存的个人课表。"
              : overlay.items.length
                ? `已选课有 ${overlay.items.length} 条排课，点开同格多课可核对周次是否重叠。`
                : "所选时段暂无已选课。"}
        </div>
      )}
    </>
  );
}
