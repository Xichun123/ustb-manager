import { useEffect, useState } from "react";
import {
  api,
  type ScheduleCourse,
  type ScheduleResult,
  type TermOption,
} from "../lib/transport";
import { Badge, Card, EmptyState, ErrorBanner, Modal } from "../components/UI";

const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
function timetable(schedule: ScheduleResult | null) {
  const byNumber = new Map(schedule?.periods?.map((p) => [p.number, p]));
  const last = Math.max(0, ...byNumber.keys(), ...(schedule?.items ?? []).map((c) => c.endPeriod));
  return Array.from({ length: last }, (_, index) => byNumber.get(index + 1) ?? {
    number: index + 1, start: "", end: "",
  });
}

const CARD_PALETTE = [
  "bg-indigo-50 border-indigo-200/80 text-indigo-900 dark:bg-indigo-950/60 dark:border-indigo-800/70 dark:text-indigo-100",
  "bg-sky-50 border-sky-200/80 text-sky-900 dark:bg-sky-950/60 dark:border-sky-800/70 dark:text-sky-100",
  "bg-emerald-50 border-emerald-200/80 text-emerald-900 dark:bg-emerald-950/60 dark:border-emerald-800/70 dark:text-emerald-100",
  "bg-amber-50 border-amber-200/80 text-amber-900 dark:bg-amber-950/60 dark:border-amber-800/70 dark:text-amber-100",
  "bg-violet-50 border-violet-200/80 text-violet-900 dark:bg-violet-950/60 dark:border-violet-800/70 dark:text-violet-100",
];

function colorForCourse(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return CARD_PALETTE[Math.abs(h) % CARD_PALETTE.length];
}

export function SchedulePage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [week, setWeek] = useState<number>(1);
  const [allWeeks, setAllWeeks] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleResult | null>(null);
  const [selected, setSelected] = useState<ScheduleCourse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const periods = timetable(schedule);
  const unscheduled = schedule?.unscheduled ?? [];
  const selectedTimes = selected?.weekday
    ? [periods[selected.startPeriod - 1]?.start, periods[selected.endPeriod - 1]?.end]
    : [];

  const [initRetry, setInitRetry] = useState(0);
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [termList, ac] = await Promise.all([api.getTerms(), api.getAcademicContext()]);
        if (!mounted) return;
        setTerms(termList);
        const preferred = ac?.teachingTerm?.year ? ac.teachingTerm : ac?.administrativeTerm;
        setYear(preferred?.year || termList[0]?.year || "");
        setSemester(preferred?.semester || termList[0]?.semester || "");
        if (ac.week && ac.week > 0) setWeek(ac.week);
      } catch (e: unknown) {
        const err = e as { isSessionExpired?: boolean; message?: string };
        if (err?.isSessionExpired) {
          onSessionExpired();
          return;
        }
        setError(err?.message ?? String(e));
        setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [onSessionExpired, initRetry]);

  useEffect(() => {
    if (!year || !semester) return;
    let active = true;
    setLoading(true);
    setError(null);
    setSchedule(null);
    api.getSchedule(year, semester, allWeeks ? 0 : week)
      .then((res) => { if (active) setSchedule(res); })
      .catch((err) => {
        if (!active) return;
        if (err?.isSessionExpired) return onSessionExpired();
        setError(err?.message ?? String(err));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [year, semester, week, allWeeks, onSessionExpired, retry]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">课程表</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {schedule
              ? `${schedule.items.length} 条排课${unscheduled.length ? ` · 本学期另有 ${unscheduled.length} 门未排时间` : ""}`
              : "选择学期与教学周"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            name="scheduleTerm"
            aria-label="选择学期"
            value={`${year}-${semester}`}
            onChange={(e) => {
              const found = terms.find((t) => `${t.year}-${t.semester}` === e.target.value);
              if (found) {
                setYear(found.year);
                setSemester(found.semester);
              }
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium outline-none dark:border-slate-700 dark:bg-slate-900"
          >
            {terms.map((t) => (
              <option key={t.code} value={`${t.year}-${t.semester}`}>
                {t.name}
              </option>
            ))}
          </select>

          <div className="flex items-center rounded-xl border border-slate-200 bg-white p-0.5 text-xs dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              aria-label="上一周"
              disabled={allWeeks || week <= 1}
              onClick={() => setWeek((w) => Math.max(1, w - 1))}
              className="rounded-lg px-2.5 py-1 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => setAllWeeks((v) => !v)}
              className="px-2.5 py-1 font-medium tabular-nums"
            >
              {allWeeks ? "总课表" : `第 ${week} 周`}
            </button>
            <button
              type="button"
              aria-label="下一周"
              disabled={allWeeks || week >= 25}
              onClick={() => setWeek((w) => Math.min(25, w + 1))}
              className="rounded-lg px-2.5 py-1 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
            >
              ›
            </button>
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => (year ? setRetry : setInitRetry)((n) => n + 1)} />}

      <Card className="@container overflow-hidden p-0">
        {loading ? (
          <div className="py-14 text-center text-xs text-slate-400">正在加载课表…</div>
        ) : !schedule || schedule.items.length === 0 ? (
          <div className="p-3">
            <EmptyState title={allWeeks ? "本学期暂无定时课程" : "当前周暂无定时课程"} />
          </div>
        ) : (
          <>
          <p className="px-3 pt-2 text-xs text-slate-600 @min-[732px]:hidden dark:text-slate-300">左右滑动查看整周课表</p>
          <div className="overflow-x-auto py-3 pr-3" role="region" aria-label="每周课程表" tabIndex={0}>
            <div className="grid min-w-[720px] grid-cols-[60px_repeat(7,minmax(0,1fr))] gap-1.5">
              <div className="sticky left-0 z-20 flex items-center justify-center bg-white text-xs text-slate-500 dark:bg-[#131924] dark:text-slate-400">节次</div>
              {WEEKDAYS.map((day, idx) => (
                <div key={day} className="py-1 text-center text-xs font-medium">
                  {day}
                  <div className="text-slate-500 tabular-nums dark:text-slate-400">
                    {schedule.dates?.[String(idx + 1)]?.slice(5)}
                  </div>
                </div>
              ))}
              <div className="sticky left-0 z-20 grid auto-rows-[60px] gap-1.5 bg-white text-center tabular-nums dark:bg-[#131924]">
                {periods.map((period) => (
                  <div key={period.number} className="flex flex-col justify-center text-[11px] leading-4 text-slate-500 dark:text-slate-400">
                    <strong className="text-sm text-slate-800 dark:text-slate-100">{period.number}</strong>
                    {period.start && <span>{period.start}</span>}
                    {period.end && <span>{period.end}</span>}
                  </div>
                ))}
              </div>
              {WEEKDAYS.map((day, i) => (
                <div key={day} className="grid auto-rows-[60px] grid-cols-1 gap-1.5">
                  {periods.map((period) => (
                    <div key={period.number} style={{ gridArea: `${period.number} / 1` }}
                      className="rounded-lg border border-dashed border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/40" />
                  ))}
                  {schedule.items.filter((c) => c.weekday === i + 1).map((course) => (
                    <button
                      key={course.courseId + course.startPeriod + course.weekText}
                      type="button"
                      onClick={() => setSelected(course)}
                      style={{ gridArea: `${course.startPeriod} / 1 / ${course.endPeriod + 1} / 2` }}
                      className={`z-10 flex min-w-0 flex-col justify-between overflow-hidden rounded-lg border p-1.5 text-left text-xs leading-tight hover:brightness-95 ${colorForCourse(course.courseName)}`}
                    >
                      <span className="line-clamp-2 font-semibold">{course.courseName}</span>
                      <span className="w-full truncate opacity-80">{course.location || course.teacher}</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
          </>
        )}
      </Card>

      {!loading && unscheduled.length > 0 && (
        <Card>
          <h2 className="font-semibold">本学期未排时间地点的课程</h2>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {unscheduled.map((course) => (
              <li key={course.courseId + course.weekText}>
                <button type="button" onClick={() => setSelected(course)}
                  className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm hover:text-indigo-600">
                  <span className="break-words">{course.courseName}</span>
                  <span className="text-right text-xs text-slate-500 dark:text-slate-400">{course.weekText || "周次待定"} ›</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {selected && (
        <Modal label={selected.courseName} onClose={() => setSelected(null)} className="max-h-[85dvh] w-full max-w-sm overflow-y-auto">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-base font-semibold">{selected.courseName}</h3>
            <Badge tone="indigo">
              {selected.weekday ? `第 ${selected.startPeriod}–${selected.endPeriod} 节` : "未排时间"}
            </Badge>
          </div>
          <dl className="mt-4 space-y-2 text-sm">
            {selectedTimes.length === 2 && selectedTimes.every(Boolean) && (
              <div className="flex justify-between">
                <dt className="text-slate-500">上课时间</dt>
                <dd className="tabular-nums">{selectedTimes.join("–")}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt className="text-slate-400">授课教师</dt>
              <dd>{selected.teacher || "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">上课地点</dt>
              <dd>{[selected.campus, selected.location].filter(Boolean).join(" · ") || "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">教学周次</dt>
              <dd className="tabular-nums">{selected.weekText || "—"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-400">课程代码</dt>
              <dd className="font-mono text-xs">{selected.courseCode || "—"}</dd>
            </div>
          </dl>
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="mt-5 min-h-11 w-full rounded-xl bg-slate-900 py-2 text-sm font-medium text-white dark:bg-slate-100 dark:text-slate-900"
          >
            关闭
          </button>
        </Modal>
      )}
    </div>
  );
}
