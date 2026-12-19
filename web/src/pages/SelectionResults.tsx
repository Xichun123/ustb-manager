import { useEffect, useState } from "react";
import { IconBack } from "../components/Icons";
import { Badge } from "../components/UI";
import { groupCourses, loadCourseHistory, type Course, type CourseHistory } from "../lib/selection";
import { api, type PreflightResult, type SelectionCoursePage } from "../lib/transport";

type Actions = {
  onManage: () => void;
  onSessionExpired: () => void;
  onPreflight: (id: string) => Promise<PreflightResult | undefined>;
  onSelect: (course: Course, mode: "select" | "cart") => Promise<PreflightResult | undefined>;
};

const labels = { pending: "待选课程", selected: "本次已选", passed: "已修通过" };
const button = "min-h-9 rounded-lg border px-2.5 text-xs font-medium max-sm:min-h-11 max-[355px]:px-1.5";

function Chevron({ open }: { open: boolean }) {
  return <IconBack aria-hidden="true" size={16} className={`shrink-0 text-slate-500 dark:text-slate-400 ${open ? "-rotate-90" : "rotate-180"}`} />;
}

function useHistory(onSessionExpired: () => void) {
  const [data, setData] = useState<CourseHistory>();
  const [request, setRequest] = useState<"idle" | "loading" | "ready" | "error">("idle");
  useEffect(() => {
    if (request !== "loading") return;
    let cancelled = false;
    loadCourseHistory((page) => api.getGrades("", "", "", page, 100), () => cancelled).then((records) => {
      if (cancelled) return;
      setData(records);
      setRequest("ready");
    }).catch((err) => {
      if (cancelled) return;
      if (err?.isSessionExpired) return onSessionExpired();
      setRequest("error");
    });
    return () => { cancelled = true; };
  }, [request, onSessionExpired]);
  return {
    data, request,
    load: () => { if (request === "idle") setRequest("loading"); },
    retry: () => setRequest("loading"),
  };
}

type History = ReturnType<typeof useHistory>;

export function SelectionResults({ courses, searching, ...actions }: Actions & {
  courses: SelectionCoursePage;
  searching: boolean;
}) {
  const groups = groupCourses(courses.items);
  const [expanded, setExpanded] = useState({ pending: true, selected: searching, passed: searching });
  const history = useHistory(actions.onSessionExpired);
  const paged = courses.total > courses.pageSize;
  return (
    <>
      {paged && <p className="text-xs text-slate-600 dark:text-slate-300">共 {courses.total} 条，以下按本页课程分组</p>}
      {!groups.pending.length && !searching && (
        <p className="text-sm text-slate-600 dark:text-slate-300">{paged ? "本页" : "当前筛选条件下"}没有待选课程，可展开下方分组查看。</p>
      )}
      {(["pending", "selected", "passed"] as const).map((kind) => {
        const rows = groups[kind];
        if (!rows.length) return null;
        const open = expanded[kind];
        return (
          <section key={kind} className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#131924]">
            <h2>
              <button type="button" aria-expanded={open}
                onClick={() => {
                  setExpanded({ ...expanded, [kind]: !open });
                  if (kind === "passed" && !open && rows.some((c) => c.courseCode)) history.load();
                }}
                className="flex min-h-12 w-full items-center gap-2 rounded-2xl px-4 py-3 text-left text-sm font-semibold hover:bg-slate-50 dark:hover:bg-slate-800/50">
                {labels[kind]}
                <Badge tone={kind === "pending" ? "indigo" : "neutral"}>{rows.length} 门</Badge>
                <span className="ml-auto"><Chevron open={open} /></span>
              </button>
            </h2>
            {open && (
              <ul className="divide-y divide-slate-100 border-t border-slate-100 px-4 dark:divide-slate-800 dark:border-slate-800">
                {rows.map((c, index) => (
                  <CourseRow key={`${c.actionId}:${c.courseCode}:${index}`} course={c} completed={kind === "passed"}
                    history={history} actions={actions} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </>
  );
}

function CourseRow({ course: c, completed, history, actions }: {
  course: Course;
  completed: boolean;
  history: History;
  actions: Actions;
}) {
  const [open, setOpen] = useState(false);
  const toggle = () => {
    if (!open && c.courseCode) history.load();
    setOpen(!open);
  };
  const attempts = history.data?.get(c.courseCode);
  const schedule = [c.teacher, c.scheduleTime, c.scheduleLocation, c.campus].filter(Boolean).join(" · ");
  const title = (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="text-sm font-semibold">{c.courseName}</span>
      <Badge tone={completed ? "neutral" : "indigo"}>{c.credits.toFixed(1)} 学分</Badge>
      {c.courseCategory && <Badge>{c.courseCategory}</Badge>}
      {c.isSelected && <Badge tone="emerald">已选</Badge>}
      {c.isSelected && c.previousScore && <Badge>曾修读</Badge>}
      {!completed && c.previousScore && c.previousPassed === false && <Badge tone="amber">未通过</Badge>}
      {!completed && !c.isSelected && c.previousScore && c.previousPassed == null && <Badge>已有成绩</Badge>}
    </span>
  );
  const summary = attempts?.length === 1 ? attempts[0].term : attempts?.length ? `${attempts.length} 次修读记录` : "";

  return (
    <li className="py-3 text-xs wrap-anywhere">
      {completed && (
        <button type="button" aria-expanded={open} onClick={toggle}
          className="flex min-h-11 w-full items-center gap-2 rounded-lg text-left text-slate-700 hover:text-indigo-700 dark:text-slate-200 dark:hover:text-indigo-300">
          <span className="min-w-0 flex-1">
            {title}
            {!open && (summary || c.courseCode) && <span className="mt-1 block text-slate-600 dark:text-slate-300">{summary || c.courseCode}</span>}
          </span>
          <span className="flex shrink-0 items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
            <svg aria-hidden="true" className="size-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m4 10 4 4 8-9" /></svg>
            已修通过
          </span>
          <Chevron open={open} />
        </button>
      )}
      {(!completed || (open && (schedule || c.capacity != null))) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1.5">
            {!completed && title}
            {schedule && <div className="leading-5 text-slate-600 dark:text-slate-300">{completed && "本次开课 · "}{schedule}</div>}
            {c.capacity != null && <div className="text-slate-500 tabular-nums dark:text-slate-400">人数 {c.selectedCount ?? 0} / {c.capacity}</div>}
            {!completed && c.previousScore && (
              <button type="button" aria-expanded={open} onClick={toggle}
                className="inline-flex min-h-8 items-center gap-1 rounded text-indigo-700 dark:text-indigo-300 max-sm:min-h-11">
                修读记录<Chevron open={open} />
              </button>
            )}
          </div>
          {!completed && <CourseActions course={c} actions={actions} />}
        </div>
      )}
      {open && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <div className="space-y-1.5 leading-5 text-slate-700 dark:text-slate-200">
            {c.courseCode && <p>课程代码 {c.courseCode}</p>}
            {attempts?.length ? attempts.map((item, index) => (
              <p key={index}>{[item.term, item.examAttempt, `成绩 ${item.score}`].filter(Boolean).join(" · ")}</p>
            )) : <p>历史成绩 {c.previousScore}</p>}
            {c.courseCode && history.request === "loading" && <p role="status">正在查询修读学期…</p>}
            {c.courseCode && history.request === "error" && (
              <p role="status">暂时无法查询修读学期<button type="button" onClick={history.retry} className="ml-2 min-h-9 px-2 font-medium text-indigo-700 dark:text-indigo-300">重试</button></p>
            )}
            {(!c.courseCode || (history.data && !attempts)) && <p>未查到对应的修读学期</p>}
          </div>
          {completed && <CourseActions course={c} actions={actions} repeat />}
        </div>
      )}
    </li>
  );
}

function CourseActions({ course: c, actions, repeat = false }: { course: Course; actions: Actions; repeat?: boolean }) {
  const [showActions, setShowActions] = useState(false);
  const [preflight, setPreflight] = useState<PreflightResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (mode: "preflight" | "select" | "cart") => {
    setBusy(true);
    setError("");
    try {
      const result = mode === "preflight"
        ? await actions.onPreflight(c.actionId)
        : await actions.onSelect(c, mode);
      if (result) setPreflight(result);
    } catch (err) {
      setPreflight(undefined);
      if ((err as { isSessionExpired?: boolean })?.isSessionExpired) return actions.onSessionExpired();
      setError(err instanceof Error ? err.message : "暂时无法完成操作");
    } finally {
      setBusy(false);
    }
  };
  if (c.isSelected) return (
    <button type="button" onClick={actions.onManage}
      className={`${button} border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300`}>已选 · 去管理</button>
  );
  if (repeat && !showActions) return (
    <button type="button" onClick={() => setShowActions(true)}
      className={`${button} border-slate-300 hover:bg-white dark:border-slate-600 dark:hover:bg-slate-700`}>展开选课操作</button>
  );
  return (
    <div className="min-w-0 max-sm:w-full">
      <fieldset disabled={busy} aria-busy={busy} className="flex items-center gap-2 disabled:opacity-60 max-sm:[&>button]:flex-1">
        <legend className="sr-only">{c.courseName}选课操作</legend>
        <button type="button" autoFocus={repeat} onClick={() => run("preflight")}
          className={`${button} border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-700`}>冲突预检</button>
        <button type="button" onClick={() => run("cart")}
          className={`${button} border-indigo-200 text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-950`}>加购物车</button>
        <button type="button" onClick={() => run("select")}
          className={`${button} ${repeat || preflight?.allowed === false
            ? "border-slate-300 text-slate-700 hover:bg-white dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-700"
            : "border-transparent bg-indigo-600 text-white hover:bg-indigo-500"}`}>
          {repeat ? "再次选课" : "选课"}
        </button>
      </fieldset>
      {error && <p role="alert" className="mt-2 leading-5 text-rose-700 sm:max-w-64 dark:text-rose-300">{error}</p>}
      {preflight && !busy && (
        <div role="status" className="mt-2 leading-5 sm:max-w-64">
          <Badge tone={preflight.status === "clear" ? "emerald" : preflight.status === "conflict" ? "amber" : "rose"}>
            预检结果（{preflight.code || "未知"}）{preflight.message}
          </Badge>
        </div>
      )}
    </div>
  );
}
