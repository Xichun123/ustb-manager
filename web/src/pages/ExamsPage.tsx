import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, NativeSelect, Tooltip } from "@mantine/core";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type ExamItem,
  type TermOption,
} from "../lib/transport";
import { SHARED_CACHE_KEYS, sessionCache } from "../lib/cache";
import { buildExamsICS, downloadICS } from "../lib/ics";
import {
  examCountdown,
  formatExamCopyText,
  formatExamPlace,
  sortExams,
  splitExamDate,
  summarizeExams,
} from "../lib/academic";
import { Badge, Card, CopyButton, EmptyState, ErrorBanner, SkeletonList } from "../components/UI";
import { SubHeader } from "../components/SubHeader";
import { Button } from "../components/ui/button";
import { IconClock, IconDownload, IconMapPin, IconRefresh } from "../components/Icons";

export function ExamsPage({
  onSessionExpired,
}: {
  onBack?: () => void;
  onSessionExpired: () => void;
}) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [year, setYear] = useState("");
  const [semester, setSemester] = useState("");
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const forceReloadRef = useRef(false);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const force = forceReloadRef.current;
    forceReloadRef.current = false;

    setLoading(true);
    setError(null);
    setExams([]);

    async function load() {
      if (!year || !semester) {
        const [list, context] = await Promise.all([
          sessionCache.getOrLoad(SHARED_CACHE_KEYS.terms, 5 * 60_000, () => api.getTerms(), {
            signal,
            force,
          }),
          sessionCache.getOrLoad(
            SHARED_CACHE_KEYS.todayContext,
            2 * 60_000,
            () => api.getAcademicContext(""),
            { signal, force }
          ),
        ]);
        if (signal.aborted) return;
        const term = context?.administrativeTerm?.year
          ? context.administrativeTerm
          : context?.teachingTerm;
        const y = term?.year || list[0]?.year;
        const s = term?.semester || list[0]?.semester;
        if (!y || !s) throw new Error("暂时无法获取学期，请稍后重试");
        setTerms(list);
        setYear(y);
        setSemester(s);
        return;
      }

      const items = await api.getExams(year, semester, { signal });
      if (!signal.aborted) {
        setExams(items);
        setLoading(false);
      }
    }

    void load().catch((err) => {
      if (signal.aborted || isAbortError(err)) return;
      if (isSessionExpiredError(err)) {
        onSessionExpired();
        return;
      }
      setError(getErrorMessage(err, "暂时无法获取考试安排"));
      setLoading(false);
    });

    return () => {
      controller.abort();
    };
  }, [year, semester, attempt, onSessionExpired]);

  const sortedExams = useMemo(() => sortExams(exams), [exams]);
  const subtitle = useMemo(() => summarizeExams(sortedExams), [sortedExams]);
  const currentTermName = useMemo(
    () => terms.find((t) => t.year === year && t.semester === semester)?.name,
    [terms, year, semester]
  );
  const examsICS = useMemo(
    () => buildExamsICS(sortedExams, { termName: currentTermName }),
    [sortedExams, currentTermName]
  );

  const handleRefresh = () => {
    forceReloadRef.current = true;
    setAttempt((n) => n + 1);
  };

  const handleExport = () => {
    if (!examsICS) return;
    const ok = downloadICS(`北科考试-${year}-${semester}.ics`, examsICS);
    if (!ok) return;
    setExportNotice("已导出考试日程 (.ics)，可直接导入系统日历");
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setExportNotice(null), 3_500);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <SubHeader
        title="考试安排"
        subtitle={subtitle || undefined}
        right={
          <>
            <NativeSelect
              name="examTerm"
              aria-label="选择考试学期"
              size="sm"
              radius="lg"
              value={year && semester ? `${year}-${semester}` : ""}
              disabled={terms.length === 0}
              onChange={(e) => {
                const found = terms.find((t) => `${t.year}-${t.semester}` === e.currentTarget.value);
                if (found) {
                  setYear(found.year);
                  setSemester(found.semester);
                }
              }}
              data={terms.map((t) => ({ value: `${t.year}-${t.semester}`, label: t.name }))}
              className="min-w-[10.5rem] flex-1 max-sm:basis-full sm:w-auto sm:flex-none"
            />
            {examsICS && (
              <Button variant="outline" size="sm" onClick={handleExport}>
                <IconDownload size={14} />
                导出日历
              </Button>
            )}
            <Tooltip label="刷新考试安排">
              <Button
                variant="outline"
                size="icon"
                aria-label="刷新考试安排"
                disabled={loading}
                onClick={handleRefresh}
              >
                <IconRefresh size={16} className={loading ? "motion-safe:animate-spin" : ""} />
              </Button>
            </Tooltip>
          </>
        }
      />

      {exportNotice && (
        <Alert
          role="status"
          variant="light"
          color="green"
          radius={16}
          className="border border-[var(--ok-border)] bg-[var(--ok-soft)] px-4 py-2.5 text-xs text-[var(--ok-text)]"
          styles={{ message: { color: "inherit", fontWeight: 500 } }}
        >
          {exportNotice}
        </Alert>
      )}

      {loading ? (
        <Card className="p-0!">
          <SkeletonList rows={4} label="正在加载考试安排…" />
        </Card>
      ) : error ? (
        <ErrorBanner message={error} onRetry={handleRefresh} />
      ) : sortedExams.length === 0 ? (
        <Card>
          <EmptyState
            title="当前学期暂无考试安排"
            detail="可切换学期查看其他考试安排"
            action={
              <Button variant="secondary" size="sm" onClick={handleRefresh}>
                刷新
              </Button>
            }
          />
        </Card>
      ) : (
        <Card className="overflow-hidden p-0!">
          <ul className="divide-y divide-[var(--border-subtle)]">
            {sortedExams.map((exam) => {
              const countdown = examCountdown(exam.date);
              const finished = countdown != null && countdown.diffDays < 0;
              const place = formatExamPlace(exam.building, exam.room);
              const examDate = splitExamDate(exam.date, exam.dateDisplay);
              const isNumericDay = /^\d{1,2}$/.test(examDate.day);
              const primaryTextClass = finished
                ? "text-[var(--text-secondary)]"
                : "text-[var(--text-primary)]";
              return (
                <li
                  key={exam.id || `${exam.courseCode}-${exam.date}-${exam.time}`}
                  className="flex items-start gap-3.5 px-4 py-4 sm:items-center sm:gap-5 sm:px-6 sm:py-5"
                >
                  <time
                    dateTime={exam.date}
                    className={`flex w-14 shrink-0 flex-col items-center justify-center rounded-2xl px-1 py-2.5 text-center sm:w-[4.5rem] ${
                      finished
                        ? "bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                        : "bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                    }`}
                  >
                    <span className="max-w-full truncate text-[11px] font-semibold">
                      {examDate.month}
                    </span>
                    <strong
                      className={`mt-0.5 max-w-full truncate font-bold leading-tight tabular-nums ${
                        isNumericDay ? "text-xl sm:text-2xl" : "text-sm sm:text-base"
                      }`}
                    >
                      {examDate.day}
                    </strong>
                  </time>

                  <div className="grid min-w-0 flex-1 items-center gap-3 md:grid-cols-[1.2fr_1fr_1fr] lg:grid-cols-[1.25fr_1fr_1fr_auto] lg:gap-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2
                          className={`text-[15px] font-semibold wrap-anywhere ${primaryTextClass}`}
                        >
                          {exam.courseName}
                        </h2>
                        <p className="mt-1 text-xs text-[var(--text-muted)] wrap-anywhere">
                          {[exam.courseCode, exam.examType].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      {countdown && (
                        <Badge className="lg:hidden!" tone={countdown.tone}>
                          {countdown.text}
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-start gap-2 text-sm">
                      <IconClock size={15} className="mt-0.5 shrink-0 text-[var(--text-muted)]" />
                      <div className="min-w-0">
                        <p className={`font-semibold tabular-nums ${primaryTextClass}`}>
                          {exam.time || "时间待定"}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          {[exam.weekdayName, exam.week != null && `第 ${exam.week} 周`]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 text-sm">
                      <IconMapPin size={15} className="mt-0.5 shrink-0 text-[var(--text-muted)]" />
                      <div className="min-w-0">
                        <p className={`font-semibold wrap-anywhere ${primaryTextClass}`}>{place}</p>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                          {exam.seatNumber ? `座位 ${exam.seatNumber}` : "座位待公布"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 lg:justify-end">
                      {countdown && (
                        <Badge className="hidden! lg:inline-flex!" tone={countdown.tone}>
                          {countdown.text}
                        </Badge>
                      )}
                      <CopyButton
                        text={formatExamCopyText(exam)}
                        label="复制"
                        copiedLabel="已复制"
                        ariaLabel={`复制 ${exam.courseName} 考场与座位`}
                        variant="ghost"
                        size="sm"
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
