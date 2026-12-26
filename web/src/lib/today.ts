import {
  api,
  isAbortError,
  isSessionExpiredError,
  type AcademicContext,
  type ScheduleCourse,
  type SchedulePeriod,
  type TodaySnapshot,
} from "./transport";
import { courseTiming } from "./schedule";

export function activeTermFor(ctx?: AcademicContext) {
  return ctx?.teachingTerm?.year ? ctx.teachingTerm : ctx?.administrativeTerm;
}

// Only the personal schedule for this teaching week can answer today's question.
export function currentSchedule({ academic, schedule }: TodaySnapshot) {
  const term = activeTermFor(academic);
  if (!academic?.isInTeachingWeek || !academic.week || !term || !schedule) return;
  if (schedule.term === `${term.year}-${term.semester}` && schedule.week === academic.week) return schedule;
}

export interface TimelineMarkerPosition {
  showMarker: boolean;
  beforeIndex: number;
  hasOngoing: boolean;
}

// Show the current-time divider only between classes (never below an ongoing class).
export function timelineMarkerPosition(
  dayCourses: readonly ScheduleCourse[],
  periods: readonly SchedulePeriod[],
  now: Date,
  isToday: boolean
): TimelineMarkerPosition {
  if (!isToday || dayCourses.length === 0) {
    return { showMarker: false, beforeIndex: -1, hasOngoing: false };
  }
  const timings = dayCourses.map((course) => courseTiming(course, [...periods], now));
  if (timings.some((t) => t.ongoing)) {
    return { showMarker: false, beforeIndex: -1, hasOngoing: true };
  }
  const upcomingIndex = timings.findIndex((t) => t.remaining > 0);
  if (upcomingIndex >= 0) {
    return { showMarker: true, beforeIndex: upcomingIndex, hasOngoing: false };
  }
  if (timings.some((t) => t.finished)) {
    return { showMarker: true, beforeIndex: dayCourses.length, hasOngoing: false };
  }
  return { showMarker: false, beforeIndex: -1, hasOngoing: false };
}

type TodayCallbacks = {
  update: (data: TodaySnapshot) => void;
  done: (incomplete: boolean) => void;
  expired: () => void;
};

// The local preview and the school lookup are independent. A late cache read
// can fill missing panels, but cannot replace a fresh result.
export function refreshToday({ update, done, expired }: TodayCallbacks) {
  let active = true;
  let incomplete = false;
  let data: TodaySnapshot = {};
  const controller = new AbortController();

  const stop = () => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    controller.abort();
  };

  const finish = () => {
    if (!active) return;
    stop();
    done(incomplete);
  };

  // Also cover an unresponsive browser connection or desktop bridge. Ignore
  // late replies after a timeout, a manual refresh, or leaving the page.
  const timer = setTimeout(() => {
    incomplete = true;
    finish();
  }, 12_000);

  function failed(error: unknown) {
    if (!active || isAbortError(error)) return;
    if (isSessionExpiredError(error)) {
      stop();
      expired();
      return;
    }
    incomplete = true;
  }

  function publish(next: TodaySnapshot) {
    if (!active) return;
    data = { ...data, ...next };
    update(data);
  }

  const reqOpts = { signal: controller.signal };

  async function preview() {
    try {
      const cached = await api.getTodaySnapshot(reqOpts);
      publish({ ...cached, ...data });
    } catch (error) {
      // Cache misses do not make an otherwise successful refresh fail.
      if (isSessionExpiredError(error)) failed(error);
    }
  }

  async function refresh() {
    // BYYT serializes requests for the same session. Fetch classes before notices.
    const academic = await api.getAcademicContext("", reqOpts);
    if (!active) return;
    // The general academic endpoint can fall back to a previous day for
    // manual term selection. Only the preview validates the date for today.
    if (academic.offline) {
      incomplete = true;
      return;
    }
    publish({ academic });
    const term = activeTermFor(academic);
    if (academic.isInTeachingWeek && academic.week && term?.year && term.semester) {
      try {
        const schedule = await api.getSchedule(
          term.year,
          term.semester,
          academic.week,
          "personal",
          reqOpts
        );
        publish({ schedule });
      } catch (error) {
        failed(error);
      }
    }
    if (!active) return;
    const notices = await api.getNotices(1, 3, reqOpts);
    publish({ notices });
  }

  void Promise.all([preview(), refresh().catch(failed)]).then(finish);
  return stop;
}
