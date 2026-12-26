import { useEffect, useRef, useState, type RefObject } from "react";
import {
  api,
  getErrorMessage,
  isSessionExpiredError,
  type ScheduleResult,
  type TermOption,
} from "../../lib/transport";
import { buildScheduleICS, downloadICS } from "../../lib/ics";
import { mergePeriods, termLabel } from "../../lib/schedule";
import type { WeekAnchor } from "./useScheduleData";

interface ExportNotice {
  ok: boolean;
  text: string;
}

interface ScheduleExportOptions {
  year: string;
  semester: string;
  terms: TermOption[];
  schedule: ScheduleResult | null;
  periods: ScheduleResult["periods"];
  allWeeks: boolean;
  isCurrentTerm: boolean;
  currentWeek: number | null;
  weekAnchorRef: RefObject<WeekAnchor | null>;
  // The notice is dismissed whenever this key changes (a new timetable request).
  resetKey: string;
  onSessionExpired: () => void;
}

export function useScheduleExport({
  year,
  semester,
  terms,
  schedule,
  periods,
  allWeeks,
  isCurrentTerm,
  currentWeek,
  weekAnchorRef,
  resetKey,
  onSessionExpired,
}: ScheduleExportOptions) {
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<ExportNotice | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => setNotice(null), [resetKey]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4_500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const exportICS = async () => {
    if (exporting || !schedule || !year || !semester) return;
    setExporting(true);
    setNotice(null);
    try {
      const termKey = `${year}-${semester}`;
      const selectedTermName =
        terms.find((t) => `${t.year}-${t.semester}` === termKey)?.name ||
        schedule.termLabel ||
        termLabel(termKey);

      let exportCourses = schedule.items;
      let exportPeriods = periods;
      let anchor =
        schedule.week && schedule.dates && Object.keys(schedule.dates).length > 0
          ? { term: termKey, week: schedule.week, dates: schedule.dates }
          : weekAnchorRef.current?.term === termKey
            ? weekAnchorRef.current
            : null;

      // Prefer full-semester timetable when currently viewing a single week.
      if (!allWeeks) {
        try {
          const full = await api.getSchedule(year, semester, 0, "personal");
          if (full.items.length > 0) {
            exportCourses = full.items;
            if (full.periods.length > 0) exportPeriods = mergePeriods(full, null);
          }
        } catch (err) {
          if (isSessionExpiredError(err)) {
            onSessionExpired();
            return;
          }
          // Fall back cleanly to currently displayed courses if full-term fetch fails.
        }
      }

      if (!anchor) {
        try {
          const refWeek = isCurrentTerm && currentWeek ? currentWeek : 1;
          const ref = await api.getSchedule(year, semester, refWeek, "personal");
          if (ref.dates && Object.keys(ref.dates).length > 0) {
            anchor = { term: termKey, week: ref.week ?? refWeek, dates: ref.dates };
            weekAnchorRef.current = anchor;
          }
        } catch (err) {
          if (isSessionExpiredError(err)) {
            onSessionExpired();
            return;
          }
        }
      }

      const ics = buildScheduleICS(exportCourses, {
        termName: selectedTermName,
        termCode: termKey,
        periods: exportPeriods.length > 0 ? exportPeriods : undefined,
        anchorWeek: anchor?.week,
        weekDates: anchor?.dates,
      });

      if (!mountedRef.current) return;

      if (!ics) {
        setNotice({ ok: false, text: "当前学期暂无可导出的定时排课或缺少周次日期。" });
        return;
      }

      const eventCount = (ics.match(/BEGIN:VEVENT/g) ?? []).length;
      const uniqueCourses = new Set(
        exportCourses
          .filter((c) => c.weekday >= 1 && c.weekday <= 7 && c.startPeriod > 0)
          .map((c) => c.courseCode || c.courseName)
      ).size;

      downloadICS(`北科课表-${termKey}.ics`, ics);
      setNotice({
        ok: true,
        text: `已导出 ${selectedTermName} 课表日历（${uniqueCourses} 门课，共 ${eventCount} 节日程）。`,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (isSessionExpiredError(err)) {
        onSessionExpired();
        return;
      }
      setNotice({ ok: false, text: getErrorMessage(err, "课表日历导出失败，请稍后重试") });
    } finally {
      if (mountedRef.current) setExporting(false);
    }
  };

  return {
    exporting,
    notice,
    exportICS,
    clearNotice: () => setNotice(null),
  };
}
