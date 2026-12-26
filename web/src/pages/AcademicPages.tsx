import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api,
  type AcademicWarning,
  type CalendarMonth,
  type ExamItem,
  type GradeSummary,
  type NoticePage,
  type ProgressSnapshot,
  type TermOption,
} from "../lib/transport";
import type { ProgressModule } from "../lib/mygo";
import {
  Badge,
  Card,
  EmptyState,
  ErrorBanner,
  ProgressBar,
  SectionTitle,
} from "../components/UI";
import { NoticeDetails, formatShortNoticeTime } from "./NoticeDetails";
import { Button } from "../components/ui/button";
import { localDate, termLabel, WEEKDAYS } from "../lib/schedule";
import { AnimatedCircularProgressBar } from "../components/magicui/animated-circular-progress-bar";
import { ProgressCourses, type CourseGroup } from "./ProgressCourses";
import {
  IconBack,
  IconCalendar,
  IconWifiOff,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconExternal,
  IconMapPin,
  IconSearch,
} from "../components/Icons";

function formatExamPlace(building?: string, room?: string): string {
  const b = (building ?? "").trim();
  const r = (room ?? "").trim();
  if (b && r) {
    if (r.startsWith(b)) return `${b} ${r.slice(b.length).trim()}`.trim();
    return `${b} · ${r}`;
  }
  return r || b || "考场待定";
}

function splitExamDate(dateStr?: string, display?: string): { month: string; day: string } {
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec((dateStr ?? "").trim());
  if (iso) {
    return { month: `${Number(iso[2])}月`, day: iso[3].padStart(2, "0") };
  }
  const zh = /^(\d{1,2})\s*月\s*(\d{1,2})\s*日?$/.exec((display ?? "").trim());
  if (zh) {
    return { month: `${Number(zh[1])}月`, day: zh[2].padStart(2, "0") };
  }
  return { month: "考试", day: display || "待定" };
}

function examCountdown(dateStr?: string): { text: string; tone: "brand" | "gold" | "neutral" } | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const target = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (diffDays < 0) return { text: "已结束", tone: "neutral" };
  if (diffDays === 0) return { text: "今天考试", tone: "gold" };
  if (diffDays <= 7) return { text: `${diffDays} 天后`, tone: "gold" };
  return { text: `${diffDays} 天后`, tone: "brand" };
}

function SubHeader({
  title,
  subtitle,
  onBack,
  right,
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  right?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-2.5">
        <Button variant="outline" size="icon" onClick={onBack} className="md:hidden" aria-label="返回">
          <IconBack size={18} />
        </Button>
        <div className="min-w-0">
          <h1>{title}</h1>
          {subtitle && <p className="mt-1.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </header>
  );
}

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
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(null);
    setExams([]);
    async function load() {
      if (!year || !semester) {
        const [list, context] = await Promise.all([api.getTerms(), api.getAcademicContext()]);
        if (!current) return;
        const term = context?.administrativeTerm?.year ? context.administrativeTerm : context?.teachingTerm;
        const y = term?.year || list[0]?.year;
        const s = term?.semester || list[0]?.semester;
        if (!y || !s) throw new Error("暂时无法获取学期，请稍后重试");
        setTerms(list);
        setYear(y);
        setSemester(s);
        return;
      }
      const items = await api.getExams(year, semester);
      if (current) {
        setExams(items);
        setLoading(false);
      }
    }
    void load().catch((err) => {
      if (!current) return;
      if (err?.isSessionExpired) return onSessionExpired();
      setError(err?.message ?? String(err));
      setLoading(false);
    });
    return () => {
      current = false;
    };
  }, [year, semester, attempt, onSessionExpired]);

  return (
    <div className="space-y-4 lg:space-y-5">
      <SubHeader
        title="考试安排"
        subtitle={exams.length > 0 ? `本学期共 ${exams.length} 场考试` : "查看考试时间、考场与座次"}
        onBack={onBack}
        right={
          <select
            name="examTerm"
            aria-label="选择考试学期"
            value={`${year}-${semester}`}
            onChange={(e) => {
              const found = terms.find((t) => `${t.year}-${t.semester}` === e.target.value);
              if (found) {
                setYear(found.year);
                setSemester(found.semester);
              }
            }}
            className="ui-select w-full sm:w-auto"
          >
            {terms.map((t) => (
              <option key={t.code} value={`${t.year}-${t.semester}`}>
                {t.name}
              </option>
            ))}
          </select>
        }
      />

      {loading ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">正在加载考试安排…</Card>
      ) : error || exams.length === 0 ? (
        <div className="flex min-h-[55dvh] flex-col items-center justify-center gap-3 px-6 text-center">
          {error ? (
            <IconWifiOff size={42} className="text-[var(--text-muted)]" />
          ) : (
            <IconCalendar size={42} className="text-[var(--text-muted)]" />
          )}
          <h2 className="font-semibold">{error ? "暂未获取到考试安排" : "当前学期暂无考试安排"}</h2>
          <p className="max-w-sm text-sm text-[var(--text-secondary)]" role="status">
            {error || "可切换学期查看其他考试安排"}
          </p>
          <button
            type="button"
            className="min-h-11 rounded-lg px-6 text-sm font-medium text-[var(--brand-ink)] hover:bg-[var(--brand-soft)]"
            onClick={() => setAttempt((n) => n + 1)}
          >
            {error ? "重新加载" : "刷新"}
          </button>
        </div>
      ) : (
        <Card className="overflow-hidden p-0!">
          <ul className="divide-y">
            {exams.map((exam) => {
              const countdown = examCountdown(exam.date);
              const place = formatExamPlace(exam.building, exam.room);
              const examDate = splitExamDate(exam.date, exam.dateDisplay);
              return (
                <li key={exam.id || exam.courseCode + exam.date} className="flex items-start gap-3 px-4 py-5 sm:items-center sm:gap-5 sm:p-6">
                  <time dateTime={exam.date} className="flex w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-secondary px-1 py-2 text-center text-secondary-foreground sm:w-[4.5rem]">
                    <span className="text-xs font-medium">{examDate.month}</span>
                    <strong className="mt-0.5 text-xl leading-tight sm:text-2xl">{examDate.day}</strong>
                  </time>
                  <div className="grid min-w-0 flex-1 items-center gap-3 md:grid-cols-[1fr_1fr_1fr] lg:grid-cols-[1.2fr_1fr_1fr_auto] lg:gap-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h2 className="text-base font-semibold">{exam.courseName}</h2>
                        <p className="mt-1 text-xs text-muted-foreground">{[exam.courseCode, exam.examType].filter(Boolean).join(" · ")}</p>
                      </div>
                      {countdown && <Badge className="lg:hidden!" tone={countdown.tone}>{countdown.text}</Badge>}
                    </div>
                    <div className="flex items-start gap-2 text-sm">
                      <IconClock size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                      <div>
                        <p className="font-semibold">{exam.time || "时间待定"}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {[exam.weekdayName, exam.week != null && `第 ${exam.week} 周`].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2 text-sm">
                      <IconMapPin size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
                      <div>
                        <p className="font-semibold">{place}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{exam.seatNumber ? `座位 ${exam.seatNumber}` : "座位待公布"}</p>
                      </div>
                    </div>
                    {countdown && <Badge className="hidden! lg:inline-flex!" tone={countdown.tone}>{countdown.text}</Badge>}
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

export function NoticesPage({
  onBack,
  onSessionExpired,
}: {
  onBack: () => void;
  onSessionExpired: () => void;
}) {
  const [pageNum, setPageNum] = useState(1);
  const [query, setQuery] = useState("");
  const [data, setData] = useState<NoticePage | null>(null);
  const [active, setActive] = useState<NoticePage["items"][number] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(null);
    setActive(null);
    void api.getNotices(pageNum, 20)
      .then((notices) => {
        if (current) setData(notices);
      })
      .catch((cause) => {
        if (!current) return;
        if (cause?.isSessionExpired) return onSessionExpired();
        setError(cause?.message || "暂时无法读取通知");
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [pageNum, attempt, onSessionExpired]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filteredItems = useMemo(() => {
    const items = data?.items ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((n) => n.title.toLowerCase().includes(q) || n.sender.toLowerCase().includes(q));
  }, [data, query]);

  return (
    <div className="space-y-4 lg:space-y-5">
      <SubHeader
        title="通知公告"
        subtitle={data ? `共 ${data.total} 条教务通知` : "教务处与院系最新公告"}
        onBack={onBack}
        right={
          <div className="relative w-full sm:w-64">
            <IconSearch
              size={15}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="search"
              aria-label="筛选本页通知"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(null); }}
              placeholder="筛选本页标题或部门"
              className="ui-input w-full pr-3 pl-9"
            />
          </div>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {data?.offline && <p role="status" className="text-xs text-[var(--warn-text)]">通知来自离线缓存。</p>}

      <div className={active ? "notice-workspace" : ""}>
        <div className="min-w-0 space-y-3">
          {!error && <Card className="overflow-hidden p-0!">
            {loading ? (
              <div className="py-12 text-center text-sm text-[var(--text-muted)]">正在加载通知…</div>
            ) : filteredItems.length === 0 ? (
              <div className="p-5">
                <EmptyState title={query.trim() ? "本页无匹配通知" : "暂无教务通知"} />
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {filteredItems.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => setActive(n)}
                    aria-expanded={active?.id === n.id}
                    className="group flex w-full items-start justify-between gap-3 aria-expanded:bg-[var(--brand-soft)] px-4 py-3.5 text-left transition-[background-color] duration-150 hover:bg-[var(--bg-subtle)]/65 sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-sm font-semibold leading-snug text-[var(--text-primary)] group-hover:text-[var(--brand-ink)]">
                        {n.title}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)] tabular-nums">
                        {n.isPinned && <Badge tone="gold">置顶</Badge>}
                        {n.hasAttachment && <Badge>附件</Badge>}
                        <span>{n.sender}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatShortNoticeTime(n.sentAt)}</span>
                        {n.externalUrl && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 text-[var(--text-muted)]">
                              <IconExternal size={11} />
                              <span>原文链接</span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <IconChevronRight
                      size={16}
                      className="mt-1 shrink-0 text-[var(--text-muted)] transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--brand-ink)]"
                    />
                  </button>
                ))}
              </div>
            )}
          </Card>}

          {data && totalPages > 1 && (
            <div className="flex items-center justify-center gap-3 text-xs font-medium">
              <button
                type="button"
                disabled={pageNum <= 1}
                onClick={() => setPageNum((p) => p - 1)}
                className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-[var(--text-primary)] disabled:opacity-40"
              >
                上一页
              </button>
              <span className="tabular-nums text-[var(--text-secondary)]">
                {pageNum} / {totalPages}
              </span>
              <button
                type="button"
                disabled={pageNum >= totalPages}
                onClick={() => setPageNum((p) => p + 1)}
                className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-[var(--text-primary)] disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          )}
        </div>
        {active && (
          <NoticeDetails key={active.id} active={active} onClose={() => setActive(null)} />
        )}
      </div>
    </div>
  );
}

export function CalendarPage({
  onBack,
  onSessionExpired,
}: {
  onBack: () => void;
  onSessionExpired: () => void;
}) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [termCode, setTermCode] = useState("");
  const currentMonth = new Date().getMonth() + 1;
  const [month, setMonth] = useState(currentMonth);
  const [cal, setCal] = useState<CalendarMonth | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError(null);
    setCal(null);
    async function load() {
      if (!termCode) {
        const [list, context] = await Promise.all([api.getTerms(), api.getAcademicContext()]);
        if (!current) return;
        const code = context?.teachingTerm?.code || context?.administrativeTerm?.code || list[0]?.code;
        if (!code) throw new Error("暂时无法获取学期，请稍后重试");
        setTerms(list);
        setTermCode(code);
        return;
      }
      const result = await api.getCalendarMonth(termCode, month);
      if (current) {
        setCal(result);
        setLoading(false);
      }
    }
    void load().catch((cause) => {
      if (!current) return;
      if (cause?.isSessionExpired) return onSessionExpired();
      setError(cause?.message || "校历加载失败，请重试");
      setLoading(false);
    });
    return () => { current = false; };
  }, [termCode, month, attempt, onSessionExpired]);

  const todayISO = localDate(new Date());

  // Build Monday-to-Sunday rows with an explicit teaching-week gutter
  const weekRows = useMemo(() => {
    const dates = cal?.dates ?? [];
    if (!dates.length) return [];
    // A missing day must leave its own cell blank instead of shifting later weekdays.
    const first = dates[0];
    const leadingBlanks = (first.weekday - first.day % 7 + 7) % 7;
    const cells = Array<CalendarMonth["dates"][number] | null>(leadingBlanks + (cal?.daysInMonth || 0)).fill(null);
    for (const date of dates) cells[leadingBlanks + date.day - 1] = date;
    while (cells.length % 7 !== 0) cells.push(null);

    const rows: { weekNo: number | null; days: (CalendarMonth["dates"][number] | null)[] }[] = [];
    for (let i = 0; i < cells.length; i += 7) {
      const slice = cells.slice(i, i + 7);
      const foundWeek = slice.find((d) => d?.week != null)?.week ?? null;
      rows.push({ weekNo: foundWeek, days: slice });
    }
    return rows;
  }, [cal]);

  const hasWeeks = weekRows.some((row) => row.weekNo != null);
  const weekRangeText = useMemo(() => {
    const nums = weekRows.map((r) => r.weekNo).filter((n): n is number => n != null);
    if (!nums.length) return cal?.label || "教学周与日期对照";
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const range = min === max ? `第 ${min} 周` : `第 ${min}–${max} 周`;
    const monthLabel = cal?.label || (cal?.year && `${cal.year}年${cal.month}月`);
    return monthLabel ? `${monthLabel} · ${range}` : range;
  }, [weekRows, cal]);

  return (
    <div className="space-y-4 lg:space-y-5">
      <SubHeader
        title="月度校历"
        subtitle={weekRangeText}
        onBack={onBack}
        right={
          <>
            <select
              name="calendarTerm"
              aria-label="选择校历学期"
              value={termCode}
              onChange={(e) => setTermCode(e.target.value)}
              className="ui-select w-full min-w-0 sm:w-auto"
            >
              {terms.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </select>

            <div className="flex flex-1 items-center rounded-xl border bg-card p-0.5 shadow-xs sm:flex-none">
              <button
                type="button"
                aria-label="上一月"
                disabled={month <= 1}
                onClick={() => setMonth((m) => Math.max(1, m - 1))}
                className="inline-flex size-10 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-accent disabled:opacity-35"
              >
                <IconChevronLeft size={15} />
              </button>
              <select
                name="calendarMonth"
                aria-label="选择校历月份"
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                className="h-10 flex-1 cursor-pointer appearance-none bg-transparent px-3 text-center text-sm font-semibold tabular-nums"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    {m} 月
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="下一月"
                disabled={month >= 12}
                onClick={() => setMonth((m) => Math.min(12, m + 1))}
                className="inline-flex size-10 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-accent disabled:opacity-35"
              >
                <IconChevronRight size={15} />
              </button>
            </div>

            {month !== currentMonth && (
              <button
                type="button"
                onClick={() => setMonth(currentMonth)}
                className="min-h-9 rounded-xl border border-[var(--brand-soft-border)] bg-[var(--brand-soft)] px-3 text-xs font-medium text-[var(--brand-ink)]"
              >
                本月
              </button>
            )}
          </>
        }
      />

      {error ? (
        <ErrorBanner message={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : (
        <Card className="overflow-hidden p-0!">
          {loading ? (
            <p role="status" className="py-12 text-center text-sm text-muted-foreground">正在加载校历…</p>
          ) : weekRows.length === 0 ? (
            <div className="p-5">
              <EmptyState title="所选月份暂无校历数据" detail="可切换学期或月份查看" />
            </div>
          ) : (
            <table className="month-grid w-full table-fixed border-collapse text-center text-sm" aria-label={weekRangeText}>
              <thead>
                <tr className="bg-muted text-xs text-muted-foreground">
                  {hasWeeks && <th scope="col" className="w-12 sm:w-20">周次</th>}
                  {WEEKDAYS.map((weekday) => (
                    <th key={weekday} scope="col">
                      <span className="hidden sm:inline">{weekday}</span>
                      <span className="sm:hidden">{weekday.slice(1)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {weekRows.map((row, index) => (
                  <tr key={index}>
                    {hasWeeks && (
                      <th scope="row" className="bg-muted text-xs text-[var(--text-secondary)]">
                        {row.weekNo == null ? "—" : (
                          <><span className="hidden sm:inline">第 </span>{row.weekNo} 周</>
                        )}
                      </th>
                    )}
                    {row.days.map((day, weekday) => (
                      <td key={weekday} aria-current={day?.date === todayISO ? "date" : undefined}>
                        {day && <time dateTime={day.date}>{day.day}</time>}
                        {day?.date === todayISO && <span className="mt-1 block text-xs font-semibold text-secondary-foreground">今日</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </div>
  );
}

function CreditRow({
  group,
  open,
  completed,
  required,
  passed,
  nature,
  remark,
  depth = 0,
}: {
  group: CourseGroup;
  open: (group: CourseGroup) => void;
  completed?: number;
  required?: number;
  passed?: boolean;
  nature?: string;
  remark?: string;
  depth?: number;
}) {
  const module = group.kind === "module";
  const label = module ? `${group.name}明细` : `查看${group.name}的学分归属`;
  const hasProgress = required != null && required > 0;
  const reached = module ? passed : hasProgress && (completed ?? 0) >= required;

  return (
    <div
      className="group relative flex w-full items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-muted sm:px-5"
      style={depth > 0 ? { paddingLeft: `${Math.min(depth, 3) * 1.125 + 1}rem` } : undefined}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!group.id}
            aria-label={label}
            onClick={() => open(group)}
            className="min-w-0 text-left text-sm font-semibold break-words after:absolute after:inset-0 after:z-10 enabled:group-hover:text-secondary-foreground"
          >
            {group.name}
          </button>
          {nature && <span className="text-xs text-muted-foreground">{nature}</span>}
          {passed && <Badge tone="emerald">已达标</Badge>}
        </div>
        {remark && <p className="mt-0.5 text-xs text-muted-foreground">{remark}</p>}
        {hasProgress && (
          <div className="mt-2 flex items-center gap-2.5">
            <ProgressBar
              value={completed ?? 0}
              max={required}
              tone={reached ? "emerald" : module ? "brand" : "gold"}
              className="max-w-[220px]"
              label={`${group.name}完成进度`}
            />
            <span className="text-xs text-muted-foreground">
              {Math.min(100, Math.round(((completed ?? 0) / required) * 100))}%
            </span>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 text-right text-xs font-semibold text-secondary-foreground">
        {required != null && <span>{completed ?? "—"} / {required} 学分</span>}
        {group.id && <IconChevronRight size={16} className="text-muted-foreground transition-transform group-hover:translate-x-0.5" />}
      </div>
    </div>
  );
}

function ModuleNode({
  mod,
  open,
  depth = 0,
}: {
  mod: ProgressModule;
  open: (group: CourseGroup) => void;
  depth?: number;
}) {
  return (
    <li>
      <CreditRow
        group={{ kind: "module", id: mod.id, name: mod.name }}
        open={open}
        completed={mod.completedCredits}
        required={mod.requiredCredits}
        passed={mod.passed}
        remark={mod.remark}
        depth={depth}
      />
      {!!mod.children?.length && (
        <ul className="divide-y border-t">
          {mod.children.map((child) => (
            <ModuleNode key={child.id || child.name} mod={child} open={open} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function WarningSummary({ warning }: { warning: AcademicWarning }) {
  const published = warning.isPublished && (warning.status === "normal" || warning.status === "warning");
  const label = published
    ? warning.hasWarning
      ? "存在警示"
      : "学业正常"
    : warning.status === "unpublished"
      ? "教务暂未公布"
      : "暂无警示数据";
  const accentBorder = published
    ? warning.hasWarning
      ? "border-[var(--danger-border)]!"
      : "border-[var(--ok-border)]!"
    : "";

  return (
    <Card className={`p-4! ${accentBorder}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">学业警示状态</h2>
          {warning.term && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              统计学期：{termLabel(warning.term)}
            </p>
          )}
        </div>
        <Badge tone={published ? (warning.hasWarning ? "rose" : "emerald") : "neutral"}>{label}</Badge>
      </div>
      {published && (
        <p className="mt-2.5 text-xs leading-relaxed text-[var(--text-secondary)] tabular-nums">
          统计通过课程 {warning.earnedCourses.length} 门，未通过课程 {warning.unearnedCourses.length} 门
          {warning.countedCredits != null && `，计入学分 ${warning.countedCredits}`}
        </p>
      )}
    </Card>
  );
}

export function ProgressPage({
  onBack,
  onSessionExpired,
}: {
  onBack: () => void;
  onSessionExpired: () => void;
}) {
  const [group, setGroup] = useState<CourseGroup | null>(null);
  const [progress, setProgress] = useState<ProgressSnapshot | null>(null);
  const [warning, setWarning] = useState<AcademicWarning | null>(null);
  const [gradeSummary, setGradeSummary] = useState<GradeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [p, w, gs] = await Promise.all([
        api.getProgress(""),
        api.getWarnings("").catch((err) => {
          if (err?.isSessionExpired) throw err;
          return null;
        }),
        api.getGradeSummary().catch((err) => {
          if (err?.isSessionExpired) throw err;
          return null;
        }),
      ]);
      setProgress(p);
      setWarning(w);
      setGradeSummary(gs);
    } catch (e: unknown) {
      const err = e as { isSessionExpired?: boolean; message?: string };
      if (err?.isSessionExpired) return onSessionExpired();
      setError(err?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [onSessionExpired]);

  useEffect(() => {
    void load();
  }, [load]);

  const hasPlanTotals = Boolean(
    progress &&
      ((progress.requiredCredits ?? 0) > 0 ||
        (progress.completedCredits ?? 0) > 0 ||
        (progress.requiredCourses ?? 0) > 0 ||
        (progress.completedCourses ?? 0) > 0)
  );

  const categoryStats = useMemo(() => {
    const tracked = (progress?.categories ?? []).filter(
      (c) => c.requiredCredits != null && c.requiredCredits > 0
    );
    const reached = tracked.filter((c) => (c.completedCredits ?? 0) >= (c.requiredCredits ?? 0)).length;
    const pending = Math.max(0, tracked.length - reached);
    return { total: tracked.length, reached, pending };
  }, [progress]);

  const metrics = hasPlanTotals
    ? [
        ["要求学分", progress?.requiredCredits?.toFixed(1)],
        ["已完成学分", progress?.completedCredits?.toFixed(1)],
        ["剩余学分", progress?.remainingCredits?.toFixed(1)],
        ["课程完成", progress?.completedCourses != null && progress.requiredCourses != null
          ? `${progress.completedCourses} / ${progress.requiredCourses}` : undefined],
      ]
    : [
        ["已获总学分", gradeSummary?.earnedCredits.toFixed(1)],
        ["已通过课程", gradeSummary && `${gradeSummary.passedCourses} 门`],
        ["已达标类别", categoryStats.total ? `${categoryStats.reached} / ${categoryStats.total}` : undefined],
        ["待补类别", categoryStats.total ? `${categoryStats.pending} 项` : undefined],
      ];
  const completed = hasPlanTotals ? progress?.completedCredits : categoryStats.reached;
  const required = hasPlanTotals ? progress?.requiredCredits : categoryStats.total;
  const progressLabel = hasPlanTotals ? "总学分完成度" : "学分类别达标进度";

  return (
    <div className="space-y-4 lg:space-y-5">
      <SubHeader title="培养方案与学业警示" onBack={onBack} />
      {error && <ErrorBanner message={error} onRetry={load} />}

      {loading ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">正在加载培养方案…</Card>
      ) : (
        <>
          {progress && (
            <Card className="flex flex-col gap-5 lg:flex-row lg:items-center lg:gap-8">
              <div className="flex items-center gap-4 lg:max-w-[42%]">
                {completed != null && required != null && required > 0 && (
                  <AnimatedCircularProgressBar
                    label={progressLabel}
                    value={completed}
                    max={required}
                    precision={hasPlanTotals ? 1 : 0}
                    className="size-20 sm:size-24"
                  />
                )}
                <div>
                  <h2 className="text-base font-semibold">{progressLabel}</h2>
                  {!hasPlanTotals && (
                    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                      教务暂未提供毕业总学分要求，按已达标的学分类别统计。
                    </p>
                  )}
                </div>
              </div>
              <dl className="grid flex-1 grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-4 lg:border-t-0 lg:pt-0">
                {metrics.map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="mt-1 text-xl font-semibold tabular-nums">{value ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}

          {warning ? (
            <WarningSummary warning={warning} />
          ) : (
            <ErrorBanner message="学业警示暂时无法加载" onRetry={load} />
          )}

          <div className={group ? "notice-workspace" : ""}>
            <div className={`grid gap-4 ${group ? "min-w-0" : "lg:grid-cols-2 lg:items-stretch"}`}>
              <Card className="overflow-hidden p-0!">
                <div className="border-b px-4 py-3.5 sm:px-5">
                  <SectionTitle title="课程模块进度" subtitle="按课程模块查看修读明细" />
                </div>
                {!progress?.modules?.length ? (
                  <div className="p-4">
                    <EmptyState compact title="暂无培养方案模块明细" />
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-subtle)]">
                    {progress.modules.map((m) => (
                      <ModuleNode key={m.id || m.name} mod={m} open={setGroup} />
                    ))}
                  </ul>
                )}
              </Card>

              {progress?.categoriesUnavailable ? (
                <ErrorBanner message="学分类别暂时无法加载" onRetry={load} />
              ) : (
                !!progress?.categories?.length && (
                  <Card className="overflow-hidden p-0!">
                    <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
                      <SectionTitle title="学分归属" subtitle="按类别查看课程是否计入培养计划" />
                    </div>
                    <ul className="divide-y divide-[var(--border-subtle)]">
                      {progress.categories.map((category) => (
                        <li key={category.code + category.nature}>
                          <CreditRow
                            group={{ kind: "category", id: category.code, name: category.name }}
                            open={setGroup}
                            completed={category.completedCredits}
                            required={category.requiredCredits}
                            nature={category.nature}
                          />
                        </li>
                      ))}
                    </ul>
                  </Card>
                )
              )}
            </div>

            {group && (
              <ProgressCourses
                key={`${group.kind}-${group.id}`}
                group={group}
                onClose={() => setGroup(null)}
                onSessionExpired={onSessionExpired}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
