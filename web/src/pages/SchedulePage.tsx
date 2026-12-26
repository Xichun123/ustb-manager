import { useEffect, useMemo, useState } from "react";
import type { ScheduleKind } from "../lib/transport";
import { cn } from "../lib/utils";
import { Card, ErrorBanner, Skeleton } from "../components/UI";
import { OfflineBanner } from "../components/OfflineBanner";
import {
  SCHEDULE_SOURCES,
  WEEKDAYS,
  compareCourses,
  mergePeriods,
  resolveScheduleInitialState,
  type DisplayCourse,
} from "../lib/schedule";
import { ScheduleGrid } from "./schedule/ScheduleGrid";
import { ScheduleDetails } from "./schedule/ScheduleDetails";
import { ScheduleHeader, type ScheduleMobileView } from "./schedule/ScheduleHeader";
import { ScheduleControls } from "./schedule/ScheduleControls";
import { ScheduleCompareBar } from "./schedule/ScheduleCompareBar";
import { UnscheduledCourses } from "./schedule/UnscheduledCourses";
import { useScheduleData } from "./schedule/useScheduleData";
import { usePersonalOverlay } from "./schedule/usePersonalOverlay";
import { useScheduleExport } from "./schedule/useScheduleExport";

interface SchedulePageProps {
  onSessionExpired: () => void;
  initialKind?: ScheduleKind;
  initialOverlaySelected?: boolean;
  navNonce?: number;
}

function emptyTitle(kind: ScheduleKind, allWeeks: boolean) {
  const when = allWeeks ? "本学期" : "本周";
  if (kind === "cart") return `教务系统未返回${when}的购物车排课`;
  if (kind === "recommended") return `${when}暂无推荐排课`;
  return allWeeks ? "本学期暂无定时课程" : "当前周暂无定时课程";
}

function ScheduleSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-3 p-4 sm:p-5">
      <span className="sr-only">正在加载课表…</span>
      <div className="grid grid-cols-7 gap-2">
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-9" />
        ))}
      </div>
      <div className="grid grid-cols-7 gap-2">
        {Array.from({ length: 14 }, (_, i) => (
          <Skeleton key={i} className={i % 3 === 0 ? "h-20" : "h-12 opacity-60"} />
        ))}
      </div>
    </div>
  );
}

export function SchedulePage({
  onSessionExpired,
  initialKind,
  initialOverlaySelected,
  navNonce,
}: SchedulePageProps) {
  const initial = resolveScheduleInitialState(initialKind, initialOverlaySelected);
  const [kind, setKind] = useState<ScheduleKind>(initial.kind);
  const [compare, setCompare] = useState(initial.compare);
  const [selected, setSelected] = useState<DisplayCourse[]>();
  const [mobileView, setMobileView] = useState<ScheduleMobileView>("day");

  const data = useScheduleData(kind, onSessionExpired);
  const { schedule, loading, error, year, semester, week, allWeeks, isCurrentTerm, currentWeek } =
    data;

  // Sync cross-page jump props (e.g., from SelectionPage cart overlay button).
  useEffect(() => {
    if (navNonce === undefined) return;
    const next = resolveScheduleInitialState(initialKind, initialOverlaySelected);
    setKind(next.kind);
    setCompare(next.compare);
  }, [navNonce, initialKind, initialOverlaySelected]);

  const canCompare = kind === "cart" && !!schedule?.items.length;
  const overlay = usePersonalOverlay(
    canCompare && compare ? schedule : null,
    year,
    semester,
    onSessionExpired
  );
  const periods = useMemo(() => mergePeriods(schedule, overlay.data), [schedule, overlay.data]);
  const unscheduled = schedule?.unscheduled ?? [];

  const exporter = useScheduleExport({
    year,
    semester,
    terms: data.terms,
    schedule,
    periods,
    allWeeks,
    isCurrentTerm,
    currentWeek,
    weekAnchorRef: data.weekAnchorRef,
    resetKey: data.requestKey,
    onSessionExpired,
  });

  const displayedItems = useMemo(() => {
    const items = schedule?.items ?? [];
    return overlay.data ? compareCourses(items, overlay.data.items) : items;
  }, [schedule, overlay.data]);

  useEffect(
    () => setSelected(undefined),
    [kind, compare, week, allWeeks, year, semester, schedule, overlay.data]
  );

  const handleRefresh = () => {
    exporter.clearNotice();
    data.refresh();
  };

  return (
    <>
      <div className="@container min-w-0 space-y-4">
        <ScheduleHeader
          kind={kind}
          schedule={schedule}
          loading={loading}
          mobileView={mobileView}
          onMobileViewChange={setMobileView}
          unscheduledCount={unscheduled.length}
          onShowUnscheduled={() => setSelected(unscheduled)}
          terms={data.terms}
          termKey={data.termKey}
          onSelectTerm={data.selectTerm}
          exporting={exporter.exporting}
          onExport={() => void exporter.exportICS()}
          onRefresh={handleRefresh}
        />

        <ScheduleControls
          kind={kind}
          onKindChange={(key) => {
            setCompare(false);
            setKind(key);
          }}
          week={week}
          currentWeek={currentWeek}
          isCurrentTerm={isCurrentTerm}
          allWeeks={allWeeks}
          onSelectWeek={data.selectWeek}
          onAllWeeksChange={data.setAllWeeks}
        />

        {exporter.notice && (
          <div
            role="status"
            className={cn(
              "rounded-xl border px-3.5 py-2.5 text-xs",
              exporter.notice.ok
                ? "border-[var(--ok-border)] bg-[var(--ok-soft)] text-[var(--ok-text)]"
                : "border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn-text)]"
            )}
          >
            {exporter.notice.text}
          </div>
        )}

        <ScheduleCompareBar
          kind={kind}
          canCompare={canCompare}
          compare={compare}
          onCompareChange={setCompare}
          overlay={overlay.data}
          overlayError={overlay.error}
        />

        {overlay.error && <ErrorBanner message={overlay.error} onRetry={overlay.retry} />}
        {error && <ErrorBanner message={error} onRetry={handleRefresh} />}
        {schedule?.offline && (
          <OfflineBanner
            message={`正在显示离线缓存的${SCHEDULE_SOURCES[kind]}，排课可能已变化。`}
            retryLabel="重新加载"
            loading={loading}
            onRetry={data.reload}
          />
        )}

        <div className="min-w-0 space-y-3">
          {!error && (
            <Card className="@container overflow-clip p-0!">
              {loading ? (
                <ScheduleSkeleton />
              ) : !schedule || schedule.items.length === 0 ? (
                <div
                  role="status"
                  className="p-6 py-12 text-center text-sm text-[var(--text-secondary)]"
                >
                  <p>{emptyTitle(kind, allWeeks)}</p>
                  {!allWeeks && (
                    <button
                      type="button"
                      onClick={() => data.setAllWeeks(true)}
                      className="mt-2.5 inline-flex min-h-9 items-center rounded-xl border border-[var(--brand-soft-border)] bg-[var(--brand-soft)] px-4 text-xs font-semibold text-[var(--brand-ink)]"
                    >
                      查看整学期
                    </button>
                  )}
                </div>
              ) : (
                <ScheduleGrid
                  items={displayedItems}
                  periods={periods}
                  dates={schedule.dates}
                  mobileView={mobileView}
                  personalWeek={
                    kind === "personal" && isCurrentTerm && week === currentWeek && !allWeeks
                  }
                  onSelect={setSelected}
                />
              )}
            </Card>
          )}

          {!loading && unscheduled.length > 0 && (
            <UnscheduledCourses courses={unscheduled} onSelect={(course) => setSelected([course])} />
          )}
        </div>
      </div>
      {selected && (
        <ScheduleDetails
          courses={selected}
          source={selected[0].origin ? "课程对照" : SCHEDULE_SOURCES[kind]}
          periods={periods}
          day={WEEKDAYS[selected[0].weekday - 1]}
          onClose={() => setSelected(undefined)}
        />
      )}
    </>
  );
}
