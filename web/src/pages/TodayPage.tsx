import { useCallback, useEffect, useState } from "react";
import {
  api,
  type AcademicContext,
  type GradeSummary,
  type NoticePage,
  type ScheduleCourse,
  type UserProfile,
} from "../lib/transport";
import { Badge, Card, EmptyState, ErrorBanner, MetricTile, SectionTitle } from "../components/UI";
import {
  IconCalendar,
  IconExam,
  IconNotice,
  IconProgress,
  IconRefresh,
  IconSelection,
} from "../components/Icons";

export type RouteKey =
  | "today"
  | "schedule"
  | "grades"
  | "wifi"
  | "profile"
  | "exams"
  | "notices"
  | "calendar"
  | "progress"
  | "selection";

function todayWeekday(): number {
  const d = new Date().getDay();
  return d === 0 ? 7 : d;
}

export function TodayPage({
  onNavigate,
  onSessionExpired,
}: {
  onNavigate: (route: RouteKey) => void;
  onSessionExpired: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [ctx, setCtx] = useState<AcademicContext | null>(null);
  const [todayCourses, setTodayCourses] = useState<ScheduleCourse[]>([]);
  const [summary, setSummary] = useState<GradeSummary | null>(null);
  const [notices, setNotices] = useState<NoticePage | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [p, ac, gs, np] = await Promise.all([
        api.getProfile(),
        api.getAcademicContext(),
        api.getGradeSummary().catch(() => null),
        api.getNotices(1, 3).catch(() => null),
      ]);
      setProfile(p);
      setCtx(ac);
      setSummary(gs);
      setNotices(np);

      const activeTerm = ac?.teachingTerm?.year ? ac.teachingTerm : ac?.administrativeTerm;
      if (activeTerm?.year && activeTerm?.semester) {
        const sched = await api
          .getSchedule(activeTerm.year, activeTerm.semester, ac.week ?? 0)
          .catch(() => null);
        if (sched) {
          const wd = todayWeekday();
          setTodayCourses(
            sched.items
              .filter((c) => c.weekday === wd)
              .sort((a, b) => a.startPeriod - b.startPeriod)
          );
        }
      }
    } catch (e: unknown) {
      const err = e as { isSessionExpired?: boolean; message?: string };
      if (err?.isSessionExpired) {
        onSessionExpired();
        return;
      }
      setError(err?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [onSessionExpired]);

  useEffect(() => {
    void load();
  }, [load]);

  const activeTerm = ctx?.teachingTerm?.year ? ctx.teachingTerm : ctx?.administrativeTerm;

  const quickEntries: { key: RouteKey; label: string; desc: string; icon: typeof IconExam }[] = [
    { key: "exams", label: "考试安排", desc: "时间与座次", icon: IconExam },
    { key: "notices", label: "通知公告", desc: "教务动态", icon: IconNotice },
    { key: "calendar", label: "月度校历", desc: "教学周对齐", icon: IconCalendar },
    { key: "progress", label: "培养方案", desc: "学分与警示", icon: IconProgress },
    { key: "selection", label: "选课中心", desc: "预检与选退", icon: IconSelection },
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            {profile?.name ? `你好，${profile.name}` : "今日概览"}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{activeTerm?.label || "正在同步学期"}</span>
            {ctx?.week && <Badge tone="indigo">第 {ctx.week} 周</Badge>}
            {ctx?.isSummerSemester && <Badge tone="amber">夏季学期</Badge>}
            {ctx && !ctx.isInTeachingWeek && <Badge>非教学周</Badge>}
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
        >
          <IconRefresh size={14} className={loading ? "animate-spin" : ""} />
          刷新
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={load} />}

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricTile
            label="官方 GPA"
            value={summary.officialGpa != null ? summary.officialGpa.toFixed(2) : "教务暂未公布"}
            hint="仅展示教务官方口径"
            accent={summary.officialGpa != null}
          />
          <MetricTile
            label="官方专业排名"
            value={
              summary.officialRank != null
                ? summary.rankTotal
                  ? `${summary.officialRank} / ${summary.rankTotal}`
                  : `${summary.officialRank}`
                : "—"
            }
            accent={summary.officialGpa == null && summary.officialRank != null}
          />
          <MetricTile label="已获学分" value={summary.earnedCredits.toFixed(1)} />
          <MetricTile label="已通过课程" value={`${summary.passedCourses} 门`} />
        </div>
      )}

      <Card>
        <SectionTitle
          title="今日课程"
          subtitle={`星期${["", "一", "二", "三", "四", "五", "六", "日"][todayWeekday()]}`}
          action={
            <button
              type="button"
              onClick={() => onNavigate("schedule")}
              className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
            >
              完整课表
            </button>
          }
        />
        {loading ? (
          <div className="py-8 text-center text-xs text-slate-400">正在加载课表…</div>
        ) : todayCourses.length === 0 ? (
          <EmptyState title="今天没有排课" detail="可在课表页查看本周其他日期或总课表" />
        ) : (
          <div className="space-y-2.5">
            {todayCourses.map((c) => (
              <div
                key={c.courseId + c.startPeriod}
                className="flex items-center justify-between gap-4 rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-3 dark:border-slate-800/80 dark:bg-slate-900/60"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                    {c.courseName}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                    {[c.location, c.teacher].filter(Boolean).join(" · ") || "地点待定"}
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                    第 {c.startPeriod}–{c.endPeriod} 节
                  </div>
                  {c.weekText && <div className="mt-0.5 text-[11px] text-slate-400">{c.weekText}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {quickEntries.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate(item.key)}
              className="flex flex-col items-start rounded-2xl border border-slate-200/90 bg-white p-3.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/30 dark:border-slate-800 dark:bg-[#131924] dark:hover:border-indigo-500/50"
            >
              <Icon size={18} className="text-indigo-600 dark:text-indigo-400" />
              <span className="mt-2.5 text-sm font-medium">{item.label}</span>
              <span className="mt-0.5 text-[11px] text-slate-400">{item.desc}</span>
            </button>
          );
        })}
      </div>

      {notices && notices.items.length > 0 && (
        <Card>
          <SectionTitle
            title="最新教务通知"
            action={
              <button
                type="button"
                onClick={() => onNavigate("notices")}
                className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                全部通知
              </button>
            }
          />
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {notices.items.map((n) => (
              <div key={n.id} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center gap-2">
                  {n.isPinned && <Badge tone="indigo">置顶</Badge>}
                  <span className="truncate text-sm font-medium">{n.title}</span>
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                  <span>{n.sender}</span>
                  <span>·</span>
                  <span className="tabular-nums">{n.sentAt}</span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
