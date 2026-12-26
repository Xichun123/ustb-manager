import { useEffect, useMemo, useState } from "react";
import { Alert } from "@mantine/core";
import type { ScheduleKind } from "../lib/transport";
import { Card, ErrorBanner, Skeleton } from "../components/UI";
import { OfflineBanner } from "../components/OfflineBanner";
import { Button } from "../components/ui/button";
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
    <div role="status" aria-busy="true" className="space-y-3.5 p-5 sm:p-6">
      <span className="sr-only">正在加载课表…</span>
      <div className="grid grid-cols-7 gap-2.5">
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-9 rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-7 gap-2.5">
        {Array.from({ length: 14 }, (_, i) => (
          <Skeleton key={i} className={i % 3 === 0 ? "h-20 rounded-xl" : "h-12 rounded-xl opacity-55"} />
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

  const canExport = kind === "personal" && !loading && Boolean(schedule && schedule.items.length > 0);

  return (
    <>
      <div className="@container min-w-0 space-y-3 sm:space-y-4">
        <ScheduleHeader
          kind={kind}
          onKindChange={(key) => {
            setCompare(false);
            setKind(key);
          }}
          schedule={schedule}
          loading={loading}
          mobileView={mobileView}
          onMobileViewChange={setMobileView}
        />

        <ScheduleControls
          terms={data.terms}
          termKey={data.termKey}
          onSelectTerm={data.selectTerm}
          week={week}
          currentWeek={currentWeek}
          isCurrentTerm={isCurrentTerm}
          allWeeks={allWeeks}
          onSelectWeek={data.selectWeek}
          onAllWeeksChange={data.setAllWeeks}
          canExport={canExport}
          exporting={exporter.exporting}
          onExport={() => void exporter.exportICS()}
          unscheduledCount={unscheduled.length}
          onShowUnscheduled={() => setSelected(unscheduled)}
          loading={loading}
          onRefresh={handleRefresh}
        />

        {exporter.notice && (
          <Alert
            role="status"
            variant="light"
            color={exporter.notice.ok ? "green" : "orange"}
            radius={16}
            className={
              exporter.notice.ok
                ? "border border-[var(--ok-border)] bg-[var(--ok-soft)] px-4 py-2.5 text-xs text-[var(--ok-text)]"
                : "border border-[var(--warn-border)] bg-[var(--warn-soft)] px-4 py-2.5 text-xs text-[var(--warn-text)]"
            }
            styles={{ message: { color: "inherit", fontWeight: 500 } }}
          >
            {exporter.notice.text}
          </Alert>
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

        <div className="min-w-0 space-y-4">
          {!error && (
            <Card className="@container overflow-clip p-0!">
              {loading ? (
                <ScheduleSkeleton />
              ) : !schedule || schedule.items.length === 0 ? (
                <div
                  role="status"
                  className="p-8 py-14 text-center text-sm text-[var(--text-secondary)]"
                >
                  <p>{emptyTitle(kind, allWeeks)}</p>
                  {!allWeeks && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => data.setAllWeeks(true)}
                      className="mt-3"
                    >
                      查看整学期
                    </Button>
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
