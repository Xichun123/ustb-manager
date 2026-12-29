import { useEffect, useRef, useState } from "react";
import { NativeSelect } from "@mantine/core";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type AcademicWarning,
  type TermOption,
  type WarningCourse,
} from "../lib/transport";
import { SHARED_CACHE_KEYS, sessionCache } from "../lib/cache";
import { termLabel } from "../lib/schedule";
import {
  Badge,
  EmptyState,
  ErrorBanner,
  Modal,
  ModalCloseButton,
  ModalTitle,
  SkeletonList,
} from "../components/UI";

export function getWarningStatusMeta(warning: AcademicWarning) {
  const published =
    warning.isPublished && (warning.status === "normal" || warning.status === "warning");
  const label = published
    ? warning.hasWarning
      ? "存在警示"
      : "学业正常"
    : warning.status === "unpublished"
      ? "教务暂未公布"
      : "暂无警示数据";
  const tone: "rose" | "emerald" | "neutral" = published
    ? warning.hasWarning
      ? "rose"
      : "emerald"
    : "neutral";
  return { published, label, tone };
}

function WarningCourseSection({
  title,
  dotClass,
  courses,
  tone,
}: {
  title: string;
  dotClass: string;
  courses: WarningCourse[];
  tone: "earned" | "unearned";
}) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--bg-subtle)]/80 px-3.5 py-2 text-xs font-medium">
        <span className="flex items-center gap-2 text-[var(--text-secondary)]">
          <span className={`size-2 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
          <span>{title}</span>
        </span>
        <span className="shrink-0 text-[var(--text-muted)] tabular-nums">{courses.length} 门</span>
      </div>
      <ul className="divide-y divide-[var(--border-subtle)]">
        {courses.map((course, idx) => (
          <li key={`${course.courseCode}-${course.courseName}-${idx}`} className="py-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 break-words font-semibold text-[var(--text-primary)]">
                {course.courseName}
              </span>
              <div className="flex shrink-0 items-center gap-2 text-xs font-semibold tabular-nums">
                {course.score && (
                  <span
                    className={
                      tone === "unearned" ? "text-[var(--danger-text)]" : "text-[var(--ok-text)]"
                    }
                  >
                    {course.score}
                  </span>
                )}
                {course.credits != null && (
                  <span className="text-[var(--text-muted)]">{course.credits} 学分</span>
                )}
              </div>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] tabular-nums">
              {[
                course.courseCode,
                course.courseNature,
                course.courseCategory,
                course.examAttempt,
                course.term,
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function WarningModal({
  initialWarning,
  onClose,
  onSessionExpired,
}: {
  initialWarning: AcademicWarning | null;
  onClose: () => void;
  onSessionExpired: () => void;
}) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [selectedTerm, setSelectedTerm] = useState("");
  const [warning, setWarning] = useState<AcademicWarning | null>(initialWarning);
  const [loading, setLoading] = useState(initialWarning === null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestSeq = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    void sessionCache
      .getOrLoad(SHARED_CACHE_KEYS.terms, 5 * 60_000, () => api.getTerms(), {
        signal: controller.signal,
      })
      .then((list) => {
        if (!controller.signal.aborted) setTerms(list);
      })
      .catch((cause) => {
        if (controller.signal.aborted || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) onSessionExpired();
      });
    return () => controller.abort();
  }, [onSessionExpired]);

  useEffect(() => {
    if (selectedTerm === "" && attempt === 0 && initialWarning !== null) {
      setWarning(initialWarning);
      setLoading(false);
      setError(null);
      return;
    }

    const seq = ++requestSeq.current;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    void api
      .getWarnings(selectedTerm, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted && seq === requestSeq.current) {
          setWarning(res);
        }
      })
      .catch((cause) => {
        if (controller.signal.aborted || seq !== requestSeq.current || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) {
          onSessionExpired();
          return;
        }
        setWarning(null);
        setError(getErrorMessage(cause, "学业警示暂时无法加载"));
      })
      .finally(() => {
        if (!controller.signal.aborted && seq === requestSeq.current) {
          setLoading(false);
        }
      });

    return () => controller.abort();
  }, [selectedTerm, attempt, initialWarning, onSessionExpired]);

  const meta = warning ? getWarningStatusMeta(warning) : null;
  const hasCourses = Boolean(
    warning && (warning.unearnedCourses.length > 0 || warning.earnedCourses.length > 0)
  );

  return (
    <Modal
      onClose={onClose}
      size={540}
      scrollable={false}
      className="max-h-[min(82dvh,42rem)]"
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6 sm:py-5">
        <div className="min-w-0">
          <ModalTitle>学业警示</ModalTitle>
          {warning?.term && (
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              统计学期：{termLabel(warning.term)}
            </p>
          )}
        </div>
        <ModalCloseButton onClick={onClose} />
      </div>

      {terms.length > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/35 px-4 py-3 sm:px-6">
          <span className="text-xs font-medium text-[var(--text-secondary)]">查询学期</span>
          <NativeSelect
            aria-label="选择学业警示学期"
            size="xs"
            radius="lg"
            value={selectedTerm}
            onChange={(e) => {
              setSelectedTerm(e.currentTarget.value);
              setAttempt((n) => n + 1);
            }}
            data={[
              { value: "", label: "当前警示学期" },
              ...terms.map((t) => ({ value: t.code, label: t.name })),
            ]}
            className="min-w-[11rem]"
          />
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
        {loading ? (
          <SkeletonList rows={3} label="正在查询学业警示…" className="px-0 py-1" />
        ) : error ? (
          <ErrorBanner message={error} onRetry={() => setAttempt((n) => n + 1)} />
        ) : !warning || !meta ? (
          <EmptyState compact title="暂无学业警示记录" />
        ) : (
          <>
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {warning.term ? termLabel(warning.term) : "当前学期"}
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  {meta.published && warning.isAcknowledged && <Badge tone="neutral">已核对</Badge>}
                </div>
              </div>

              {meta.published ? (
                <dl className="mt-3.5 grid grid-cols-3 gap-3 border-t border-[var(--border-subtle)] pt-3.5 text-left tabular-nums">
                  <div>
                    <dt className="text-xs text-[var(--text-muted)]">计入学分</dt>
                    <dd className="mt-0.5 text-base font-bold text-[var(--text-primary)]">
                      {warning.countedCredits ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--text-muted)]">通过课程</dt>
                    <dd className="mt-0.5 text-base font-bold text-[var(--ok-text)]">
                      {warning.earnedCourses.length} 门
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[var(--text-muted)]">未通过课程</dt>
                    <dd
                      className={`mt-0.5 text-base font-bold ${
                        warning.unearnedCourses.length > 0
                          ? "text-[var(--danger-text)]"
                          : "text-[var(--text-primary)]"
                      }`}
                    >
                      {warning.unearnedCourses.length} 门
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-muted)]">
                  {warning.status === "unpublished"
                    ? "学校教务系统尚未公布该学期的学业警示结果，可切换上方学期查看往期记录。"
                    : "教务系统未返回该学期的学业警示数据，可切换上方学期查询其他学期。"}
                </p>
              )}

              {meta.published && warning.isAcknowledged && warning.acknowledgedAt && (
                <p className="mt-2.5 text-xs text-[var(--text-muted)] tabular-nums">
                  核对时间：{warning.acknowledgedAt}
                </p>
              )}
            </div>

            {hasCourses && (
              <div className="space-y-4">
                {warning.unearnedCourses.length > 0 && (
                  <WarningCourseSection
                    title="未获得学分课程"
                    dotClass="bg-[var(--danger-text)]"
                    courses={warning.unearnedCourses}
                    tone="unearned"
                  />
                )}
                {warning.earnedCourses.length > 0 && (
                  <WarningCourseSection
                    title="已获得学分课程"
                    dotClass="bg-[var(--ok-text)]"
                    courses={warning.earnedCourses}
                    tone="earned"
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
