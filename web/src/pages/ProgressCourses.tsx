import { useEffect, useRef, useState } from "react";
import { api, type ProgressCoursePage } from "../lib/transport";
import { Badge, EmptyState, ErrorBanner, Modal } from "../components/UI";

export type CourseGroup = { kind: "category" | "module"; id: string; name: string };

export function ProgressCourses({ group, onClose, onSessionExpired }: {
  group: CourseGroup;
  onClose: () => void;
  onSessionExpired: () => void;
}) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<ProgressCoursePage | null>(null);
  const [error, setError] = useState("");
  const close = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trigger = document.activeElement;
    close.current?.focus({ preventScroll: true });
    return () => {
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    if (list.current) list.current.scrollTop = 0;
    api.getProgressCourses({ kind: group.kind, id: group.id, page })
      .then((rows) => { if (active) setData(rows); })
      .catch((err) => {
        if (!active) return;
        if (err?.isSessionExpired) return onSessionExpired();
        setError(err?.message || "课程明细暂时无法加载");
      });
    return () => { active = false; };
  }, [group, page, retry, onSessionExpired]);

  return (
    <Modal label={`${group.name}课程明细`} onClose={onClose} className="flex max-h-[85dvh] w-full max-w-lg flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
        <div className="min-w-0">
          <h2 className="break-words text-base font-semibold">{group.name}</h2>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
            {group.kind === "category" ? "学分归属" : "模块课程"}{data && ` · 共 ${data.total} 门`}
          </div>
        </div>
        <button ref={close} type="button" onClick={onClose} className="min-h-11 shrink-0 rounded-lg px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">关闭</button>
      </div>
      <div ref={list} className="min-h-0 overflow-y-auto overscroll-contain py-2" tabIndex={0} role="region" aria-label="课程列表">
        {error ? <ErrorBanner message={error} onRetry={() => setRetry((n) => n + 1)} /> : !data ? (
          <p role="status" className="py-10 text-center text-sm">正在加载课程明细…</p>
        ) : !data.items.length ? <EmptyState title="暂无课程明细" /> : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.items.map((course, i) => (
              <li key={`${course.code}-${i}`} className="py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-words font-medium">{course.name}</span>
                  {course.credits != null && <span className="shrink-0 tabular-nums">{course.credits} 学分</span>}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  {course.inPlan != null && <Badge tone={course.inPlan ? "indigo" : "neutral"}>{course.inPlan ? "计划内" : "计划外"}</Badge>}
                  {course.inPlan == null && group.kind === "category" && <span>归属未注明</span>}
                  <span className="break-words">{[course.code, course.term].filter(Boolean).join(" · ")}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {group.kind === "module" && (page > 1 || (data && data.total > data.pageSize)) && (
        <nav aria-label="模块课程翻页" className="flex items-center justify-between border-t border-slate-200 pt-2 text-sm dark:border-slate-800">
          <button type="button" className="p-2 disabled:opacity-40" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
          <span>第 {page} 页</span>
          <button type="button" className="p-2 disabled:opacity-40" disabled={!data || page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>下一页</button>
        </nav>
      )}
    </Modal>
  );
}
