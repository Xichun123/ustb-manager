import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, type AcademicContext, type ScheduleCourse, type TodaySnapshot } from "./transport";
import { currentSchedule, refreshToday, timelineMarkerPosition } from "./today";

const term = { year: "2026-2027", semester: "1", code: "2026-2027-1", label: "秋季" };
const academic: AcademicContext = {
  date: "2026-12-19", administrativeTerm: term, teachingTerm: term,
  isSummerSemester: false, isInTeachingWeek: true, week: 14,
};
const schedule = {
  term: term.code, termLabel: term.label, week: 14, items: [], unscheduled: [], dates: {}, periods: [],
};
const preview = {
  academic: { ...academic, offline: true },
  schedule: { ...schedule, offline: true },
};

function start() {
  const update = vi.fn<(data: TodaySnapshot) => void>();
  const done = vi.fn();
  const expired = vi.fn();
  const stop = refreshToday({ update, done, expired });
  return { update, done, expired, stop, last: () => update.mock.lastCall?.[0] ?? {} };
}

describe("today refresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(api, "getTodaySnapshot").mockResolvedValue(preview);
    vi.spyOn(api, "getAcademicContext").mockResolvedValue(academic);
    vi.spyOn(api, "getSchedule").mockResolvedValue(schedule);
    vi.spyOn(api, "getGradeSummary").mockResolvedValue({ earnedCredits: 0, passedCourses: 0, failedCourses: 0 });
    vi.spyOn(api, "getNotices").mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 3 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("shows the preview before BYYT replies, then stops waiting and ignores late replies", async () => {
    let resolve!: (ctx: AcademicContext) => void;
    vi.mocked(api.getAcademicContext).mockReturnValue(new Promise((r) => { resolve = r; }));
    const view = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(view.last()).toEqual(preview);
    expect(view.done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(view.done).toHaveBeenCalledWith(true);
    resolve(academic);
    await vi.advanceTimersByTimeAsync(0);
    expect(view.last()).toEqual(preview);
    expect(api.getSchedule).not.toHaveBeenCalled();
    expect(view.expired).not.toHaveBeenCalled();
  });

  it("refreshes the timetable and notices without requesting grades or letting a late preview overwrite them", async () => {
    vi.mocked(api.getTodaySnapshot).mockImplementation(() => new Promise((r) => setTimeout(() => r(preview), 100)));
    const view = start();
    await vi.advanceTimersByTimeAsync(101);
    expect(api.getSchedule).toHaveBeenCalledWith(
      term.year,
      term.semester,
      14,
      "personal",
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(currentSchedule(view.last())).toBe(schedule);
    expect(view.last().notices).toBeDefined();
    expect(api.getGradeSummary).not.toHaveBeenCalled();
    expect(view.done).toHaveBeenCalledWith(false);
  });

  it("publishes classes before notices arrive and aborts pending requests on leaving", async () => {
    let capturedSignal: AbortSignal | undefined;
    vi.mocked(api.getNotices).mockImplementation((_p, _ps, opts) => {
      capturedSignal = opts?.signal;
      return new Promise((resolve) => {
        setTimeout(() => resolve({ items: [], total: 0, page: 1, pageSize: 3 }), 100);
      });
    });
    const view = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(currentSchedule(view.last())).toBe(schedule);
    expect(view.done).not.toHaveBeenCalled();
    expect(capturedSignal?.aborted).toBe(false);
    view.stop();
    expect(capturedSignal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(view.last().notices).toBeUndefined();
    expect(view.done).not.toHaveBeenCalled();
  });

  it("stops after an offline term response and retries normally once connected", async () => {
    vi.mocked(api.getAcademicContext).mockResolvedValueOnce(preview.academic);
    const offline = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(offline.last().schedule?.offline).toBe(true);
    expect(api.getGradeSummary).not.toHaveBeenCalled();
    expect(api.getNotices).not.toHaveBeenCalled();
    const retry = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(retry.done).toHaveBeenCalledWith(false);
    expect(retry.last().academic?.offline).toBeFalsy();
    expect(retry.last().schedule?.offline).toBeFalsy();
  });

  it("does not promote yesterday's offline term when today's preview is empty", async () => {
    vi.mocked(api.getTodaySnapshot).mockResolvedValue({});
    vi.mocked(api.getAcademicContext).mockResolvedValue({ ...academic, date: "2026-12-18", offline: true });
    const view = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(view.last().academic).toBeUndefined();
    expect(view.done).toHaveBeenCalledWith(true);
    expect(api.getSchedule).not.toHaveBeenCalled();
  });

  it("keeps an unavailable schedule distinct from a verified empty day", async () => {
    vi.mocked(api.getTodaySnapshot).mockResolvedValue({});
    vi.mocked(api.getSchedule).mockRejectedValue(new ApiError("网络暂不可用", 503));
    const view = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(view.done).toHaveBeenCalledWith(true);
    expect(currentSchedule(view.last())).toBeUndefined();
    expect(view.last().notices).toBeDefined();
    expect(view.expired).not.toHaveBeenCalled();
  });

  it("does not show a previous week or a whole term on the home screen", async () => {
    expect(currentSchedule({ academic, schedule: { ...schedule, week: 13 } })).toBeUndefined();
    expect(currentSchedule({ academic, schedule: { ...schedule, week: undefined } })).toBeUndefined();
    vi.mocked(api.getAcademicContext).mockResolvedValue({ ...academic, week: undefined, isInTeachingWeek: false });
    const view = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(currentSchedule(view.last())).toBeUndefined();
    expect(api.getSchedule).not.toHaveBeenCalled();
  });

  it("respects explicit authentication failure even when cached data exists", async () => {
    vi.mocked(api.getAcademicContext).mockRejectedValue(new ApiError("Unauthorized", 401));
    const view = start();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(view.expired).toHaveBeenCalledTimes(1);
    expect(view.done).not.toHaveBeenCalled();
  });
});

describe("timelineMarkerPosition", () => {
  const periods = [
    { number: 1, start: "08:00", end: "08:45" },
    { number: 2, start: "08:50", end: "09:35" },
    { number: 3, start: "09:55", end: "10:40" },
    { number: 4, start: "10:50", end: "11:30" },
  ];
  const makeLesson = (start: number, end: number): ScheduleCourse => ({
    courseId: `c-${start}`,
    courseCode: `CS${start}`,
    courseName: `课程${start}`,
    teacher: "张明远",
    weekday: 2,
    startPeriod: start,
    endPeriod: end,
    weeks: [14],
    weekText: "14周",
    location: "机电楼 304",
  });
  const lessons = [makeLesson(1, 2), makeLesson(3, 4)];
  const tuesday = (hour: number, minute: number) => new Date(2026, 11, 22, hour, minute);

  it("suppresses the gap divider while any class is ongoing instead of placing it below the active class", () => {
    expect(timelineMarkerPosition(lessons, periods, tuesday(8, 30), true)).toEqual({
      showMarker: false,
      beforeIndex: -1,
      hasOngoing: true,
    });
    expect(timelineMarkerPosition(lessons, periods, tuesday(10, 15), true)).toEqual({
      showMarker: false,
      beforeIndex: -1,
      hasOngoing: true,
    });
  });

  it("places the divider before the first class, between classes, and after the last finished class", () => {
    expect(timelineMarkerPosition(lessons, periods, tuesday(7, 45), true)).toEqual({
      showMarker: true,
      beforeIndex: 0,
      hasOngoing: false,
    });
    expect(timelineMarkerPosition(lessons, periods, tuesday(9, 45), true)).toEqual({
      showMarker: true,
      beforeIndex: 1,
      hasOngoing: false,
    });
    expect(timelineMarkerPosition(lessons, periods, tuesday(12, 0), true)).toEqual({
      showMarker: true,
      beforeIndex: 2,
      hasOngoing: false,
    });
  });

  it("hides the divider on other weekdays, empty days, or unknown period schedules", () => {
    expect(timelineMarkerPosition(lessons, periods, tuesday(9, 45), false).showMarker).toBe(false);
    expect(timelineMarkerPosition([], periods, tuesday(9, 45), true).showMarker).toBe(false);
    expect(timelineMarkerPosition(lessons, [], tuesday(9, 45), true).showMarker).toBe(false);
  });
});
