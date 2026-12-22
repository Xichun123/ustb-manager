import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  type AcademicWarning,
  type CalendarMonth,
  type ExamItem,
  type GradeSummary,
  type NoticeArticle,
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
  DetailPanel,
  ModalCloseButton,
  ProgressBar,
  SectionTitle,
} from "../components/UI";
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

function formatTermText(raw?: string): string {
  if (!raw) return "";
  const match = /^(\d{4}-\d{4})-?([123])$/.exec(raw.trim());
  if (!match) return raw;
  const suffix = ["秋季", "春季", "夏季学期"][Number(match[2]) - 1];
  return `${match[1]} 学年${suffix}`;
}

function formatShortNoticeTime(raw?: string): string {
  if (!raw) return "";
  const match = /^(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?/.exec(raw.trim());
  if (!match) return raw;
  return match[2] ? `${match[1]} ${match[2]}` : match[1];
}

function formatExamPlace(building?: string, room?: string): string {
  const b = (building ?? "").trim();
  const r = (room ?? "").trim();
  if (b && r) {
    if (r.startsWith(b)) return r.replace(new RegExp(`^${b}\\s*`), `${b} `).trim();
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
        <button
          type="button"
          onClick={onBack}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] md:hidden"
          aria-label="返回"
        >
          <IconBack size={18} />
        </button>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold leading-snug text-[var(--text-primary)]">{title}</h1>
          {subtitle && <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">{subtitle}</p>}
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
          {/* Desktop Multi-Column Table (Stitch 03.06) */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 text-xs font-medium text-[var(--text-muted)]">
                  <th className="py-2.5 pl-5 pr-3 font-medium">日期与时间</th>
                  <th className="px-3 py-2.5 font-medium">课程名称</th>
                  <th className="px-3 py-2.5 font-medium">考场地点</th>
                  <th className="px-3 py-2.5 font-medium">座位</th>
                  <th className="py-2.5 pl-3 pr-5 text-right font-medium">倒计时</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {exams.map((ex) => {
                  const countdown = examCountdown(ex.date);
                  const place = formatExamPlace(ex.building, ex.room);
                  const ticketDate = splitExamDate(ex.date, ex.dateDisplay);
                  return (
                    <tr
                      key={ex.id || ex.courseCode + ex.date}
                      className="transition-colors duration-150 hover:bg-[var(--bg-hover)]"
                    >
                      <td className="py-3.5 pl-5 pr-3 tabular-nums">
                        <div className="font-semibold text-[var(--text-primary)]">
                          {ticketDate.month}
                          {ticketDate.day} 日 {ex.weekdayName || ""}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                          {[ex.time || "时间待定", ex.week != null ? `第 ${ex.week} 周` : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">{ex.courseName}</span>
                          {ex.examType && <Badge tone="brand">{ex.examType}</Badge>}
                        </div>
                        {ex.courseCode && (
                          <div className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                            {ex.courseCode}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-xs text-[var(--text-secondary)]">{place}</td>
                      <td className="px-3 py-3.5 text-xs tabular-nums">
                        {ex.seatNumber ? (
                          <Badge tone="brand">{`座位 ${ex.seatNumber}`}</Badge>
                        ) : (
                          <span className="text-[var(--text-muted)]">待公布</span>
                        )}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right tabular-nums">
                        {countdown ? (
                          <Badge tone={countdown.tone}>{countdown.text}</Badge>
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Flat List (Stitch 03.02) */}
          <div className="divide-y divide-[var(--border-subtle)] md:hidden">
            {exams.map((ex) => {
              const countdown = examCountdown(ex.date);
              const place = formatExamPlace(ex.building, ex.room);
              const ticketDate = splitExamDate(ex.date, ex.dateDisplay);
              return (
                <div key={ex.id || ex.courseCode + ex.date} className="flex items-start gap-3 px-4 py-3.5">
                  <div className="flex w-14 shrink-0 flex-col items-center justify-center rounded-lg border border-[var(--brand-soft-border)] bg-[var(--brand-soft)] px-1.5 py-2 text-center tabular-nums">
                    <span className="text-[11px] font-medium leading-none text-[var(--brand-ink)]">
                      {ticketDate.month}
                    </span>
                    <span className="mt-1 text-lg font-bold leading-none text-[var(--brand-ink)]">
                      {ticketDate.day}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <h2 className="text-sm font-semibold leading-snug text-[var(--text-primary)]">
                        {ex.courseName}
                      </h2>
                      {countdown && <Badge tone={countdown.tone}>{countdown.text}</Badge>}
                    </div>
                    <div className="mt-1.5 space-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                      <div className="flex items-center gap-1.5">
                        <IconClock size={12} className="shrink-0 text-[var(--text-muted)]" />
                        <span>
                          {[ex.time || "时间待定", ex.week != null ? `第 ${ex.week} 周` : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <IconMapPin size={12} className="shrink-0 text-[var(--text-muted)]" />
                        <span className="truncate">{place}</span>
                        {ex.seatNumber && (
                          <span className="shrink-0 font-semibold text-[var(--brand-ink)]">
                            · 座位 {ex.seatNumber}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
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
  const [article, setArticle] = useState<NoticeArticle | null>(null);
  const [articleLoading, setArticleLoading] = useState(false);
  const [articleError, setArticleError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const articleRequest = useRef(0);
  const openNotice = (item: NoticePage["items"][number]) => {
    const request = ++articleRequest.current;
    setActive(item);
    setArticle(null);
    setArticleError(null);
    if (!item.content && item.externalUrl) {
      setArticleLoading(true);
      void api
        .getNoticeArticle(item.externalUrl)
        .then((res) => {
          if (request === articleRequest.current) setArticle(res);
        })
        .catch((e) => {
          if (request === articleRequest.current) setArticleError(e instanceof Error ? e.message : String(e));
        })
        .finally(() => {
          if (request === articleRequest.current) setArticleLoading(false);
        });
    } else {
      setArticleLoading(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.getNotices(pageNum, 20));
    } catch (e: unknown) {
      const err = e as { isSessionExpired?: boolean; message?: string };
      if (err?.isSessionExpired) return onSessionExpired();
      setError(err?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [pageNum, onSessionExpired]);

  useEffect(() => {
    void load();
  }, [load]);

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
              onChange={(e) => setQuery(e.target.value)}
              placeholder="筛选本页标题或部门"
              className="ui-input w-full pr-3 pl-9"
            />
          </div>
        }
      />

      {error && <ErrorBanner message={error} onRetry={load} />}

      <div className={active ? "notice-workspace" : ""}>
        <div className="min-w-0 space-y-3">
          <Card className="overflow-hidden p-0!">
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
                    onClick={() => openNotice(n)}
                    aria-expanded={active?.id === n.id}
                    className="group flex w-full items-start justify-between gap-3 aria-expanded:bg-[var(--brand-soft)] px-4 py-3.5 text-left transition-[background-color] duration-150 hover:bg-[var(--bg-subtle)]/65 sm:px-5"
                  >
                    {/* Strict uniform left rail for every title (fixes jagged desktop + broken mobile vertical badges!) */}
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
          </Card>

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
          <DetailPanel key={active.id} label={active.title} onClose={() => setActive(null)}>
            {/* Sticky Header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
              <div className="min-w-0 flex-1">
                {article?.docNumber && (
                  <div className="mb-1.5">
                    <Badge tone="gold">{article.docNumber}</Badge>
                  </div>
                )}
                <h2 className="text-base font-semibold leading-snug text-[var(--text-primary)]">
                  {active.title}
                </h2>
                <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                  {[active.sender, formatShortNoticeTime(active.sentAt)].filter(Boolean).join(" · ")}
                </p>
              </div>
              <ModalCloseButton onClick={() => setActive(null)} />
            </div>

            {/* Comfortable Reading Body */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-6">
              {articleLoading ? (
                <div className="py-12 text-center text-sm text-[var(--text-muted)]">正在加载通知原文…</div>
              ) : articleError ? (
                <div className="rounded-xl border border-[var(--warn-border)] bg-[var(--warn-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--warn-text)]">
                  未能直接加载原文（{articleError}），可点击下方链接在浏览器查看。
                </div>
              ) : (
                <div className="max-w-[65ch] whitespace-pre-wrap text-sm leading-[1.75] text-[var(--text-primary)]">
                  {active.content || article?.content || "该通知无正文文本"}
                </div>
              )}

              {article && article.links.length > 0 && (
                <div className="mt-5 space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/80 p-3.5">
                  <div className="text-xs font-semibold text-[var(--text-secondary)]">文中链接与附件</div>
                  <div className="space-y-1.5">
                    {article.links.map((lk) => (
                      <a
                        key={lk.url}
                        href={lk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 truncate text-xs font-medium text-[var(--brand-ink)] hover:underline"
                      >
                        <IconExternal size={13} className="shrink-0" />
                        <span className="truncate">{lk.label}</span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {active.hasAttachment && (
                <div className="mt-3 text-xs text-[var(--text-muted)]">
                  该通知包含教务系统附件，如需下载可在教务系统网页端查看。
                </div>
              )}
            </div>

            {/* Clean Footer Action (clearly separated from scrollable body) */}
            {active.externalUrl && (
              <div className="flex shrink-0 items-center justify-end border-t border-[var(--border-strong)] bg-[var(--bg-subtle)]/55 px-5 py-3">
                <a
                  href={active.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-xs font-medium text-white transition-[background-color] duration-150 hover:bg-[var(--brand-hover)]"
                >
                  <span>浏览器查看原文</span>
                  <IconExternal size={13} />
                </a>
              </div>
            )}
          </DetailPanel>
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const [tList, ac] = await Promise.all([api.getTerms(), api.getAcademicContext()]);
        setTerms(tList);
        const cur = ac?.teachingTerm?.code || ac?.administrativeTerm?.code || tList[0]?.code || "";
        setTermCode(cur);
      } catch (e: unknown) {
        const err = e as { isSessionExpired?: boolean; message?: string };
        if (err?.isSessionExpired) return onSessionExpired();
        setError(err?.message ?? String(e));
        setLoading(false);
      }
    })();
  }, [onSessionExpired]);

  const load = useCallback(async () => {
    if (!termCode) return;
    setLoading(true);
    setError(null);
    try {
      setCal(await api.getCalendarMonth(termCode, month));
    } catch (e: unknown) {
      const err = e as { isSessionExpired?: boolean; message?: string };
      if (err?.isSessionExpired) return onSessionExpired();
      setError(err?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [termCode, month, onSessionExpired]);

  useEffect(() => {
    void load();
  }, [load]);

  const todayISO = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(
      2,
      "0"
    )}`;
  }, []);

  // Build Monday-to-Sunday rows with an explicit teaching-week gutter
  const weekRows = useMemo(() => {
    const dates = cal?.dates ?? [];
    if (!dates.length) return [];
    const firstWeekday = dates[0]?.weekday ?? 1;
    const leadingBlanks = Math.max(0, firstWeekday - 1);
    const cells: (CalendarMonth["dates"][number] | null)[] = [
      ...Array.from({ length: leadingBlanks }, () => null),
      ...dates,
    ];
    while (cells.length % 7 !== 0) cells.push(null);

    const rows: { weekNo: number | null; days: (CalendarMonth["dates"][number] | null)[] }[] = [];
    for (let i = 0; i < cells.length; i += 7) {
      const slice = cells.slice(i, i + 7);
      const foundWeek = slice.find((d) => d?.week != null)?.week ?? null;
      rows.push({ weekNo: foundWeek, days: slice });
    }
    return rows;
  }, [cal]);

  const weekRangeText = useMemo(() => {
    const nums = weekRows.map((r) => r.weekNo).filter((n): n is number => n != null);
    if (!nums.length) return cal?.label || "教学周与日期对照";
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const range = min === max ? `第 ${min} 周` : `第 ${min}–${max} 周`;
    return cal?.label ? `${cal.label} · ${range}` : range;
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
              className="ui-select min-w-0 flex-1 sm:flex-none"
            >
              {terms.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </select>

            <div className="flex items-center rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-0.5 dark:bg-[var(--bg-subtle)]">
              <button
                type="button"
                aria-label="上一月"
                disabled={month <= 1}
                onClick={() => setMonth((m) => Math.max(1, m - 1))}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
              >
                <IconChevronLeft size={15} />
              </button>
              <select
                name="calendarMonth"
                aria-label="选择校历月份"
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                className="h-8 cursor-pointer appearance-none bg-transparent px-3 text-center text-xs font-semibold text-[var(--text-primary)] outline-none tabular-nums"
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
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35"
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

      {error && <ErrorBanner message={error} onRetry={load} />}

      <Card className="overflow-hidden p-0!">
        {loading ? (
          <div className="py-12 text-center text-sm text-[var(--text-muted)]">正在加载校历…</div>
        ) : weekRows.length === 0 ? (
          <div className="p-5">
            <EmptyState title="所选月份暂无校历数据" detail="可切换学期或月份查看" />
          </div>
        ) : (
          (() => {
            const hasAnyWeek = weekRows.some((r) => r.weekNo != null);
            const gridCols = hasAnyWeek
              ? "grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] sm:grid-cols-[4.5rem_repeat(7,minmax(0,1fr))]"
              : "grid-cols-7";
            return (
              <div>
                {/* Column Headers with Conditional Teaching Week Gutter */}
                <div
                  className={`grid ${gridCols} border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 text-center text-xs font-medium text-[var(--text-muted)]`}
                >
                  {hasAnyWeek && <div className="border-r border-[var(--border-subtle)] py-2.5">周次</div>}
                  {["周一", "周二", "周三", "周四", "周五", "周六", "周日"].map((d, idx) => (
                    <div
                      key={d}
                      className={`py-2.5 ${idx >= 5 ? "text-[var(--text-muted)]/85" : "text-[var(--text-secondary)]"}`}
                    >
                      <span className="hidden sm:inline">{d}</span>
                      <span className="sm:hidden">{d.slice(1)}</span>
                    </div>
                  ))}
                </div>

                {/* Week Rows */}
                <div className="divide-y divide-[var(--border-subtle)]">
                  {weekRows.map((row, rowIdx) => (
                    <div key={rowIdx} className={`grid ${gridCols}`}>
                      {/* Teaching Week Label */}
                      {hasAnyWeek && (
                        <div className="flex items-center justify-center border-r border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 px-1 py-3 text-center text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                          {row.weekNo != null ? (
                            <>
                              <span className="hidden sm:inline">第 {row.weekNo} 周</span>
                              <span className="sm:hidden">W{row.weekNo}</span>
                            </>
                          ) : (
                            <span className="text-[var(--text-muted)]/60">—</span>
                          )}
                        </div>
                      )}

                      {/* 7 Day Cells — Continuous Hairline Gridlines */}
                      {row.days.map((d, colIdx) => {
                        if (!d) {
                          return (
                            <div
                              key={`blank-${rowIdx}-${colIdx}`}
                              className={`min-h-[54px] sm:min-h-[64px] ${
                                colIdx > 0 ? "border-l border-[var(--border-subtle)]/60" : ""
                              } ${colIdx >= 5 ? "bg-[var(--bg-subtle)]/25" : ""}`}
                            />
                          );
                        }
                        const isToday = d.date === todayISO;
                        const isWeekend = colIdx >= 5;
                        return (
                          <div
                            key={d.date}
                            className={`flex min-h-[54px] flex-col items-center justify-center gap-1 px-1 py-2 tabular-nums sm:min-h-[64px] ${
                              colIdx > 0 ? "border-l border-[var(--border-subtle)]/60" : ""
                            } ${
                              isToday ? "bg-[var(--brand-soft)]" : isWeekend ? "bg-[var(--bg-subtle)]/25" : ""
                            }`}
                          >
                            <span
                              className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${
                                isToday
                                  ? "bg-[var(--brand)] text-white shadow-xs"
                                  : isWeekend
                                    ? "text-[var(--text-secondary)]"
                                    : "text-[var(--text-primary)]"
                              }`}
                            >
                              {d.day}
                            </span>
                            {isToday && (
                              <span className="text-[11px] font-semibold leading-none text-[var(--brand-ink)]">
                                今日
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            );
          })()
        )}
      </Card>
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
  const hasReq = mod.requiredCredits != null && mod.requiredCredits > 0;
  const completed = mod.completedCredits ?? 0;
  const pct = hasReq ? Math.min(100, Math.round((completed / mod.requiredCredits!) * 100)) : null;

  return (
    <li>
      <button
        type="button"
        disabled={!mod.id}
        aria-label={`${mod.name}明细`}
        onClick={() => open({ kind: "module", id: mod.id, name: mod.name })}
        style={depth > 0 ? { paddingLeft: `${Math.min(depth, 3) * 1.125 + 1}rem` } : undefined}
        className="group flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-[background-color] duration-150 enabled:hover:bg-[var(--bg-subtle)]/70 sm:px-5"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-words text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand-ink)]">
              {mod.name}
            </span>
            {mod.passed === true && <Badge tone="emerald">已达标</Badge>}
          </div>
          {mod.remark && <div className="mt-0.5 text-xs text-[var(--text-muted)]">{mod.remark}</div>}
          {hasReq && (
            <div className="mt-2 flex items-center gap-2.5">
              <ProgressBar
                value={completed}
                max={mod.requiredCredits!}
                tone={mod.passed ? "emerald" : "brand"}
                className="max-w-[220px]"
                label={`${mod.name}完成进度`}
              />
              {pct != null && <span className="text-xs text-[var(--text-muted)] tabular-nums">{pct}%</span>}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 text-right tabular-nums">
          {mod.requiredCredits != null && (
            <span className="text-xs font-semibold text-[var(--brand-ink)]">
              {mod.completedCredits ?? "—"} / {mod.requiredCredits} 学分
            </span>
          )}
          {mod.id && (
            <IconChevronRight
              size={16}
              className="text-[var(--text-muted)] transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--brand-ink)]"
            />
          )}
        </div>
      </button>
      {!!mod.children?.length && (
        <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          {mod.children.map((ch) => (
            <ModuleNode key={ch.id || ch.name} mod={ch} open={open} depth={depth + 1} />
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
          <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">学业警示状态</h2>
          {warning.term && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              统计学期：{formatTermText(warning.term)}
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

  const overallPct =
    hasPlanTotals && progress?.requiredCredits && progress.completedCredits != null
      ? Math.min(100, (progress.completedCredits / progress.requiredCredits) * 100)
      : null;

  const categoryStats = useMemo(() => {
    const tracked = (progress?.categories ?? []).filter(
      (c) => c.requiredCredits != null && c.requiredCredits > 0
    );
    const reached = tracked.filter((c) => (c.completedCredits ?? 0) >= (c.requiredCredits ?? 0)).length;
    const pending = Math.max(0, tracked.length - reached);
    const pct = tracked.length > 0 ? Math.min(100, (reached / tracked.length) * 100) : null;
    return { total: tracked.length, reached, pending, pct };
  }, [progress]);

  return (
    <div className="space-y-4 lg:space-y-5">
      <SubHeader title="培养方案与学业警示" subtitle="查看毕业学分进度与模块明细" onBack={onBack} />
      {error && <ErrorBanner message={error} onRetry={load} />}

      {loading ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">正在加载培养方案…</Card>
      ) : (
        <>
          {/* Hero Overall Progress Summary Card */}
          {progress &&
            (hasPlanTotals ? (
              <Card className="space-y-4">
                {overallPct != null && (
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">总学分完成度</span>
                      <span className="text-sm font-semibold text-[var(--brand-ink)] tabular-nums">
                        {overallPct.toFixed(1)}%
                      </span>
                    </div>
                    <ProgressBar
                      value={progress.completedCredits ?? 0}
                      max={progress.requiredCredits ?? 1}
                      tone={overallPct >= 100 ? "emerald" : "brand"}
                      className="mt-2 h-2!"
                      label="总学分完成进度"
                    />
                  </div>
                )}

                <div
                  className={`grid grid-cols-2 gap-3 sm:grid-cols-4 ${
                    overallPct != null ? "border-t border-[var(--border-subtle)] pt-3.5" : ""
                  }`}
                >
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">要求学分</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                      {progress.requiredCredits != null ? progress.requiredCredits.toFixed(1) : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">已完成学分</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--brand-ink)]">
                      {progress.completedCredits != null ? progress.completedCredits.toFixed(1) : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">剩余学分</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                      {progress.remainingCredits != null ? progress.remainingCredits.toFixed(1) : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">课程完成</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                      {progress.completedCourses != null && progress.requiredCourses != null
                        ? `${progress.completedCourses} / ${progress.requiredCourses}`
                        : "—"}
                    </div>
                  </div>
                </div>
              </Card>
            ) : (
              <Card className="space-y-4">
                {categoryStats.pct != null && (
                  <div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        学分类别达标进度
                      </span>
                      <span className="text-sm font-semibold text-[var(--brand-ink)] tabular-nums">
                        {categoryStats.reached} / {categoryStats.total} 项（
                        {Math.round(categoryStats.pct)}%）
                      </span>
                    </div>
                    <ProgressBar
                      value={categoryStats.reached}
                      max={categoryStats.total}
                      tone={categoryStats.pct >= 100 ? "emerald" : "brand"}
                      className="mt-2 h-2!"
                      label="学分类别达标进度"
                    />
                  </div>
                )}

                <div
                  className={`grid grid-cols-2 gap-3 sm:grid-cols-4 ${
                    categoryStats.pct != null ? "border-t border-[var(--border-subtle)] pt-3.5" : ""
                  }`}
                >
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">已获总学分</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--brand-ink)]">
                      {gradeSummary ? gradeSummary.earnedCredits.toFixed(1) : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">已通过课程</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                      {gradeSummary ? `${gradeSummary.passedCourses} 门` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">已达标类别</div>
                    <div
                      className={`mt-1 text-lg font-semibold tabular-nums ${
                        categoryStats.total > 0 && categoryStats.reached === categoryStats.total
                          ? "text-[var(--ok-text)]"
                          : "text-[var(--text-primary)]"
                      }`}
                    >
                      {categoryStats.total > 0 ? `${categoryStats.reached} / ${categoryStats.total}` : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[var(--text-muted)]">待补类别</div>
                    <div
                      className={`mt-1 text-lg font-semibold tabular-nums ${
                        categoryStats.total > 0
                          ? categoryStats.pending > 0
                            ? "text-[var(--gold)]"
                            : "text-[var(--ok-text)]"
                          : "text-[var(--text-primary)]"
                      }`}
                    >
                      {categoryStats.total > 0 ? `${categoryStats.pending} 项` : "—"}
                    </div>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  教务系统未下发总毕业要求学分，当前展示官方已获总学分与各项学分类别达标进度。
                </p>
              </Card>
            ))}

          {warning ? (
            <WarningSummary warning={warning} />
          ) : (
            <ErrorBanner message="学业警示暂时无法加载" onRetry={load} />
          )}

          {/* Unified Hairline Module & Credit-Category Lists */}
          <div className={group ? "notice-workspace" : ""}>
            <div className={`grid gap-4 ${group ? "min-w-0" : "lg:grid-cols-2 lg:items-stretch"}`}>
              <Card className="overflow-hidden p-0!">
                <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
                  <SectionTitle title="课程模块进度" subtitle="点击模块查看对应课程明细" />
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
                      {progress.categories.map((cat) => {
                        const hasReq = cat.requiredCredits != null && cat.requiredCredits > 0;
                        const done = cat.completedCredits ?? 0;
                        const reached = hasReq && done >= cat.requiredCredits!;
                        return (
                          <li key={cat.code + cat.nature}>
                            <button
                              type="button"
                              aria-label={`查看${cat.name}的学分归属`}
                              onClick={() => setGroup({ kind: "category", id: cat.code, name: cat.name })}
                              className="group flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-[background-color] duration-150 hover:bg-[var(--bg-subtle)]/70 sm:px-5"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="break-words text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand-ink)]">
                                    {cat.name}
                                  </span>
                                  {cat.nature && (
                                    <span className="text-xs text-[var(--text-muted)]">{cat.nature}</span>
                                  )}
                                </div>
                                {hasReq && (
                                  <div className="mt-2 flex items-center gap-2.5">
                                    <ProgressBar
                                      value={done}
                                      max={cat.requiredCredits!}
                                      tone={reached ? "emerald" : "gold"}
                                      className="max-w-[220px]"
                                      label={`${cat.name}学分进度`}
                                    />
                                    <span className="text-xs text-[var(--text-muted)] tabular-nums">
                                      {Math.min(100, Math.round((done / cat.requiredCredits!) * 100))}%
                                    </span>
                                  </div>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-2 text-xs font-semibold tabular-nums text-[var(--brand-ink)]">
                                {cat.requiredCredits != null && (
                                  <span>
                                    {cat.completedCredits ?? "—"} / {cat.requiredCredits} 学分
                                  </span>
                                )}
                                <IconChevronRight
                                  size={16}
                                  className="text-[var(--text-muted)] transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--brand-ink)]"
                                />
                              </div>
                            </button>
                          </li>
                        );
                      })}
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
