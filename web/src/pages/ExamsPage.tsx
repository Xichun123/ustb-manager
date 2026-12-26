import { useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type ExamItem,
  type TermOption,
} from "../lib/transport";
import { sessionCache } from "../lib/cache";
import { buildExamsICS, downloadICS } from "../lib/ics";
import {
  examCountdown,
  formatExamCopyText,
  formatExamPlace,
  sortExams,
  splitExamDate,
  summarizeExams,
} from "../lib/academic";
import { Badge, Card, CopyButton, SkeletonList } from "../components/UI";
import { SubHeader } from "../components/SubHeader";
import { Button } from "../components/ui/button";
import {
  IconCalendar,
  IconClock,
  IconDownload,
  IconMapPin,
  IconRefresh,
  IconWifiOff,
} from "../components/Icons";

const TERMS_CACHE_KEY = "academic:terms";
const CONTEXT_CACHE_KEY = "academic:context:today";

export function ExamsPage({
  onBack,
  onSessionExpired,
}: {
  onBack: () => void;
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
          sessionCache.getOrLoad(TERMS_CACHE_KEY, 5 * 60_000, () => api.getTerms(), {
            signal,
            force,
          }),
          sessionCache.getOrLoad(
            CONTEXT_CACHE_KEY,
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
    <div className="space-y-4 lg:space-y-5">
      <SubHeader
        title="考试安排"
        subtitle={subtitle}
        onBack={onBack}
        right={
          <>
            <select
              name="examTerm"
              aria-label="选择考试学期"
              value={year && semester ? `${year}-${semester}` : ""}
              disabled={terms.length === 0}
              onChange={(e) => {
                const found = terms.find((t) => `${t.year}-${t.semester}` === e.target.value);
                if (found) {
                  setYear(found.year);
                  setSemester(found.semester);
                }
              }}
              className="ui-select min-w-0 flex-1 sm:w-auto sm:flex-none"
            >
              {terms.map((t) => (
                <option key={t.code} value={`${t.year}-${t.semester}`}>
                  {t.name}
                </option>
              ))}
            </select>
            {examsICS && (
              <Button variant="outline" size="sm" onClick={handleExport}>
                <IconDownload size={15} />
                导出日历
              </Button>
            )}
            <Button
              variant="outline"
              size="icon"
              aria-label="刷新考试安排"
              title="刷新"
              disabled={loading}
              onClick={handleRefresh}
            >
              <IconRefresh size={16} className={loading ? "motion-safe:animate-spin" : ""} />
            </Button>
          </>
        }
      />

      {exportNotice && (
        <div
          role="status"
          className="rounded-xl border border-[var(--ok-border)] bg-[var(--ok-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--ok-text)]"
        >
          {exportNotice}
        </div>
      )}

      {loading ? (
        <Card className="p-0!">
          <SkeletonList rows={4} label="正在加载考试安排…" />
        </Card>
      ) : error || sortedExams.length === 0 ? (
        <div className="flex min-h-[55dvh] flex-col items-center justify-center gap-3 px-6 text-center">
          {error ? (
            <IconWifiOff size={42} className="text-[var(--text-muted)]" />
          ) : (
            <IconCalendar size={42} className="text-[var(--text-muted)]" />
          )}
          <h2 className="font-semibold">
            {error ? "暂未获取到考试安排" : "当前学期暂无考试安排"}
          </h2>
          <p className="max-w-sm text-sm text-[var(--text-secondary)]" role="status">
            {error || "可切换学期查看其他考试安排"}
          </p>
          <Button variant="ghost" onClick={handleRefresh} className="text-[var(--brand-ink)]">
            {error ? "重新加载" : "刷新"}
          </Button>
        </div>
      ) : (
        <Card className="overflow-hidden p-0!">
          <ul className="divide-y">
            {sortedExams.map((exam) => {
              const countdown = examCountdown(exam.date);
              const finished = countdown != null && countdown.diffDays < 0;
              const place = formatExamPlace(exam.building, exam.room);
              const examDate = splitExamDate(exam.date, exam.dateDisplay);
              return (
                <li
                  key={exam.id || `${exam.courseCode}-${exam.date}-${exam.time}`}
                  className={`flex items-start gap-3 px-4 py-5 transition-opacity sm:items-center sm:gap-5 sm:p-6 ${
                    finished ? "opacity-65" : ""
                  }`}
                >
                  <time
                    dateTime={exam.date}
                    className={`flex w-14 shrink-0 flex-col items-center justify-center rounded-xl px-1 py-2 text-center sm:w-[4.5rem] ${
                      finished
                        ? "bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                        : "bg-secondary text-secondary-foreground"
                    }`}
                  >
                    <span className="text-xs font-medium">{examDate.month}</span>
                    <strong className="mt-0.5 text-xl leading-tight sm:text-2xl">
                      {examDate.day}
                    </strong>
                  </time>

                  <div className="grid min-w-0 flex-1 items-center gap-3 md:grid-cols-[1fr_1fr_1fr] lg:grid-cols-[1.2fr_1fr_1fr_auto] lg:gap-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-base font-semibold">{exam.courseName}</h2>
                        <p className="mt-1 text-xs text-muted-foreground">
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
                      <IconClock size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                      <div>
                        <p className="font-semibold tabular-nums">{exam.time || "时间待定"}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {[exam.weekdayName, exam.week != null && `第 ${exam.week} 周`]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-start gap-2 text-sm">
                      <IconMapPin size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0">
                        <p className="font-semibold">{place}</p>
                        <p className="mt-1 text-xs text-muted-foreground tabular-nums">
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
