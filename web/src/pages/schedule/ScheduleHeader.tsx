import { SegmentedControl } from "@mantine/core";
import { SCHEDULE_SOURCES } from "../../lib/schedule";
import type { ScheduleKind, ScheduleResult } from "../../lib/transport";

export type ScheduleMobileView = "grid" | "day";

export function ScheduleHeader({
  kind,
  onKindChange,
  schedule,
  loading,
  mobileView,
  onMobileViewChange,
}: {
  kind: ScheduleKind;
  onKindChange: (kind: ScheduleKind) => void;
  schedule: ScheduleResult | null;
  loading: boolean;
  mobileView: ScheduleMobileView;
  onMobileViewChange: (view: ScheduleMobileView) => void;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-start">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h1>课程表</h1>
          <span role="status" className="text-xs font-medium text-[var(--text-muted)] tabular-nums">
            {schedule
              ? `${kind === "cart" ? "购物车 " : ""}${schedule.items.length} 条排课`
              : loading
                ? "正在加载…"
                : ""}
          </span>
        </div>

        <div className="apple-pills sm:hidden" role="group" aria-label="显示方式">
          <button
            type="button"
            aria-pressed={mobileView === "grid"}
            onClick={() => onMobileViewChange("grid")}
          >
            周视图
          </button>
          <button
            type="button"
            aria-pressed={mobileView === "day"}
            onClick={() => onMobileViewChange("day")}
          >
            日视图
          </button>
        </div>
      </div>

      <SegmentedControl
        aria-label="课表类型"
        name="scheduleKind"
        size="xs"
        radius={999}
        value={kind}
        onChange={(next) => onKindChange(next as ScheduleKind)}
        data={(Object.keys(SCHEDULE_SOURCES) as ScheduleKind[]).map((key) => ({
          value: key,
          label: SCHEDULE_SOURCES[key],
        }))}
        className="max-sm:w-full"
        styles={{
          label: { paddingBlock: "5px", paddingInline: "12px", fontSize: "12px" },
        }}
      />
    </header>
  );
}
