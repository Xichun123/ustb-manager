import { useCallback, useEffect, useState } from "react";
import {
  api,
  type AcademicWarning,
  type CalendarMonth,
  type ExamItem,
  type NoticeArticle,
  type NoticePage,
  type ProgressSnapshot,
  type TermOption,
} from "../lib/transport";
import type { ProgressModule } from "../lib/mygo";
import { Badge, Card, EmptyState, ErrorBanner, MetricTile, Modal, SectionTitle } from "../components/UI";
import { ProgressCourses, type CourseGroup } from "./ProgressCourses";
import { IconBack } from "../components/Icons";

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
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onBack}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
          aria-label="返回"
        >
          <IconBack size={18} />
        </button>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
        </div>
      </div>
      {right}
    </div>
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

  useEffect(() => {
    void (async () => {
      try {
        const [tList, ac] = await Promise.all([api.getTerms(), api.getAcademicContext()]);
        setTerms(tList);
        const cur = ac?.administrativeTerm?.year ? ac.administrativeTerm : ac?.teachingTerm;
        setYear(cur?.year || tList[0]?.year || "");
        setSemester(cur?.semester || tList[0]?.semester || "");
      } catch (e: unknown) {
        const err = e as { isSessionExpired?: boolean; message?: string };
        if (err?.isSessionExpired) return onSessionExpired();
        setError(err?.message ?? String(e));
        setLoading(false);
      }
    })();
  }, [onSessionExpired]);

  const load = useCallback(async () => {
    if (!year || !semester) return;
    setLoading(true);
    setError(null);
    try {
      setExams(await api.getExams(year, semester));
    } catch (e: unknown) {
      const err = e as { isSessionExpired?: boolean; message?: string };
      if (err?.isSessionExpired) return onSessionExpired();
      setError(err?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [year, semester, onSessionExpired]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <SubHeader
        title="考试安排"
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
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium outline-none dark:border-slate-700 dark:bg-slate-900"
          >
            {terms.map((t) => (
              <option key={t.code} value={`${t.year}-${t.semester}`}>
                {t.name}
              </option>
            ))}
          </select>
        }
      />
      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading ? (
        <Card className="py-12 text-center text-xs text-slate-400">正在加载考试安排…</Card>
      ) : exams.length === 0 ? (
        <EmptyState title="当前学期暂无考试安排" />
      ) : (
        <div className="space-y-3">
          {exams.map((ex) => (
            <Card key={ex.id || ex.courseCode + ex.date}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{ex.courseName}</span>
                    {ex.examType && <Badge tone="indigo">{ex.examType}</Badge>}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    {[ex.dateDisplay || ex.date, ex.weekdayName, ex.time].filter(Boolean).join(" · ")}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {[ex.building, ex.room, ex.seatNumber ? `座位 ${ex.seatNumber}` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                {ex.week != null && <Badge>第 {ex.week} 周</Badge>}
              </div>
            </Card>
          ))}
        </div>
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
  const [data, setData] = useState<NoticePage | null>(null);
  const [active, setActive] = useState<NoticePage["items"][number] | null>(null);
  const [article, setArticle] = useState<NoticeArticle | null>(null);
  const [articleLoading, setArticleLoading] = useState(false);
  const [articleError, setArticleError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const openNotice = (item: NoticePage["items"][number]) => {
    setActive(item);
    setArticle(null);
    setArticleError(null);
    if (!item.content && item.externalUrl) {
      setArticleLoading(true);
      void api
        .getNoticeArticle(item.externalUrl)
        .then((res) => setArticle(res))
        .catch((e) => setArticleError(e instanceof Error ? e.message : String(e)))
        .finally(() => setArticleLoading(false));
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

  return (
    <div className="space-y-4">
      <SubHeader title="通知公告" subtitle="只读查看，纯文本展示" onBack={onBack} />
      {error && <ErrorBanner message={error} onRetry={load} />}
      <Card className="p-0 overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400">正在加载通知…</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-5">
            <EmptyState title="暂无教务通知" />
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.items.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => openNotice(n)}
                className="block w-full px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div className="flex items-center gap-2">
                  {n.isPinned && <Badge tone="indigo">置顶</Badge>}
                  {n.externalUrl && <Badge>外链</Badge>}
                  {n.hasAttachment && <Badge>附件</Badge>}
                  <span className="truncate text-sm font-medium">{n.title}</span>
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-400 tabular-nums">
                  <span>{n.sender}</span>
                  <span>·</span>
                  <span>{n.sentAt}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>

      {data && totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 text-xs">
          <button
            type="button"
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => p - 1)}
            className="rounded-xl border border-slate-200 px-3 py-1.5 disabled:opacity-40 dark:border-slate-700"
          >
            上一页
          </button>
          <span className="tabular-nums text-slate-500">
            {pageNum} / {totalPages}
          </span>
          <button
            type="button"
            disabled={pageNum >= totalPages}
            onClick={() => setPageNum((p) => p + 1)}
            className="rounded-xl border border-slate-200 px-3 py-1.5 disabled:opacity-40 dark:border-slate-700"
          >
            下一页
          </button>
        </div>
      )}

      {active && (
        <Modal
          onClose={() => setActive(null)}
          className="flex max-h-[84vh] w-full max-w-2xl flex-col"
        >
          <div className="shrink-0">
            {article?.docNumber && (
              <div className="mb-1.5">
                <Badge tone="indigo">{article.docNumber}</Badge>
              </div>
            )}
            <h3 className="text-base font-semibold leading-snug">{active.title}</h3>
            <p className="mt-1 text-xs text-slate-400">
              {[active.sender, active.sentAt].filter(Boolean).join(" · ")}
            </p>
          </div>

          <div className="mt-4 flex-1 overflow-y-auto overscroll-contain pr-1">
            {articleLoading ? (
              <div className="py-10 text-center text-xs text-slate-400">正在加载通知原文…</div>
            ) : articleError ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                未能直接加载原文（{articleError}），可点击下方链接在浏览器查看。
              </div>
            ) : (
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                {active.content || article?.content || "该通知无正文文本"}
              </div>
            )}

            {article && article.links.length > 0 && (
              <div className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3 dark:bg-slate-900/60">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  文中链接与附件
                </div>
                {article.links.map((lk) => (
                  <a
                    key={lk.url}
                    href={lk.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate text-xs text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {lk.label} ↗
                  </a>
                ))}
              </div>
            )}

            {active.hasAttachment && (
              <div className="mt-3 text-xs text-slate-400">
                该通知包含教务系统附件，如需下载可在教务系统网页端查看。
              </div>
            )}
          </div>

          <div className="mt-4 flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            {active.externalUrl && (
              <a
                href={active.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                浏览器查看原文 ↗
              </a>
            )}
            <button
              type="button"
              onClick={() => setActive(null)}
              className="rounded-xl bg-slate-900 px-5 py-2 text-xs font-medium text-white dark:bg-slate-100 dark:text-slate-900"
            >
              关闭
            </button>
          </div>
        </Modal>
      )}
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
  const [month, setMonth] = useState(new Date().getMonth() + 1);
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

  const firstWeekday = cal?.dates[0]?.weekday ?? 1;
  const leadingBlanks = Math.max(0, firstWeekday - 1);
  const todayISO = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-4">
      <SubHeader
        title="月度校历"
        subtitle={cal?.label || "周一至周日严格对齐"}
        onBack={onBack}
        right={
          <div className="flex items-center gap-2">
            <select
              name="calendarTerm"
              aria-label="选择校历学期"
              value={termCode}
              onChange={(e) => setTermCode(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium outline-none dark:border-slate-700 dark:bg-slate-900"
            >
              {terms.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.name}
                </option>
              ))}
            </select>
            <select
              name="calendarMonth"
              aria-label="选择校历月份"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium outline-none dark:border-slate-700 dark:bg-slate-900"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {m} 月
                </option>
              ))}
            </select>
          </div>
        }
      />

      {error && <ErrorBanner message={error} onRetry={load} />}

      <Card>
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400">正在加载校历…</div>
        ) : !cal || cal.dates.length === 0 ? (
          <EmptyState title="所选月份暂无校历数据" detail="可切换学期或月份查看" />
        ) : (
          <div>
            <div className="grid grid-cols-7 gap-1.5 pb-2 text-center text-xs font-medium text-slate-400">
              {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
                <div key={d}>周{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: leadingBlanks }).map((_, i) => (
                <div key={`blank-${i}`} />
              ))}
              {cal.dates.map((d) => {
                const isToday = d.date === todayISO;
                return (
                  <div
                    key={d.date}
                    className={`flex flex-col items-center rounded-xl border py-2.5 tabular-nums ${
                      isToday
                        ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                        : "border-slate-100 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/50"
                    }`}
                  >
                    <span className="text-sm font-semibold">{d.day}</span>
                    <span className="mt-0.5 text-[10px] text-slate-400">
                      {d.week != null ? `第${d.week}周` : "—"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function ModuleNode({ mod, open, depth = 0 }: {
  mod: ProgressModule;
  open: (group: CourseGroup) => void;
  depth?: number;
}) {
  return (
    <li className="space-y-2">
      <button type="button" disabled={!mod.id}
        aria-label={`${mod.name}明细`}
        onClick={() => open({ kind: "module", id: mod.id, name: mod.name })}
        className="flex w-full items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-3 text-left text-sm enabled:hover:bg-indigo-50 dark:bg-slate-900/60 dark:enabled:hover:bg-indigo-950">
        <span className="min-w-0 flex-1">
          <span className="block break-words font-medium">{mod.name}</span>
          {mod.remark && <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{mod.remark}</span>}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 text-xs tabular-nums">
          {mod.requiredCredits != null && (
            <span className="font-medium text-indigo-700 dark:text-indigo-300">
              {mod.completedCredits ?? "—"} / {mod.requiredCredits} 学分
            </span>
          )}
          {mod.passed === true && <Badge tone="emerald">已达标</Badge>}
        </span>
        {mod.id && <span aria-hidden="true" className="text-slate-500">›</span>}
      </button>
      {!!mod.children?.length && (
        <ul className={depth < 3 ? "ml-3 space-y-2" : "space-y-2"}>
          {mod.children.map((ch) => <ModuleNode key={ch.id || ch.name} mod={ch} open={open} depth={depth + 1} />)}
        </ul>
      )}
    </li>
  );
}

function WarningSummary({ warning }: { warning: AcademicWarning }) {
  const published = warning.isPublished && (warning.status === "normal" || warning.status === "warning");
  const label = published ? (warning.hasWarning ? "存在警示" : "学业正常")
    : warning.status === "unpublished" ? "教务暂未公布" : "暂无警示数据";
  return (
    <Card>
      <SectionTitle title="学业警示（只读）" subtitle={warning.term || undefined} action={
        <Badge tone={published ? (warning.hasWarning ? "rose" : "emerald") : "neutral"}>{label}</Badge>
      } />
      {published && (
        <p className="text-sm text-slate-500 dark:text-slate-400">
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [p, w] = await Promise.all([api.getProgress(""), api.getWarnings("").catch((err) => {
        if (err?.isSessionExpired) throw err;
        return null;
      })]);
      setProgress(p);
      setWarning(w);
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

  return (
    <div className="space-y-5">
      <SubHeader title="培养方案与学业警示" subtitle="只读查看学分完成进度" onBack={onBack} />
      {error && <ErrorBanner message={error} onRetry={load} />}
      {loading ? (
        <Card className="py-12 text-center text-xs text-slate-400">正在加载培养方案…</Card>
      ) : (
        <>
          {progress && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MetricTile
                label="要求学分"
                value={progress.requiredCredits != null ? progress.requiredCredits.toFixed(1) : "—"}
              />
              <MetricTile
                label="已完成学分"
                value={progress.completedCredits != null ? progress.completedCredits.toFixed(1) : "—"}
                accent
              />
              <MetricTile
                label="剩余学分"
                value={progress.remainingCredits != null ? progress.remainingCredits.toFixed(1) : "—"}
              />
              <MetricTile
                label="课程完成"
                value={
                  progress.completedCourses != null && progress.requiredCourses != null
                    ? `${progress.completedCourses} / ${progress.requiredCourses}`
                    : "—"
                }
              />
            </div>
          )}

          {warning ? <WarningSummary warning={warning} /> : (
            <ErrorBanner message="学业警示暂时无法加载" onRetry={load} />
          )}

          <Card>
            <SectionTitle title="课程模块进度" subtitle="选择模块查看课程明细" />
            {!progress?.modules?.length ? (
              <EmptyState title="暂无培养方案模块明细" />
            ) : (
              <ul className="space-y-2.5">
                {progress.modules.map((m) => (
                  <ModuleNode key={m.id || m.name} mod={m} open={setGroup} />
                ))}
              </ul>
            )}
          </Card>

          {progress?.categoriesUnavailable ? (
            <ErrorBanner message="学分类别暂时无法加载" onRetry={load} />
          ) : !!progress?.categories?.length && (
            <Card>
              <SectionTitle title="学分归属" subtitle="按学分类别查看课程是否计入计划" />
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {progress.categories.map((cat) => (
                  <li key={cat.code + cat.nature}>
                    <button type="button" aria-label={`查看${cat.name}的学分归属`}
                      onClick={() => setGroup({ kind: "category", id: cat.code, name: cat.name })}
                      className="flex w-full items-center gap-3 py-3 text-left text-sm hover:text-indigo-600 dark:hover:text-indigo-300">
                      <span className="min-w-0 flex-1 break-words font-medium">
                        {cat.name}
                        {cat.nature && <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">{cat.nature}</span>}
                      </span>
                      {cat.requiredCredits != null && <span className="shrink-0 text-xs tabular-nums">{cat.completedCredits ?? "—"} / {cat.requiredCredits} 学分</span>}
                      <span aria-hidden="true" className="text-slate-500">›</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {group && <ProgressCourses group={group} onClose={() => setGroup(null)} onSessionExpired={onSessionExpired} />}
        </>
      )}
    </div>
  );
}
