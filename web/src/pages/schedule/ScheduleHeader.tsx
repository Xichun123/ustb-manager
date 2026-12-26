import { Button } from "../../components/ui/button";
import { IconDownload, IconRefresh } from "../../components/Icons";
import type { ScheduleKind, ScheduleResult, TermOption } from "../../lib/transport";

export type ScheduleMobileView = "grid" | "day";

export function ScheduleHeader({
  kind,
  schedule,
  loading,
  mobileView,
  onMobileViewChange,
  unscheduledCount,
  onShowUnscheduled,
  terms,
  termKey,
  onSelectTerm,
  exporting,
  onExport,
  onRefresh,
}: {
  kind: ScheduleKind;
  schedule: ScheduleResult | null;
  loading: boolean;
  mobileView: ScheduleMobileView;
  onMobileViewChange: (view: ScheduleMobileView) => void;
  unscheduledCount: number;
  onShowUnscheduled: () => void;
  terms: TermOption[];
  termKey: string;
  onSelectTerm: (code: string) => void;
  exporting: boolean;
  onExport: () => void;
  onRefresh: () => void;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <h1>课程表</h1>
        <span role="status" className="text-xs text-muted-foreground">
          {schedule
            ? `${kind === "cart" ? "购物车 " : ""}${schedule.items.length} 条排课`
            : loading
              ? "正在加载…"
              : ""}
        </span>
      </div>
      <div className="line-tabs grid grid-cols-2 sm:hidden" role="group" aria-label="显示方式">
        <button
          type="button"
          aria-pressed={mobileView === "grid"}
          onClick={() => onMobileViewChange("grid")}
          className="px-2"
        >
          周视图
        </button>
        <button
          type="button"
          aria-pressed={mobileView === "day"}
          onClick={() => onMobileViewChange("day")}
          className="px-2"
        >
          日视图
        </button>
      </div>
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        {unscheduledCount > 0 && (
          <Button variant="secondary" size="sm" onClick={onShowUnscheduled}>
            {unscheduledCount} 门未排时间
          </Button>
        )}
        <select
          name="scheduleTerm"
          aria-label="选择学期"
          disabled={terms.length === 0}
          value={termKey}
          onChange={(e) => onSelectTerm(e.target.value)}
          className="ui-select min-w-0 flex-1 max-[360px]:basis-full sm:flex-none"
        >
          {terms.map((t) => (
            <option key={t.code} value={`${t.year}-${t.semester}`}>
              {t.name}
            </option>
          ))}
        </select>
        {kind === "personal" && !loading && schedule && schedule.items.length > 0 && (
          <Button variant="outline" size="sm" disabled={exporting} onClick={onExport}>
            <IconDownload size={14} />
            {exporting ? "导出中…" : "导出日历"}
          </Button>
        )}
        <Button
          variant="outline"
          size="icon"
          aria-label="刷新课表"
          title="刷新课表"
          disabled={loading}
          onClick={onRefresh}
        >
          <IconRefresh size={16} className={loading ? "motion-safe:animate-spin" : ""} />
        </Button>
      </div>
    </header>
  );
}
