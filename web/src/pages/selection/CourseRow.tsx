import { memo, useEffect, useRef, useState } from "react";
import { IconAlert, IconCheck, IconChevronDown } from "../../components/Icons";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/UI";
import type { Course } from "../../lib/selection";
import {
  getErrorMessage,
  isSessionExpiredError,
  type PreflightResult,
} from "../../lib/transport";
import { cn } from "../../lib/utils";
import type { CourseHistoryState } from "./useSelectionHistory";

export interface SelectionRowActions {
  onManage: () => void;
  onSessionExpired: () => void;
  onPreflight: (id: string) => Promise<PreflightResult | undefined>;
  onSelect: (course: Course, mode: "select" | "cart") => Promise<PreflightResult | undefined>;
}

export function SelectionChevron({ open }: { open: boolean }) {
  return (
    <IconChevronDown
      aria-hidden="true"
      size={15}
      className={cn(
        "shrink-0 text-[var(--text-muted)] transition-transform duration-150 ease-out",
        open && "rotate-180"
      )}
    />
  );
}

function CapacityText({ selected, capacity }: { selected: number; capacity: number }) {
  const ratio = capacity > 0 ? selected / capacity : 0;
  const full = capacity > 0 && selected >= capacity;
  const tight = !full && ratio >= 0.85;
  const remaining = Math.max(0, capacity - selected);

  return (
    <span
      className={cn(
        "shrink-0 text-xs whitespace-nowrap tabular-nums",
        full
          ? "font-semibold text-[var(--danger-text)]"
          : tight
            ? "font-semibold text-[var(--warn-text)]"
            : "font-medium text-[var(--text-muted)]"
      )}
    >
      {full ? `已满 ${selected} / ${capacity}` : `余 ${remaining} / ${capacity}`}
    </span>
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
      <Button size="sm" variant="secondary" onClick={onManage} className="shrink-0">
        已选 · 去管理
      </Button>
    );
  }
  if (repeat && !showActions) {
    return (
      <Button size="sm" variant="outline" onClick={() => setShowActions(true)} className="shrink-0">
        展开选课操作
      </Button>
    );
  }

  const blocked =
    preflight?.code === "-1" ||
    preflight?.status === "forbidden" ||
    preflight?.allowed === false ||
    preflight?.status === "conflict";

  return (
    <fieldset
      disabled={busy}
      aria-busy={busy}
      className="relative flex min-w-0 flex-col gap-2 disabled:opacity-55 lg:shrink-0 lg:flex-row lg:items-center lg:gap-2"
    >
      <legend className="sr-only">{c.courseName}选课操作</legend>
      <div className="grid grid-cols-2 gap-2.5 lg:flex lg:items-center lg:gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={blocked}
          onClick={() => onRun("cart")}
          className="min-h-11 lg:min-h-8.5"
        >
          加购物车
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={blocked}
          onClick={() => onRun("select")}
          className="min-h-11 lg:min-h-8.5"
        >
          {repeat ? "再次选课" : "选课"}
        </Button>
      </div>
      <Button
        size="sm"
        variant="ghost"
        autoFocus={repeat}
        onClick={() => onRun("preflight")}
        className="min-h-11 w-full justify-center text-[var(--text-secondary)] hover:text-[var(--brand-ink)] lg:order-first lg:min-h-8.5 lg:w-auto"
      >
        冲突预检
      </Button>
    </fieldset>
  );
}

export const CourseRow = memo(function CourseRow({
  course: c,
  completed,
  deferred,
  history,
  onManage,
  onSessionExpired,
  onPreflight,
  onSelect,
}: {
  course: Course;
  completed: boolean;
  deferred: boolean;
  history: CourseHistoryState;
  onManage: SelectionRowActions["onManage"];
  onSessionExpired: SelectionRowActions["onSessionExpired"];
  onPreflight: SelectionRowActions["onPreflight"];
  onSelect: SelectionRowActions["onSelect"];
}) {
  const [open, setOpen] = useState(false);
  const [preflight, setPreflight] = useState<PreflightResult>();
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const preflightRef = useRef<HTMLDivElement>(null);

  const toggle = () => {
    if (!open && c.courseCode) history.load();
    setOpen((prev) => !prev);
  };

  useEffect(() => {
    if (preflight && !busy && preflight.status !== "clear" && preflight.code !== "1") {
      preflightRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    }
  }, [preflight, busy]);

  const attempts = history.data?.get(c.courseCode);
  const scheduleParts = [c.scheduleTime, c.scheduleLocation].filter(Boolean);
  const auxParts = [
    `${c.credits.toFixed(1)} 学分`,
    c.teacher,
    c.courseCategory,
    c.campus,
  ].filter(Boolean);

  const titleBadges = (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="text-[15px] font-semibold leading-snug text-[var(--text-primary)] wrap-anywhere">
        {c.courseName}
      </span>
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
        mode === "preflight" ? await onPreflight(c.actionId) : await onSelect(c, mode);
      if (result) setPreflight(result);
    } catch (err) {
      setPreflight(undefined);
      if (isSessionExpiredError(err)) {
        onSessionExpired();
        return;
      }
      setActionError(getErrorMessage(err, "暂时无法完成操作"));
    } finally {
      setBusy(false);
    }
  };

  const preflightIsClear =
    preflight != null && (preflight.status === "clear" || preflight.code === "1");
  const preflightIsConflict =
    preflight != null &&
    !preflightIsClear &&
    (preflight.code === "-9" || preflight.status === "conflict");

  return (
    <li className={`py-4 text-xs wrap-anywhere ${deferred ? "list-row-deferred" : ""}`}>
      {completed && (
        <button
          type="button"
          aria-expanded={open}
          onClick={toggle}
          className="group flex min-h-11 w-full items-center gap-2.5 rounded-xl py-1 text-left text-[var(--text-primary)]"
        >
          <span className="min-w-0 flex-1">
            {titleBadges}
            {!open && (
              <span className="mt-1 block text-xs text-[var(--text-muted)] tabular-nums">
                {[`${c.credits.toFixed(1)} 学分`, c.courseCategory, summary || c.courseCode]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-[var(--ok-text)]">
            <IconCheck size={14} />
            已修通过
          </span>
          <SelectionChevron open={open} />
        </button>
      )}

      {(!completed || (open && (scheduleParts.length > 0 || auxParts.length > 0 || c.capacity != null))) && (
        <div
          className={cn(
            "flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between",
            completed && "mt-2"
          )}
        >
          <div className="min-w-0 flex-1 space-y-1">
            {!completed ? (
              <div className="flex items-baseline justify-between gap-3">
                {titleBadges}
                {c.capacity != null && (
                  <CapacityText selected={c.selectedCount ?? 0} capacity={c.capacity} />
                )}
              </div>
            ) : (
              c.capacity != null && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-[var(--text-muted)]">本次开课</span>
                  <CapacityText selected={c.selectedCount ?? 0} capacity={c.capacity} />
                </div>
              )
            )}

            {scheduleParts.length > 0 && (
              <div className="text-[13px] leading-5 text-[var(--text-secondary)] tabular-nums">
                {completed && c.capacity == null && (
                  <span className="font-medium text-[var(--text-muted)]">本次开课 · </span>
                )}
                {scheduleParts.join(" · ")}
              </div>
            )}

            {(auxParts.length > 0 || (!completed && c.previousScore)) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs leading-5 text-[var(--text-muted)] tabular-nums">
                {auxParts.length > 0 && (
                  <span>
                    {completed && c.capacity == null && scheduleParts.length === 0 && (
                      <span className="font-medium">本次开课 · </span>
                    )}
                    {auxParts.join(" · ")}
                  </span>
                )}
                {!completed && c.previousScore && (
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={toggle}
                    className="-mx-2 inline-flex min-h-11 items-center gap-1 px-2 font-medium text-[var(--brand-ink)] hover:underline sm:mx-0 sm:min-h-7 sm:px-0"
                  >
                    <span>修读记录</span>
                    <SelectionChevron open={open} />
                  </button>
                )}
              </div>
            )}
          </div>

          {!completed && (
            <CourseActions
              course={c}
              busy={busy}
              preflight={preflight}
              onManage={onManage}
              onRun={runAction}
            />
          )}
        </div>
      )}

      {open && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[var(--bg-subtle)]/75 p-3.5">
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
              <p role="status" className="flex flex-wrap items-center gap-1">
                <span>暂时无法查询修读学期</span>
                <button
                  type="button"
                  onClick={history.retry}
                  className="inline-flex min-h-11 items-center px-2 font-medium text-[var(--brand-ink)] underline sm:min-h-7 sm:px-1"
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
              onManage={onManage}
              onRun={runAction}
              repeat
            />
          )}
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="mt-2.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs leading-5 text-[var(--danger-text)]"
        >
          {actionError}
        </div>
      )}

      <div aria-live="polite">
        {preflight && !busy && (
          <div
            ref={preflightRef}
            role="status"
            className={cn(
              "mt-2.5 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium leading-5",
              preflightIsClear
                ? "border-[var(--ok-border)] bg-[var(--ok-soft)] text-[var(--ok-text)]"
                : preflightIsConflict
                  ? "border-[var(--warn-border)] border-l-[3px] border-l-[var(--warn-text)] bg-[var(--warn-soft)] text-[var(--warn-text)]"
                  : "border-[var(--danger-border)] border-l-[3px] border-l-[var(--danger-text)] bg-[var(--danger-soft)] text-[var(--danger-text)]"
            )}
          >
            {preflightIsClear ? (
              <IconCheck size={14} className="mt-0.5 shrink-0" />
            ) : (
              <IconAlert size={14} className="mt-0.5 shrink-0" />
            )}
            <span className="min-w-0">
              {!preflightIsClear && (
                <span className="mr-1.5 font-semibold">
                  {preflightIsConflict ? "冲突警示 ·" : "禁止操作 ·"}
                </span>
              )}
              预检结果（{preflight.code || "未知"}）{preflight.message}
            </span>
          </div>
        )}
      </div>
    </li>
  );
});
