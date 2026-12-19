import { api, type AcademicContext, type TodaySnapshot } from "./transport";

export function activeTermFor(ctx?: AcademicContext) {
  return ctx?.teachingTerm?.year ? ctx.teachingTerm : ctx?.administrativeTerm;
}

// Only the personal schedule for this teaching week can answer today's question.
export function currentSchedule({ academic, schedule }: TodaySnapshot) {
  const term = activeTermFor(academic);
  if (!academic?.isInTeachingWeek || !academic.week || !term || !schedule) return;
  if (schedule.term === `${term.year}-${term.semester}` && schedule.week === academic.week) return schedule;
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
  const stop = () => {
    active = false;
    clearTimeout(timer);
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
    if (!active) return;
    if ((error as { isSessionExpired?: boolean })?.isSessionExpired) {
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

  async function preview() {
    try {
      const cached = await api.getTodaySnapshot();
      publish({ ...cached, ...data });
    } catch (error) {
      // Cache misses do not make an otherwise successful refresh fail.
      if ((error as { isSessionExpired?: boolean })?.isSessionExpired) failed(error);
    }
  }

  async function refresh() {
    // BYYT serializes requests for the same session. Give the timetable priority
    // over the grade report and notifications, which can take much longer.
    const academic = await api.getAcademicContext();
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
        const schedule = await api.getSchedule(term.year, term.semester, academic.week);
        publish({ schedule });
      } catch (error) {
        failed(error);
      }
    }
    if (!active) return;
    await Promise.all([
      api.getGradeSummary().then((summary) => publish({ summary })).catch(failed),
      api.getNotices(1, 3).then((notices) => publish({ notices })).catch(failed),
    ]);
  }

  void Promise.all([preview(), refresh().catch(failed)]).then(finish);
  return stop;
}
