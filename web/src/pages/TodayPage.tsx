import { useEffect, useState } from "react";
import type { TodaySnapshot } from "../lib/transport";
import { activeTermFor, currentSchedule, refreshToday } from "../lib/today";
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
  studentName,
  onNavigate,
  onSessionExpired,
}: {
  studentName?: string;
  onNavigate: (route: RouteKey) => void;
  onSessionExpired: () => void;
}) {
  const [data, setData] = useState<TodaySnapshot>({});
  const [loading, setLoading] = useState(true);
  const [incomplete, setIncomplete] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setLoading(true);
    setIncomplete(false);
    return refreshToday({
      update: setData,
      done: (partial) => {
        setIncomplete(partial);
        setLoading(false);
      },
      expired: onSessionExpired,
    });
  }, [attempt, onSessionExpired]);

  const load = () => setAttempt((n) => n + 1);
  const { academic: ctx, summary, notices } = data;
  const activeTerm = activeTermFor(ctx);
  const schedule = currentSchedule(data);
  const cached = ctx?.offline || schedule?.offline || summary?.offline || notices?.offline;
  const todayCourses = (schedule?.items ?? [])
    .filter((course) => course.weekday === todayWeekday())
    .sort((a, b) => a.startPeriod - b.startPeriod);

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
            {studentName ? `你好，${studentName}` : "今日概览"}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{activeTerm?.label || (loading ? "正在同步学期" : "暂时无法获取学期")}</span>
            {!!ctx?.week && <Badge tone="indigo">{`第 ${ctx.week} 周`}</Badge>}
            {ctx?.isSummerSemester && <Badge tone="amber">夏季学期</Badge>}
            {ctx && !ctx.isInTeachingWeek && <Badge>非教学周</Badge>}
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
        >
          <IconRefresh size={14} className={loading ? "motion-safe:animate-spin" : ""} />
          {loading ? "更新中" : "刷新"}
        </button>
      </div>

      {cached && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          <span>{loading ? "已显示上次保存的数据，正在更新…" : "部分数据未能更新，正在显示上次保存的内容。"}</span>
          {!loading && (
            <button type="button" onClick={load} className="min-h-10 shrink-0 px-2 font-medium underline underline-offset-2">
              重试
            </button>
          )}
        </div>
      )}
      {!loading && incomplete && !cached && (
        <div role="alert">
          <ErrorBanner message={ctx ? "部分教务数据暂时无法更新。" : "学期同步失败，请检查网络后重试。"} onRetry={load} />
        </div>
      )}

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
          subtitle={`星期${["", "一", "二", "三", "四", "五", "六", "日"][todayWeekday()]}${schedule?.offline ? " · 上次保存" : ""}`}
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
        {ctx && !ctx.isInTeachingWeek ? (
          <EmptyState title="当前不在教学周内" detail="可在完整课表中选择学期和周次" />
        ) : !schedule ? (
          loading ? (
            <div role="status" className="py-8 text-center text-sm text-slate-600 dark:text-slate-300">正在加载课表…</div>
          ) : (
            <EmptyState title="暂时无法确认今日课程" detail="请稍后刷新，或打开完整课表查看" />
          )
        ) : todayCourses.length === 0 ? (
          <EmptyState title={schedule.offline ? "上次保存的课表中，今天没有排课" : "今天没有排课"} detail="可在课表页查看本周其他日期或总课表" />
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

      {notices && notices.items?.length > 0 && (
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
            {notices.items.slice(0, 3).map((n) => (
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
