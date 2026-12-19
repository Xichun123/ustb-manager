import { useEffect, useState } from "react";
import {
  api,
  type ScheduleKind,
  type ScheduleResult,
  type TermOption,
} from "../lib/transport";
import { Card, ErrorBanner } from "../components/UI";
import { compareCourses, type DisplayCourse } from "../lib/schedule";
import { ScheduleGrid, WEEKDAYS } from "./ScheduleGrid";
import { ScheduleDetails } from "./ScheduleDetails";

const SOURCES = {
  personal: "个人课表",
  recommended: "推荐课表",
  cart: "购物车课表",
} satisfies Record<ScheduleKind, string>;

function emptyTitle(kind: ScheduleKind, allWeeks: boolean) {
  const when = allWeeks ? "本学期" : "本周";
  if (kind === "cart") return `教务系统未返回${when}的购物车排课`;
  if (kind === "recommended") return `${when}暂无推荐排课`;
  return allWeeks ? "本学期暂无定时课程" : "当前周暂无定时课程";
}

function timetable(schedule: ScheduleResult | null, personal: ScheduleResult | null) {
  const byNumber = new Map([...(personal?.periods ?? []), ...(schedule?.periods ?? [])].map((p) => [p.number, p]));
  const last = Math.max(0, ...byNumber.keys(), ...(schedule?.items ?? []).map((c) => c.endPeriod),
    ...(personal?.items ?? []).map((c) => c.endPeriod));
  return Array.from({ length: last }, (_, index) => byNumber.get(index + 1) ?? {
    number: index + 1, start: "", end: "",
  });
}

// Compare only matching terms and weeks, with independent errors and offline status.
// A failed second query must leave the cart available.
function usePersonalOverlay(cart: ScheduleResult | null, year: string, semester: string, onSessionExpired: () => void) {
  const [result, setResult] = useState<{ cart: ScheduleResult; data?: ScheduleResult; error?: string } | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setResult(null);
    if (!cart || cart.term !== `${year}-${semester}`) return;
    let active = true;
    api.getSchedule(year, semester, cart.week ?? 0, "personal")
      .then((data) => { if (active) setResult({ cart, data }); })
      .catch((err) => {
        if (!active) return;
        if (err?.isSessionExpired) return onSessionExpired();
        setResult({ cart, error: "已选课暂时无法加载，当前只显示购物车排课。" });
      });
    return () => { active = false; };
  }, [cart, year, semester, onSessionExpired, retry]);
  const current = result?.cart === cart ? result : null;
  return { data: current?.data ?? null, error: current?.error, retry: () => setRetry((n) => n + 1) };
}

export function SchedulePage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [week, setWeek] = useState<number>(1);
  const [allWeeks, setAllWeeks] = useState(false);
  const [schedule, setSchedule] = useState<ScheduleResult | null>(null);
  const [kind, setKind] = useState<ScheduleKind>("personal");
  const [selected, setSelected] = useState<DisplayCourse[] | null>(null);
  const [compare, setCompare] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const canCompare = kind === "cart" && !!schedule?.items.length;
  const overlay = usePersonalOverlay(canCompare && compare ? schedule : null, year, semester, onSessionExpired);
  const periods = timetable(schedule, overlay.data);
  const unscheduled = schedule?.unscheduled ?? [];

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
        if (!mounted) return;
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
    api.getSchedule(year, semester, allWeeks ? 0 : week, kind)
      .then((res) => { if (active) setSchedule(res); })
      .catch((err) => {
        if (!active) return;
        if (err?.isSessionExpired) return onSessionExpired();
        setError(err?.message ?? String(err));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [year, semester, week, allWeeks, kind, onSessionExpired, retry]);

  return (
    <div className="@container space-y-3">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 @min-[610px]:grid-cols-[1fr_auto_auto]">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">课程表</h1>
          <div role="status" className="mt-0.5 flex flex-wrap gap-x-2 text-[13px] text-slate-600 dark:text-slate-300">
            {schedule ? `${kind === "cart" ? "购物车 " : ""}${schedule.items.length} 条排课` : loading ? "正在加载…" : "选择学期与教学周"}
            {unscheduled.length > 0 && (
              <button type="button" onClick={() => setSelected(unscheduled)}
                className="text-indigo-700 underline underline-offset-2 dark:text-indigo-300">
                {unscheduled.length} 门未排时间
              </button>
            )}
          </div>
        </div>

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
          className="min-h-10 max-w-full rounded-xl border border-slate-200 bg-white px-2 text-[13px] font-medium dark:border-slate-700 dark:bg-slate-900"
        >
          {terms.map((t) => (
            <option key={t.code} value={`${t.year}-${t.semester}`}>
              {t.name}
            </option>
          ))}
        </select>

        <div className="col-span-full grid grid-cols-[2.75rem_1fr_2.75rem_1fr] items-center justify-items-stretch rounded-xl @min-[610px]:col-span-1 @min-[610px]:grid-cols-[2.5rem_5rem_2.5rem_5rem] border border-slate-200 bg-white p-0.5 text-[13px] dark:border-slate-700 dark:bg-slate-900">
          <button
            type="button" aria-label="上一周" disabled={allWeeks || week <= 1}
            onClick={() => setWeek((w) => Math.max(1, w - 1))}
            className="min-h-10 rounded-lg text-lg hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
          >‹</button>
          <button type="button" aria-pressed={!allWeeks} onClick={() => setAllWeeks(false)}
            className="min-h-10 rounded-lg px-2 font-medium tabular-nums aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700 dark:aria-pressed:bg-indigo-950 dark:aria-pressed:text-indigo-200">
            第 {week} 周
          </button>
          <button
            type="button" aria-label="下一周" disabled={allWeeks || week >= 25}
            onClick={() => setWeek((w) => Math.min(25, w + 1))}
            className="min-h-10 rounded-lg text-lg hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
          >›</button>
          <button type="button" aria-pressed={allWeeks} onClick={() => setAllWeeks(true)}
            className="min-h-10 rounded-lg px-2 font-medium aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700 dark:aria-pressed:bg-indigo-950 dark:aria-pressed:text-indigo-200">
            整学期
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <fieldset className="grid w-full min-w-0 grid-cols-3 rounded-xl border border-slate-200 bg-white p-1 sm:w-auto dark:border-slate-700 dark:bg-slate-900">
          <legend className="sr-only">课表类型</legend>
          {(Object.keys(SOURCES) as ScheduleKind[]).map((key) => (
            <label key={key} className="relative">
              <input type="radio" name="scheduleKind" value={key} checked={kind === key}
                onChange={() => { setCompare(false); setKind(key); }} className="peer absolute inset-0 h-full w-full cursor-pointer appearance-none rounded-lg checked:bg-indigo-600 focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2" />
              <span className="pointer-events-none relative flex min-h-10 items-center justify-center px-1 text-sm font-medium text-slate-600 peer-checked:text-white sm:px-4 dark:text-slate-300 dark:peer-checked:text-white">
                {SOURCES[key]}
              </span>
            </label>
          ))}
        </fieldset>
        {kind !== "personal" && (
          <p className="text-[13px] text-slate-600 dark:text-slate-300">
            {kind === "recommended" ? "学校推荐的排课，仅供选课参考。" : "加入购物车后仍需正式选课。"}
          </p>
        )}
      </div>

      {canCompare && (
        <div className="flex flex-wrap items-center gap-x-4 text-sm">
          <label className="flex min-h-10 cursor-pointer items-center gap-2">
            <input type="checkbox" checked={compare} onChange={(event) => setCompare(event.target.checked)}
              className="size-4 accent-indigo-600" />
            同时显示已选课
          </label>
          {compare && !overlay.error && (
            <span role="status" className="text-[13px] text-slate-600 dark:text-slate-300">
              {!overlay.data ? "正在加载已选课…" : overlay.data.offline ? "已选课来自上次保存的个人课表。" :
                overlay.data.items.length ? `已选课有 ${overlay.data.items.length} 条排课，点开可核对周次。` : "所选时段暂无已选课。"}
            </span>
          )}
        </div>
      )}
      {overlay.error && <ErrorBanner message={overlay.error} onRetry={overlay.retry} />}
      {error && <ErrorBanner message={error} onRetry={() => (year ? setRetry : setInitRetry)((n) => n + 1)} />}
      {schedule?.offline && (
        <div role="status" className="flex items-center justify-between gap-2 text-sm text-amber-800 dark:text-amber-200">
          正在显示上次保存的{SOURCES[kind]}，排课可能已变化。
          <button type="button" className="shrink-0 p-2 underline" onClick={() => setRetry((n) => n + 1)}>重新加载</button>
        </div>
      )}

      {!error && (
        <Card className="@container overflow-hidden p-0!">
          {loading ? (
            <div className="py-14 text-center text-sm text-slate-600 dark:text-slate-300">正在加载课表…</div>
          ) : !schedule || schedule.items.length === 0 ? (
            <div role="status" className="p-4 py-10 text-center text-sm text-slate-600 dark:text-slate-300">
              <p>{emptyTitle(kind, allWeeks)}</p>
              {!allWeeks && (
                <button type="button" onClick={() => setAllWeeks(true)}
                  className="mt-1 min-h-11 px-3 font-medium text-indigo-700 dark:text-indigo-300">查看整学期</button>
              )}
            </div>
          ) : (
            <ScheduleGrid
              items={overlay.data ? compareCourses(schedule.items, overlay.data.items) : schedule.items}
              periods={periods} dates={schedule.dates} onSelect={setSelected}
            />
          )}
        </Card>
      )}

      {!loading && unscheduled.length > 0 && (
        <Card>
          <h2 className="font-semibold">本学期未排时间地点的课程</h2>
          <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
            {unscheduled.map((course) => (
              <li key={course.courseId + course.weekText}>
                <button type="button" onClick={() => setSelected([course])}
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
        <ScheduleDetails courses={selected} source={selected[0].origin ? "课程对照" : SOURCES[kind]} periods={periods}
          day={WEEKDAYS[selected[0].weekday - 1]} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
