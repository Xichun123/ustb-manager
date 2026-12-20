import { useEffect, useState } from "react";
import type { ScheduleCourse, TodaySnapshot } from "../lib/transport";
import { activeTermFor, currentSchedule, refreshToday } from "../lib/today";
import { Badge, Card, EmptyState, ErrorBanner, MetricStrip, SectionTitle } from "../components/UI";
import {
  IconCalendar,
  IconChevronRight,
  IconClock,
  IconExam,
  IconMapPin,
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

const WEEKDAY_NAMES = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function todayWeekday(): number {
  const d = new Date().getDay();
  return d === 0 ? 7 : d;
}

function formatTodayDate(): string {
  const now = new Date();
  return `${now.getMonth() + 1} 月 ${now.getDate()} 日 · ${WEEKDAY_NAMES[todayWeekday()]}`;
}

function formatShortDateTime(raw?: string): string {
  if (!raw) return "";
  const match = /^\d{4}-(\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?/.exec(raw.trim());
  if (!match) return raw;
  return match[2] ? `${match[1]} ${match[2]}` : match[1];
}

function findNextUpcomingCourse(items: ScheduleCourse[], today: number): ScheduleCourse | null {
  if (!items.length) return null;
  const timed = items.filter((c) => c.weekday >= 1 && c.weekday <= 7 && c.startPeriod > 0);
  if (!timed.length) return null;
  const ranked = [...timed].sort((a, b) => {
    const da = (a.weekday - today + 7) % 7 || 7;
    const db = (b.weekday - today + 7) % 7 || 7;
    return da - db || a.startPeriod - b.startPeriod;
  });
  return ranked[0] ?? null;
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
  const weekday = todayWeekday();
  const todayCourses = (schedule?.items ?? [])
    .filter((course) => course.weekday === weekday)
    .sort((a, b) => a.startPeriod - b.startPeriod);
  const periodMap = new Map((schedule?.periods ?? []).map((p) => [p.number, p]));
  const nextCourse =
    todayCourses.length === 0 && schedule?.items.length
      ? findNextUpcomingCourse(schedule.items, weekday)
      : null;

  const quickEntries: { key: RouteKey; label: string; desc: string; icon: typeof IconExam }[] = [
    { key: "exams", label: "考试安排", desc: "时间与座次", icon: IconExam },
    { key: "notices", label: "通知公告", desc: "教务动态", icon: IconNotice },
    { key: "calendar", label: "月度校历", desc: "教学周历", icon: IconCalendar },
    { key: "progress", label: "培养方案", desc: "学分进度", icon: IconProgress },
    { key: "selection", label: "选课中心", desc: "选退与预检", icon: IconSelection },
  ];

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* Compact Header Row */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold leading-snug text-[var(--text-primary)]">
            {studentName ? `你好，${studentName}` : "今日概览"}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--text-secondary)]">
            <span className="tabular-nums">{formatTodayDate()}</span>
            <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
            <span>{activeTerm?.label || (loading ? "正在同步学期" : "暂时无法获取学期")}</span>
            {!!ctx?.week && <Badge tone="gold">{`第 ${ctx.week} 周`}</Badge>}
            {ctx?.isSummerSemester && <Badge tone="amber">夏季学期</Badge>}
            {ctx && !ctx.isInTeachingWeek && <Badge>非教学周</Badge>}
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
        >
          <IconRefresh size={14} className={loading ? "motion-safe:animate-spin" : ""} />
          <span>{loading ? "更新中" : "刷新"}</span>
        </button>
      </header>

      {/* Cache / Error Status Strips */}
      {cached && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--warn-border)] bg-[var(--warn-soft)] px-3.5 py-2 text-[13px] text-[var(--warn-text)]"
        >
          <span>
            {loading ? "已显示上次保存的数据，正在更新…" : "部分数据未能更新，正在显示上次保存的内容。"}
          </span>
          {!loading && (
            <button
              type="button"
              onClick={load}
              className="min-h-8 shrink-0 rounded-lg px-2 font-medium underline underline-offset-2"
            >
              重试
            </button>
          )}
        </div>
      )}
      {!loading && incomplete && !cached && (
        <ErrorBanner
          message={ctx ? "部分教务数据暂时无法更新。" : "学期同步失败，请检查网络后重试。"}
          onRetry={load}
        />
      )}

      {/* Main Responsive Workspace: 12-col Asymmetric Bento on lg+, clean stack on mobile */}
      <div className="grid gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
        {/* Primary Left Column: Today's Schedule + Latest Notices */}
        <div className="space-y-4 lg:col-span-7 xl:col-span-8">
          <Card>
            <SectionTitle
              title="今日课程"
              subtitle={`${WEEKDAY_NAMES[weekday]}${schedule?.offline ? " · 上次保存" : ""}`}
              action={
                <button
                  type="button"
                  onClick={() => onNavigate("schedule")}
                  className="inline-flex items-center gap-0.5 text-xs font-medium text-[var(--brand-ink)] hover:underline"
                >
                  <span>完整课表</span>
                  <IconChevronRight size={14} />
                </button>
              }
            />

            {ctx && !ctx.isInTeachingWeek ? (
              <EmptyState
                compact
                title="当前不在教学周内"
                detail="可在完整课表中切换其他学期和教学周"
              />
            ) : !schedule ? (
              loading ? (
                <div role="status" className="py-7 text-center text-sm text-[var(--text-muted)]">
                  正在加载课表…
                </div>
              ) : (
                <EmptyState
                  compact
                  title="暂时无法确认今日课程"
                  detail="请稍后刷新，或打开完整课表查看"
                />
              )
            ) : todayCourses.length === 0 ? (
              <div className="space-y-3">
                <div className="rounded-xl bg-[var(--bg-subtle)]/75 px-4 py-4">
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    {schedule.offline ? "上次保存的课表中，今天没有排课" : "今天没有排课"}
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    可利用整块空闲时间复习或整理作业，需要时点右上角查看完整周课表。
                  </p>
                </div>
                {nextCourse && (
                  <button
                    type="button"
                    onClick={() => onNavigate("schedule")}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-left transition-[border-color,background-color] duration-150 hover:border-[var(--brand-soft-border)] hover:bg-[var(--brand-soft)]/50"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--brand-ink)]">
                        下一节待上 · {WEEKDAY_NAMES[nextCourse.weekday]} 第 {nextCourse.startPeriod}–
                        {nextCourse.endPeriod} 节
                      </div>
                      <div className="mt-0.5 truncate text-sm font-semibold text-[var(--text-primary)]">
                        {nextCourse.courseName}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                        {[nextCourse.location, nextCourse.teacher].filter(Boolean).join(" · ") ||
                          "地点待定"}
                      </div>
                    </div>
                    <IconChevronRight size={16} className="shrink-0 text-[var(--text-muted)]" />
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {todayCourses.map((c) => {
                  const startClock = periodMap.get(c.startPeriod)?.start;
                  const endClock = periodMap.get(c.endPeriod)?.end;
                  return (
                    <li
                      key={`${c.courseId}-${c.startPeriod}`}
                      className="flex items-start gap-3.5 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="w-[5.25rem] shrink-0 border-r border-[var(--border-subtle)] pr-3 text-right tabular-nums">
                        <div className="text-xs font-semibold text-[var(--brand-ink)]">
                          第 {c.startPeriod}–{c.endPeriod} 节
                        </div>
                        {startClock && endClock && (
                          <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                            {startClock}–{endClock}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                          {c.courseName}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1">
                            <IconMapPin size={12} className="shrink-0 text-[var(--text-muted)]" />
                            <span>{c.location || "地点待定"}</span>
                          </span>
                          {c.teacher && <span>{c.teacher}</span>}
                          {c.weekText && (
                            <span className="inline-flex items-center gap-1 text-[var(--text-muted)] tabular-nums">
                              <IconClock size={12} className="shrink-0" />
                              <span>{c.weekText}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {/* Mobile Quick Services: balanced 5-icon compact bar — ZERO 5th orphan card! */}
          <nav
            aria-label="教务快捷入口"
            className="grid grid-cols-5 gap-1.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 shadow-[var(--shadow-card)] md:hidden"
          >
            {quickEntries.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onNavigate(item.key)}
                  className="flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-xl px-1 py-2 text-center transition-[background-color] duration-150 hover:bg-[var(--bg-subtle)]"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-ink)]">
                    <Icon size={16} />
                  </span>
                  <span className="text-xs font-medium leading-tight text-[var(--text-primary)]">
                    {item.label.slice(0, 4)}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Latest Notices */}
          {notices && notices.items?.length > 0 && (
            <Card>
              <SectionTitle
                title="最新教务通知"
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate("notices")}
                    className="inline-flex items-center gap-0.5 text-xs font-medium text-[var(--brand-ink)] hover:underline"
                  >
                    <span>全部通知</span>
                    <IconChevronRight size={14} />
                  </button>
                }
              />
              <ul className="divide-y divide-[var(--border-subtle)]">
                {notices.items.slice(0, 3).map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => onNavigate("notices")}
                      className="group flex w-full items-start justify-between gap-3 py-3 text-left first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-sm font-medium leading-snug text-[var(--text-primary)] transition-[color] duration-150 group-hover:text-[var(--brand-ink)]">
                          {n.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)] tabular-nums">
                          {n.isPinned && <Badge tone="gold">置顶</Badge>}
                          <span>{n.sender}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatShortDateTime(n.sentAt)}</span>
                        </div>
                      </div>
                      <IconChevronRight
                        size={15}
                        className="mt-1 shrink-0 text-[var(--text-muted)] transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--brand-ink)]"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        {/* Secondary Right Rail: Credit Summary + Contextual Academic Actions */}
        <div className="space-y-4 lg:col-span-5 xl:col-span-4">
          {summary && (
            <MetricStrip
              items={[
                { label: "已获学分", value: summary.earnedCredits.toFixed(1), tone: "brand" },
                { label: "已通过课程", value: `${summary.passedCourses} 门` },
              ]}
            />
          )}

          {/* Desktop concise contextual shortcuts (no full 5-item duplication of sidebar!) */}
          <Card className="hidden lg:block">
            <SectionTitle title="常用工作台" subtitle="高频教务操作直达" />
            <div className="divide-y divide-[var(--border-subtle)]">
              {[
                {
                  key: "selection" as RouteKey,
                  label: "选课与冲突预检",
                  desc: "按空闲时段筛课，自动预检冲突",
                  icon: IconSelection,
                },
                {
                  key: "progress" as RouteKey,
                  label: "学分与培养方案",
                  desc: "查看模块修读进度与计划内学分",
                  icon: IconProgress,
                },
                {
                  key: "exams" as RouteKey,
                  label: "考试时间与座次",
                  desc: "快速核对考场楼栋与座位号",
                  icon: IconExam,
                },
              ].map((entry) => {
                const Icon = entry.icon;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => onNavigate(entry.key)}
                    className="group flex w-full items-center gap-3 py-3 text-left first:pt-0 last:pb-0"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand-ink)]">
                      <Icon size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13.5px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand-ink)]">
                        {entry.label}
                      </span>
                      <span className="mt-0.5 block text-xs leading-snug text-[var(--text-muted)]">
                        {entry.desc}
                      </span>
                    </span>
                    <IconChevronRight
                      size={15}
                      className="shrink-0 text-[var(--text-muted)] transition-[transform] duration-150 group-hover:translate-x-0.5"
                    />
                  </button>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
