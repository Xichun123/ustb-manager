import { useEffect, useState } from "react";
import {
  ApiError,
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type GradeComponent,
  type GradeItem,
} from "../../lib/transport";
import { formatCourseRankDetail, scoreToneClass } from "../../lib/grades";
import { termLabel } from "../../lib/schedule";
import {
  DetailPanel,
  EmptyState,
  ErrorBanner,
  ModalCloseButton,
  ProgressBar,
  SkeletonList,
} from "../../components/UI";

export function GradeDetails({
  course,
  onClose,
  onSessionExpired,
}: {
  course: GradeItem;
  onClose: () => void;
  onSessionExpired: () => void;
}) {
  const [components, setComponents] = useState<GradeComponent[]>();
  const [unavailableMsg, setUnavailableMsg] = useState<string>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(undefined);
    setUnavailableMsg(undefined);
    void api
      .getGradeComponents(course.taskId, course.id, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setComponents(result);
      })
      .catch((cause) => {
        if (controller.signal.aborted || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) {
          onSessionExpired();
          return;
        }
        const msg = getErrorMessage(cause, "暂时无法查询评分明细");
        if ((cause instanceof ApiError && cause.status === 403) || msg.includes("暂未开放")) {
          setUnavailableMsg(msg);
          return;
        }
        setError(msg);
      });
    return () => {
      controller.abort();
    };
  }, [course.id, course.taskId, attempt, onSessionExpired]);

  const rankDetail = formatCourseRankDetail(course.rank, course.rankTotal);

  return (
    <DetailPanel modal size={440} label={course.courseName} onClose={onClose}>
      <div className="shrink-0 border-b border-[var(--border-subtle)] px-4 py-4 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold leading-snug tracking-tight text-[var(--text-primary)] wrap-anywhere">
              {course.courseName}
            </h2>
            <p className="mt-1.5 flex flex-wrap gap-x-2 text-xs text-[var(--text-muted)]">
              <span>{termLabel(course.term)}</span>
              <span aria-hidden="true">·</span>
              <span>{course.credit.toFixed(1)} 学分</span>
            </p>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>

        <dl className="mt-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <dt className="text-xs font-medium text-[var(--text-muted)]">教务总评成绩</dt>
            <dd
              className={`mt-1 text-[34px] font-bold leading-none tracking-tight tabular-nums ${scoreToneClass(
                course.score,
                course.passed
              )}`}
            >
              {course.score || "—"}
            </dd>
          </div>
          {rankDetail && (
            <div className="text-right">
              <dt className="text-xs font-medium text-[var(--text-muted)]">单科排名</dt>
              <dd className="mt-1 text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                {rankDetail}
              </dd>
            </div>
          )}
        </dl>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:p-6">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">评分组成明细</h3>
        {error ? (
          <ErrorBanner message={error} onRetry={() => setAttempt((number) => number + 1)} />
        ) : unavailableMsg ? (
          <EmptyState compact title={unavailableMsg} />
        ) : !components ? (
          <SkeletonList rows={3} label="正在查询评分明细…" className="px-0 py-1" />
        ) : !components.length ? (
          <EmptyState compact title="暂无评分组成明细" />
        ) : (
          <ul className="space-y-4">
            {components.map((part, index) => (
              <li key={index} className="space-y-2 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span className="text-[var(--text-primary)]">
                    <span className="font-medium">{part.name || "分项"}</span>
                    {part.weight != null && (
                      <span className="text-xs text-[var(--text-muted)]">（{part.weight}%）</span>
                    )}
                  </span>
                  <strong className="shrink-0 font-semibold tabular-nums">
                    {part.score ?? "—"}
                    {part.maxScore != null && (
                      <span className="text-xs font-normal text-[var(--text-muted)]">
                        {" "}
                        / {part.maxScore}
                      </span>
                    )}
                  </strong>
                </div>
                {part.maxScore != null && part.maxScore > 0 && part.score != null && (
                  <ProgressBar
                    label={part.name || "分项"}
                    value={part.score}
                    max={part.maxScore}
                    size="sm"
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </DetailPanel>
  );
}
