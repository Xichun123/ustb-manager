import { useEffect, useState } from "react";
import {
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
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError(undefined);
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
        setError(getErrorMessage(cause, "暂时无法查询评分明细"));
      });
    return () => {
      controller.abort();
    };
  }, [course.id, course.taskId, attempt, onSessionExpired]);

  const rankDetail = formatCourseRankDetail(course.rank, course.rankTotal);

  return (
    <DetailPanel label={course.courseName} onClose={onClose}>
      <div className="border-b p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold leading-snug">{course.courseName}</h2>
            <p className="mt-1.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
              <span>{termLabel(course.term)}</span>
              <span>{course.credit.toFixed(1)} 学分</span>
            </p>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>
        <dl className="mt-5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <dt className="text-xs text-muted-foreground">教务总评成绩</dt>
            <dd className={`mt-1 text-3xl font-bold ${scoreToneClass(course.score, course.passed)}`}>
              {course.score || "—"}
            </dd>
          </div>
          {rankDetail && (
            <div className="text-right">
              <dt className="text-xs text-muted-foreground">单科排名</dt>
              <dd className="mt-1 text-base font-semibold tabular-nums">{rankDetail}</dd>
            </div>
          )}
        </dl>
      </div>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-5">
        <h3 className="text-sm font-semibold">评分组成明细</h3>
        {error ? (
          <ErrorBanner message={error} onRetry={() => setAttempt((number) => number + 1)} />
        ) : !components ? (
          <SkeletonList rows={3} label="正在查询评分明细…" className="px-0 py-1" />
        ) : !components.length ? (
          <EmptyState compact title="暂无评分组成明细" />
        ) : (
          <ul className="space-y-5">
            {components.map((part, index) => (
              <li key={index} className="space-y-2 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span>
                    <span>{part.name || "分项"}</span>
                    {part.weight != null && `（${part.weight}%）`}
                  </span>
                  <strong className="shrink-0 font-semibold tabular-nums">
                    {part.score ?? "—"}
                    {part.maxScore != null && (
                      <span className="text-xs font-normal text-muted-foreground">
                        {" "}
                        / {part.maxScore}
                      </span>
                    )}
                  </strong>
                </div>
                {part.maxScore != null && part.maxScore > 0 && part.score != null && (
                  <ProgressBar label={part.name || "分项"} value={part.score} max={part.maxScore} />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </DetailPanel>
  );
}
