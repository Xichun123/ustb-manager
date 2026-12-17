import { useCallback, useEffect, useState } from "react";
import {
  api,
  type ScheduleCourse,
  type ScheduleResult,
  type TermOption,
} from "../lib/transport";
import { Badge, Card, EmptyState, ErrorBanner, Modal } from "../components/UI";

const WEEKDAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const MAX_PERIODS = 12;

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
  }, [onSessionExpired]);

  const loadSchedule = useCallback(async () => {
    if (!year || !semester) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getSchedule(year, semester, allWeeks ? 0 : week);
      setSchedule(res);
    } catch (e: unknown) {
      const err = e as { isSessionExpired?: boolean; message?: string };
      if (err?.isSessionExpired) {
        onSessionExpired();
        return;
      }
      setError(err?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [year, semester, week, allWeeks, onSessionExpired]);

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">课程表</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {schedule
              ? `共 ${schedule.items.length} 节排课 · 点击课程查看教室与周次`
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
              disabled={allWeeks || week >= 25}
              onClick={() => setWeek((w) => Math.min(25, w + 1))}
              className="rounded-lg px-2.5 py-1 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
            >
              ›
            </button>
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={loadSchedule} />}

      <Card className="overflow-hidden p-0">
        {loading ? (
          <div className="py-14 text-center text-xs text-slate-400">正在加载课表…</div>
        ) : !schedule || schedule.items.length === 0 ? (
          <div className="p-3">
            <EmptyState title="当前周暂无课程" detail="可以切换到其他周次或点击周次胶囊查看总课表" />
          </div>
        ) : (
          <div className="overflow-x-auto py-3 pr-3">
            <div className="min-w-[680px]">
              <div className="grid grid-cols-[44px_repeat(7,1fr)] gap-1.5 pb-2 text-center text-xs font-medium text-slate-500">
                <div className="sticky left-0 z-20 bg-white dark:bg-[#131924]" />
                {WEEKDAYS.map((day, idx) => (
                  <div key={day} className="rounded-lg py-1">
                    <div>{day}</div>
                    {schedule.dates?.[String(idx + 1)] && (
                      <div className="mt-0.5 text-[10px] font-normal text-slate-400 tabular-nums">
                        {schedule.dates[String(idx + 1)].slice(5)}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="relative grid grid-cols-[44px_repeat(7,1fr)] gap-1.5">
                {/* Period index column (sticky flush to card left edge on narrow screens) */}
                <div className="sticky left-0 z-20 grid grid-rows-12 gap-1.5 bg-white pl-2 pr-1 dark:bg-[#131924]">
                {Array.from({ length: MAX_PERIODS }, (_, i) => (
                  <div
                    key={i}
                    className="flex h-12 items-center justify-center text-[11px] text-slate-400 tabular-nums"
                  >
                    {i + 1}
                  </div>
                ))}
              </div>

              {/* 7 day columns */}
              {Array.from({ length: 7 }, (_, dayIdx) => {
                const day = dayIdx + 1;
                const dayItems = schedule.items.filter((c) => c.weekday === day);
                return (
                  <div
                    key={day}
                    className="relative grid grid-rows-12 gap-1.5 rounded-xl bg-slate-50/60 p-0.5 dark:bg-slate-900/40"
                  >
                    {Array.from({ length: MAX_PERIODS }, (_, p) => (
                      <div
                        key={p}
                        className="h-12 rounded-md border border-dashed border-slate-200/50 dark:border-slate-800/50"
                      />
                    ))}
                    {dayItems.map((course) => {
                      const topRow = Math.max(1, Math.min(MAX_PERIODS, course.startPeriod));
                      const span = Math.max(1, course.endPeriod - course.startPeriod + 1);
                      const topPx = (topRow - 1) * (48 + 6) + 2;
                      const heightPx = span * 48 + (span - 1) * 6 - 4;
                      return (
                        <button
                          key={course.courseId + course.startPeriod + course.weekText}
                          type="button"
                          onClick={() => setSelected(course)}
                          style={{ top: `${topPx}px`, height: `${heightPx}px` }}
                          className={`absolute right-0.5 left-0.5 flex flex-col justify-between overflow-hidden rounded-lg border p-1.5 text-left text-[11px] leading-tight transition hover:brightness-95 ${colorForCourse(
                            course.courseName
                          )}`}
                        >
                          <span className="line-clamp-2 font-semibold">{course.courseName}</span>
                          <span className="truncate opacity-80">{course.location || course.teacher}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
              </div>
            </div>
          </div>
        )}
      </Card>

      {selected && (
        <Modal onClose={() => setSelected(null)} className="w-full max-w-sm">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-base font-semibold">{selected.courseName}</h3>
            <Badge tone="indigo">
              第 {selected.startPeriod}–{selected.endPeriod} 节
            </Badge>
          </div>
          <dl className="mt-4 space-y-2 text-sm">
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
            className="mt-5 w-full rounded-xl bg-slate-900 py-2 text-xs font-medium text-white dark:bg-slate-100 dark:text-slate-900"
          >
            关闭
          </button>
        </Modal>
      )}
    </div>
  );
}
