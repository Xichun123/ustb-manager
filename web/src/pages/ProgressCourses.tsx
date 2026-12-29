import { useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type ProgressCourse,
  type ProgressCoursePage,
} from "../lib/transport";
import {
  Badge,
  DetailPanel,
  EmptyState,
  ErrorBanner,
  ModalCloseButton,
  SkeletonList,
} from "../components/UI";
import { PaginationBar } from "../components/PaginationBar";

export type CourseGroup = { kind: "category" | "module"; id: string; name: string };
type EarnedFilter = "all" | "unearned" | "earned";

function sumCredits(courses: ProgressCourse[]): number {
  const total = courses.reduce((acc, c) => acc + (c.credits ?? 0), 0);
  return Number(total.toFixed(2));
}

function CourseItemRow({
  course,
  groupKind,
  grouped = false,
}: {
  course: ProgressCourse;
  groupKind: CourseGroup["kind"];
  grouped?: boolean;
}) {
  const isEarned = course.earned === true;
  const isFailed = course.status === "failed";
  const isUnearned = course.earned === false;
  const planLabel =
    course.inPlan === true
      ? "计划内"
      : course.inPlan === false
        ? "计划外"
        : groupKind === "category"
          ? "归属未注明"
          : null;
  const metaParts = [course.code, course.term].filter(Boolean);

  return (
    <li className="py-3.5 text-sm">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 font-semibold text-[var(--text-primary)] wrap-anywhere">
          {course.name}
        </span>
        {course.credits != null && (
          <span
            className={`shrink-0 text-xs font-semibold tabular-nums ${
              isEarned
                ? "text-[var(--ok-text)]"
                : isFailed
                  ? "text-[var(--danger-text)]"
                  : isUnearned
                    ? "text-[var(--text-muted)]"
                    : "text-[var(--brand-ink)]"
            }`}
          >
            {course.credits} 学分
          </span>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)] tabular-nums">
        {isFailed ? (
          <Badge tone="rose">未通过</Badge>
        ) : !grouped && isEarned ? (
          <Badge tone="emerald">已获得</Badge>
        ) : !grouped && isUnearned ? (
          <Badge tone="amber">未获得</Badge>
        ) : null}
        {planLabel && (
          <span
            className={
              course.inPlan === false
                ? "font-medium text-[var(--warn-text)]"
                : "text-[var(--text-secondary)]"
            }
          >
            {planLabel}
          </span>
        )}
        {planLabel && metaParts.length > 0 && <span aria-hidden="true">·</span>}
        {metaParts.length > 0 && (
          <span className="wrap-anywhere">{metaParts.join(" · ")}</span>
        )}
      </div>
    </li>
  );
}

function CourseSection({
  title,
  dotClass,
  courses,
  groupKind,
}: {
  title: string;
  dotClass: string;
  courses: ProgressCourse[];
  groupKind: CourseGroup["kind"];
}) {
  const credits = sumCredits(courses);
  return (
    <section className="py-2 first:pt-2">
      <div className="mb-1 flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-subtle)]/80 px-3.5 py-2 text-xs font-medium">
        <span className="flex items-center gap-2 text-[var(--text-secondary)]">
          <span className={`size-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
          <span>{title}</span>
        </span>
        <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
          {courses.length} 门 · {credits} 学分
        </span>
      </div>
      <ul className="divide-y divide-[var(--border-subtle)]">
        {courses.map((course, i) => (
          <CourseItemRow
            key={`${course.code}-${course.name}-${i}`}
            course={course}
            groupKind={groupKind}
            grouped
          />
        ))}
      </ul>
    </section>
  );
}

export function ProgressCourses({
  group,
  onClose,
  onSessionExpired,
}: {
  group: CourseGroup;
  onClose: () => void;
  onSessionExpired: () => void;
}) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [filter, setFilter] = useState<EarnedFilter>("all");
  const [data, setData] = useState<ProgressCoursePage | null>(null);
  const [error, setError] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPage(1);
    setFilter("all");
  }, [group]);

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    setError("");
    setFilter("all");
    if (listRef.current) listRef.current.scrollTop = 0;

    api
      .getProgressCourses({ kind: group.kind, id: group.id, page }, { signal: controller.signal })
      .then((rows) => {
        if (!controller.signal.aborted) setData(rows);
      })
      .catch((err) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        if (isSessionExpiredError(err)) {
          onSessionExpired();
          return;
        }
        setError(getErrorMessage(err, "课程明细暂时无法加载"));
      });

    return () => {
      controller.abort();
    };
  }, [group, page, retry, onSessionExpired]);

  const totalPages =
    data && data.pageSize > 0 ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const { unearnedItems, earnedItems, unknownItems, hasEarnedInfo } = useMemo(() => {
    const items = data?.items ?? [];
    const unearned: ProgressCourse[] = [];
    const earned: ProgressCourse[] = [];
    const unknown: ProgressCourse[] = [];
    for (const c of items) {
      if (c.earned === false) unearned.push(c);
      else if (c.earned === true) earned.push(c);
      else unknown.push(c);
    }
    return {
      unearnedItems: unearned,
      earnedItems: earned,
      unknownItems: unknown,
      hasEarnedInfo: unearned.length > 0 || earned.length > 0,
    };
  }, [data]);

  const handleFilterChange = (next: EarnedFilter) => {
    setFilter(next);
    if (listRef.current) listRef.current.scrollTop = 0;
  };

  const subtitle = (() => {
    const base = group.kind === "category" ? "学分归属" : "模块课程";
    if (!data) return base;
    if (!hasEarnedInfo) return `${base} · 共 ${data.total} 门`;
    if (group.kind === "module" && totalPages > 1) {
      return `${base} · 共 ${data.total} 门 · 本页已获 ${earnedItems.length} / 未获 ${unearnedItems.length}`;
    }
    return `${base} · 共 ${data.total} 门 · 已获得 ${earnedItems.length} 门 · 未获得 ${unearnedItems.length} 门`;
  })();

  return (
    <DetailPanel
      modal
      size={600}
      label={`${group.name}课程明细`}
      onClose={onClose}
      className="max-h-[min(82dvh,44rem)]"
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-snug text-[var(--text-primary)] wrap-anywhere">
            {group.name}
          </h2>
          <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums" aria-live="polite">
            {subtitle}
          </div>
        </div>
        <ModalCloseButton onClick={onClose} buttonRef={closeRef} />
      </div>

      {data && hasEarnedInfo && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-4 py-2.5 sm:px-6">
          <div
            role="group"
            aria-label="按学分获得状态筛选"
            className="apple-pills text-xs tabular-nums"
          >
            {(
              [
                { id: "all", label: `全部 (${data.items.length})` },
                { id: "unearned", label: `未获得 (${unearnedItems.length})` },
                { id: "earned", label: `已获得 (${earnedItems.length})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={filter === opt.id}
                onClick={() => handleFilterChange(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2 pb-4 sm:px-6"
        tabIndex={0}
        role="region"
        aria-label="课程列表"
      >
        {error ? (
          <div className="py-3">
            <ErrorBanner message={error} onRetry={() => setRetry((n) => n + 1)} />
          </div>
        ) : !data ? (
          <SkeletonList rows={5} label="正在加载课程明细…" className="px-0 py-3" />
        ) : !data.items.length ? (
          <div className="py-4">
            <EmptyState compact title="暂无课程明细" />
          </div>
        ) : !hasEarnedInfo ? (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {data.items.map((course, i) => (
              <CourseItemRow
                key={`${course.code}-${course.name}-${i}`}
                course={course}
                groupKind={group.kind}
              />
            ))}
          </ul>
        ) : filter === "unearned" ? (
          unearnedItems.length > 0 ? (
            <CourseSection
              title="未获得学分"
              dotClass="bg-[var(--warn-text)]"
              courses={unearnedItems}
              groupKind={group.kind}
            />
          ) : (
            <div className="py-4">
              <EmptyState
                compact
                title="暂无未获得学分的课程"
                detail="该列表中的课程均已获得学分"
              />
            </div>
          )
        ) : filter === "earned" ? (
          earnedItems.length > 0 ? (
            <CourseSection
              title="已获得学分"
              dotClass="bg-[var(--ok-text)]"
              courses={earnedItems}
              groupKind={group.kind}
            />
          ) : (
            <div className="py-4">
              <EmptyState compact title="暂无已获得学分的课程" />
            </div>
          )
        ) : (
          <div className="space-y-1">
            {unearnedItems.length > 0 && (
              <CourseSection
                title="未获得学分"
                dotClass="bg-[var(--warn-text)]"
                courses={unearnedItems}
                groupKind={group.kind}
              />
            )}
            {earnedItems.length > 0 && (
              <CourseSection
                title="已获得学分"
                dotClass="bg-[var(--ok-text)]"
                courses={earnedItems}
                groupKind={group.kind}
              />
            )}
            {unknownItems.length > 0 && (
              <CourseSection
                title="修读状态未注明"
                dotClass="bg-[var(--text-muted)]"
                courses={unknownItems}
                groupKind={group.kind}
              />
            )}
          </div>
        )}
      </div>

      {group.kind === "module" && (page > 1 || (data && data.total > data.pageSize)) && (
        <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-4 py-3 sm:px-6">
          <PaginationBar
            page={page}
            totalPages={totalPages}
            label="模块课程翻页"
            scrollToTop={false}
            formatStatus={(p, t) => `第 ${p} / ${t} 页`}
            onPageChange={(next) => setPage(next)}
            className="justify-between"
          />
        </div>
      )}
    </DetailPanel>
  );
}
