import { SegmentedControl } from "@mantine/core";
import { LayoutGrid, List } from "lucide-react";
import { Button } from "../../components/ui/button";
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
  const nextMobileView: ScheduleMobileView = mobileView === "day" ? "grid" : "day";

  return (
    <header className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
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

        <Button
          variant="outline"
          size="sm"
          onClick={() => onMobileViewChange(nextMobileView)}
          aria-label={mobileView === "day" ? "切换为周视图" : "切换为日视图"}
          className="gap-1.5 sm:hidden"
        >
          {mobileView === "day" ? <LayoutGrid size={15} /> : <List size={15} />}
          <span>{mobileView === "day" ? "周视图" : "日视图"}</span>
        </Button>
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
        classNames={{
          label: "text-xs sm:px-3 sm:py-[5px]",
        }}
      />
    </header>
  );
}
