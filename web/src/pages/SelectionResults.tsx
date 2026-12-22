import { useEffect, useState } from "react";
import { IconAlert, IconBack, IconCheck } from "../components/Icons";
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
const actionBtn =
  "min-h-8.5 rounded-lg px-2.5 text-xs font-medium transition-[background-color,color,border-color] duration-150 max-sm:min-h-10 max-[355px]:px-1.5";

function Chevron({ open }: { open: boolean }) {
  return (
    <IconBack
      aria-hidden="true"
      size={15}
      className={`shrink-0 text-[var(--text-muted)] transition-transform duration-150 ${
        open ? "-rotate-90" : "rotate-180"
      }`}
    />
  );
}

function useHistory(onSessionExpired: () => void) {
  const [data, setData] = useState<CourseHistory>();
  const [request, setRequest] = useState<"idle" | "loading" | "ready" | "error">("idle");
  useEffect(() => {
    if (request !== "loading") return;
    let cancelled = false;
    loadCourseHistory(
      (page) => api.getGrades("", "", "", page, 100),
      () => cancelled
    )
      .then((records) => {
        if (cancelled) return;
        setData(records);
        setRequest("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        if (err?.isSessionExpired) return onSessionExpired();
        setRequest("error");
      });
    return () => {
      cancelled = true;
    };
  }, [request, onSessionExpired]);
  return {
    data,
    request,
    load: () => {
      if (request === "idle") setRequest("loading");
    },
    retry: () => setRequest("loading"),
  };
}

type History = ReturnType<typeof useHistory>;

function CapacityMeter({ selected, capacity }: { selected: number; capacity: number }) {
  const ratio = capacity > 0 ? selected / capacity : 0;
  const full = capacity > 0 && selected >= capacity;
  const tight = !full && ratio >= 0.85;
  const remaining = Math.max(0, capacity - selected);
  const barColor = full
    ? "bg-rose-600 dark:bg-rose-400"
    : tight
      ? "bg-amber-500 dark:bg-amber-400"
      : "bg-[var(--brand)]";
  const textColor = full
    ? "text-[var(--danger-text)] font-medium"
    : tight
      ? "text-[var(--warn-text)] font-medium"
      : "text-[var(--text-muted)]";

  return (
    <span className={`inline-flex items-center gap-2 text-xs tabular-nums ${textColor}`}>
      <span
        aria-hidden="true"
        className="inline-block h-1.5 w-12 overflow-hidden rounded-full bg-[var(--bg-track)]"
      >
        <span
          className={`block h-full rounded-full ${barColor}`}
          style={{ width: `${Math.min(100, Math.round(ratio * 100))}%` }}
        />
      </span>
      <span>
        {full ? `已满 ${selected} / ${capacity}` : `人数 ${selected} / ${capacity}（余 ${remaining}）`}
      </span>
    </span>
  );
}

export function SelectionResults({
  courses,
  searching,
  ...actions
}: Actions & {
  courses: SelectionCoursePage;
  searching: boolean;
}) {
  const groups = groupCourses(courses.items);
  const [expanded, setExpanded] = useState({
    pending: true,
    selected: searching,
    passed: searching,
  });
  const history = useHistory(actions.onSessionExpired);
  const paged = courses.total > courses.pageSize;

  return (
    <>
      {paged && (
        <p className="text-xs text-[var(--text-muted)] tabular-nums">
          共 {courses.total} 条，以下按本页课程分组
        </p>
      )}
      {!groups.pending.length && !searching && (
        <p className="text-sm text-[var(--text-secondary)]">
          {paged ? "本页" : "当前筛选条件下"}没有待选课程，可展开下方分组查看。
        </p>
      )}
      {(["pending", "selected", "passed"] as const).map((kind) => {
        const rows = groups[kind];
        if (!rows.length) return null;
        const open = expanded[kind];
        return (
          <section
            key={kind}
            className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          >
            <h2>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                  setExpanded({ ...expanded, [kind]: !open });
                  if (kind === "passed" && !open && rows.some((c) => c.courseCode)) history.load();
                }}
                className="flex min-h-12 w-full items-center gap-2.5 bg-[var(--bg-subtle)]/50 px-4 py-2.5 text-left text-sm font-semibold text-[var(--text-primary)] transition-[background-color] duration-150 hover:bg-[var(--bg-subtle)] sm:px-5"
              >
                <span>{labels[kind]}</span>
                <Badge tone={kind === "pending" ? "brand" : kind === "selected" ? "emerald" : "neutral"}>
                  {rows.length} 门
                </Badge>
                <span className="ml-auto">
                  <Chevron open={open} />
                </span>
              </button>
            </h2>
            {open && (
              <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] px-4 sm:px-5">
                {rows.map((c, index) => (
                  <CourseRow
                    key={`${c.actionId}:${c.courseCode}:${index}`}
                    course={c}
                    completed={kind === "passed"}
                    history={history}
                    actions={actions}
                  />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </>
  );
}

function CourseRow({
  course: c,
  completed,
  history,
  actions,
}: {
  course: Course;
  completed: boolean;
  history: History;
  actions: Actions;
}) {
  const [open, setOpen] = useState(false);
  const [preflight, setPreflight] = useState<PreflightResult>();
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);

  const toggle = () => {
    if (!open && c.courseCode) history.load();
    setOpen(!open);
  };

  const attempts = history.data?.get(c.courseCode);
  const metaParts = [
    `${c.credits.toFixed(1)} 学分`,
    c.courseCategory,
    c.teacher,
    c.scheduleTime,
    c.scheduleLocation,
    c.campus,
  ].filter(Boolean);

  // Strict de-badged title: only high-signal status pills (<= 2)
  const titleBlock = (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-semibold text-[var(--text-primary)]">{c.courseName}</span>
      {c.isSelected && <Badge tone="emerald">已选</Badge>}
      {c.isSelected && c.previousScore && <Badge tone="neutral">曾修读</Badge>}
      {!completed && c.previousScore && c.previousPassed === false && (
        <Badge tone="amber">未通过</Badge>
      )}
      {!completed && !c.isSelected && c.previousScore && c.previousPassed == null && (
        <Badge tone="neutral">已有成绩</Badge>
      )}
    </span>
  );

  const summary =
    attempts?.length === 1
      ? attempts[0].term
      : attempts?.length
        ? `${attempts.length} 次修读记录`
        : "";

  const runAction = async (mode: "preflight" | "select" | "cart") => {
    setBusy(true);
    setActionError("");
    try {
      const result =
        mode === "preflight"
          ? await actions.onPreflight(c.actionId)
          : await actions.onSelect(c, mode);
      if (result) setPreflight(result);
    } catch (err) {
      setPreflight(undefined);
      if ((err as { isSessionExpired?: boolean })?.isSessionExpired)
        return actions.onSessionExpired();
      setActionError(err instanceof Error ? err.message : "暂时无法完成操作");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="py-3.5 text-xs wrap-anywhere">
      {completed && (
        <button
          type="button"
          aria-expanded={open}
          onClick={toggle}
          className="group flex min-h-10 w-full items-center gap-2.5 rounded-lg text-left text-[var(--text-primary)]"
        >
          <span className="min-w-0 flex-1">
            {titleBlock}
            {!open && (
              <span className="mt-1 block text-xs text-[var(--text-muted)] tabular-nums">
                {[
                  `${c.credits.toFixed(1)} 学分`,
                  c.courseCategory,
                  summary || c.courseCode,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--ok-text)]">
            <IconCheck size={14} />
            已修通过
          </span>
          <Chevron open={open} />
        </button>
      )}

      {(!completed || (open && (metaParts.length > 0 || c.capacity != null))) && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-1">
            {!completed && titleBlock}
            {metaParts.length > 0 && (
              <div className="leading-5 text-[var(--text-secondary)] tabular-nums">
                {completed && <span className="font-medium text-[var(--text-muted)]">本次开课 · </span>}
                {metaParts.join(" · ")}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {c.capacity != null && (
                <CapacityMeter selected={c.selectedCount ?? 0} capacity={c.capacity} />
              )}
              {!completed && c.previousScore && (
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={toggle}
                  className="inline-flex min-h-7 items-center gap-1 font-medium text-[var(--brand-ink)] hover:underline max-sm:min-h-10"
                >
                  <span>修读记录</span>
                  <Chevron open={open} />
                </button>
              )}
            </div>
          </div>

          {!completed && (
            <CourseActions
              course={c}
              busy={busy}
              preflight={preflight}
              onManage={actions.onManage}
              onRun={runAction}
            />
          )}
        </div>
      )}

      {open && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 p-3">
          <div className="space-y-1 leading-5 text-[var(--text-secondary)] tabular-nums">
            {c.courseCode && (
              <p className="font-mono text-xs text-[var(--text-muted)]">课程代码 {c.courseCode}</p>
            )}
            {attempts?.length ? (
              attempts.map((item, index) => (
                <p key={index} className="font-medium text-[var(--text-primary)]">
                  {[item.term, item.examAttempt, `成绩 ${item.score}`].filter(Boolean).join(" · ")}
                </p>
              ))
            ) : (
              <p className="font-medium text-[var(--text-primary)]">历史成绩 {c.previousScore}</p>
            )}
            {c.courseCode && history.request === "loading" && (
              <p role="status" className="text-[var(--text-muted)]">
                正在查询修读学期…
              </p>
            )}
            {c.courseCode && history.request === "error" && (
              <p role="status">
                暂时无法查询修读学期
                <button
                  type="button"
                  onClick={history.retry}
                  className="ml-2 font-medium text-[var(--brand-ink)] underline"
                >
                  重试
                </button>
              </p>
            )}
            {(!c.courseCode || (history.data && !attempts)) && (
              <p className="text-[var(--text-muted)]">未查到对应的修读学期</p>
            )}
          </div>
          {completed && (
            <CourseActions
              course={c}
              busy={busy}
              preflight={preflight}
              onManage={actions.onManage}
              onRun={runAction}
              repeat
            />
          )}
        </div>
      )}

      {/* Full-width preflight & error feedback row (eliminates narrow-column orphan line wraps!) */}
      {actionError && (
        <div
          role="alert"
          className="mt-2.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-xs leading-5 text-[var(--danger-text)]"
        >
          {actionError}
        </div>
      )}
      {preflight && !busy && (
        <div
          role="status"
          className={`mt-2.5 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium leading-5 ${
            preflight.status === "clear"
              ? "border-[var(--ok-border)] bg-[var(--ok-soft)] text-[var(--ok-text)]"
              : preflight.status === "conflict"
                ? "border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn-text)]"
                : "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-text)]"
          }`}
        >
          {preflight.status === "clear" ? (
            <IconCheck size={14} className="shrink-0" />
          ) : (
            <IconAlert size={14} className="shrink-0" />
          )}
          <span>
            预检结果（{preflight.code || "未知"}）{preflight.message}
          </span>
        </div>
      )}
    </li>
  );
}

function CourseActions({
  course: c,
  busy,
  preflight,
  onManage,
  onRun,
  repeat = false,
}: {
  course: Course;
  busy: boolean;
  preflight?: PreflightResult;
  onManage: () => void;
  onRun: (mode: "preflight" | "select" | "cart") => void;
  repeat?: boolean;
}) {
  const [showActions, setShowActions] = useState(false);

  if (c.isSelected) {
    return (
      <button
        type="button"
        onClick={onManage}
        className={`${actionBtn} shrink-0 border border-[var(--ok-border)] bg-[var(--ok-soft)] text-[var(--ok-text)] hover:brightness-95`}
      >
        已选 · 去管理
      </button>
    );
  }

  if (repeat && !showActions) {
    return (
      <button
        type="button"
        onClick={() => setShowActions(true)}
        className={`${actionBtn} shrink-0 border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]`}
      >
        展开选课操作
      </button>
    );
  }

  const isBlocked = preflight?.code === "-1" || preflight?.status === "forbidden";
  const isConflict = preflight?.allowed === false || preflight?.status === "conflict";

  return (
    <fieldset
      disabled={busy}
      aria-busy={busy}
      className="course-actions flex shrink-0 items-center gap-1.5 disabled:opacity-55 max-lg:w-full max-lg:[&>button]:flex-1"
    >
      <legend className="sr-only">{c.courseName}选课操作</legend>
      <button
        type="button"
        autoFocus={repeat}
        onClick={() => onRun("preflight")}
        className={`${actionBtn} border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]`}
      >
        冲突预检
      </button>
      <button
        type="button"
        disabled={isBlocked || isConflict}
        onClick={() => onRun("cart")}
        className={`${actionBtn} border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]`}
      >
        加购物车
      </button>
      <button
        type="button"
        disabled={isBlocked || isConflict}
        onClick={() => onRun("select")}
        className={`${actionBtn} border ${
          isBlocked
            ? "cursor-not-allowed border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-muted)]"
            : repeat || isConflict
              ? "border-[var(--warn-border)] bg-[var(--warn-soft)] font-semibold text-[var(--warn-text)] hover:brightness-95"
              : "border-transparent bg-[var(--brand)] font-semibold text-white hover:bg-[var(--brand-hover)]"
        }`}
      >
        {repeat ? "再次选课" : "选课"}
      </button>
    </fieldset>
  );
}
