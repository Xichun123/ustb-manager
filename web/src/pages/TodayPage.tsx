import { Fragment, useEffect, useState } from "react";
import type { ScheduleCourse, TodaySnapshot } from "../lib/transport";
import { activeTermFor, currentSchedule, refreshToday } from "../lib/today";
import { Badge, Card, EmptyState, ErrorBanner, SectionTitle } from "../components/UI";
import {
  IconCampus,
  IconChevronRight,
  IconClock,
  IconNotice,
  IconRefresh,
  IconServiceCalendar,
  IconServiceExam,
  IconServiceNotice,
  IconServiceProgress,
  IconServiceSelection,
  IconWifiOff,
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

function clockMinutes(clock?: string) {
  const parts = /^(\d{1,2}):(\d{2})/.exec(clock ?? "");
  return parts ? Number(parts[1]) * 60 + Number(parts[2]) : undefined;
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
  const [now, setNow] = useState(() => new Date());
  const today = now.toDateString();

  useEffect(() => {
    const tick = () => {
      const nextTime = new Date();
      if (nextTime.toDateString() !== today) setData({});
      setNow(nextTime);
    };
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [today]);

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
  }, [attempt, onSessionExpired, today]);

  const load = () => setAttempt((n) => n + 1);
  const { academic: ctx, summary, notices } = data;
  const activeTerm = activeTermFor(ctx);
  const schedule = currentSchedule(data);
  const cached = ctx?.offline || schedule?.offline || summary?.offline || notices?.offline;
  const weekday = now.getDay() || 7;
  const minute = now.getHours() * 60 + now.getMinutes();
  const date = `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAY_NAMES[weekday]}`;
  const courses = (schedule?.items ?? [])
    .filter((c) => c.weekday >= weekday && c.weekday <= 7 && c.startPeriod > 0)
    .sort((a, b) => a.weekday - b.weekday || a.startPeriod - b.startPeriod);
  const todayCourses = courses.filter((c) => c.weekday === weekday);
  const periods = new Map(schedule?.periods?.map((p) => [p.number, p]));
  function timing(course: ScheduleCourse) {
    const start = periods.get(course.startPeriod)?.start;
    const end = periods.get(course.endPeriod)?.end;
    const from = clockMinutes(start);
    const to = clockMinutes(end);
    const sameDay = course.weekday === weekday;
    const finished = sameDay && to !== undefined && to <= minute;
    const ongoing = sameDay && from !== undefined && from <= minute && to !== undefined && !finished;
    const remaining = sameDay && from !== undefined && from > minute ? from - minute : 0;
    return { start, end, finished, ongoing, remaining };
  }
  const next = courses.find((c) => !timing(c).finished);
  const time = next && timing(next);
  const clock = now.toTimeString().slice(0, 5);
  const greeting = now.getHours() < 6 ? "早安" : now.getHours() < 12 ? "上午好" : now.getHours() < 18 ? "下午好" : "晚上好";
  const startsAfterNow = todayCourses.findIndex((course) => timing(course).remaining > 0);
  const marker = (
    <li className="flex items-center gap-3 py-1 text-xs font-semibold tabular-nums text-[var(--brand-ink)] md:text-[var(--warn-text)]">
      <time className="w-12 shrink-0" aria-label={`当前时间 ${clock}`}>{clock}</time>
      <span className="relative h-px flex-1 bg-current before:absolute before:-top-0.5 before:size-[5px] before:rounded-full before:bg-current" />
    </li>
  );
  const quickEntries: {
    key: RouteKey;
    label: string;
    icon: typeof IconServiceExam;
  }[] = [
    { key: "exams", label: "考试安排", icon: IconServiceExam },
    { key: "selection", label: "选课中心", icon: IconServiceSelection },
    { key: "calendar", label: "月度校历", icon: IconServiceCalendar },
    { key: "progress", label: "培养方案", icon: IconServiceProgress },
    { key: "notices", label: "通知公告", icon: IconServiceNotice },
  ];

  return (
    <div className="space-y-5">
      <header className="md:border-b md:border-[var(--border-strong)] md:pb-5">
        <div className="mb-4 flex items-center justify-between md:hidden">
          <div className="flex items-center gap-2 text-base font-semibold">
            <IconCampus size={22} className="text-[var(--brand-ink)]" />
            北科教务
          </div>
          <button
            type="button"
            aria-label="查看通知"
            onClick={() => onNavigate("notices")}
            className="grid size-10 place-items-center"
          >
            <IconNotice size={22} />
          </button>
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[22px] md:text-2xl font-semibold leading-snug tracking-tight">
              <span className="hidden md:inline">{studentName ? `${greeting}，${studentName}` : "今日概览"}</span>
              <span className="md:hidden">
                {now.getFullYear()}年{date}
              </span>
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--text-secondary)]">
              <span className="hidden md:inline">{date} ·</span>
              {!!ctx?.week && <span>第 {ctx.week} 周</span>}
              <time className="hidden tabular-nums md:inline">· {clock}</time>
              <span className="md:hidden">{activeTerm?.label || (loading ? "正在同步学期" : "暂时无法获取学期")}</span>
              {ctx?.isSummerSemester && <Badge tone="amber">夏季学期</Badge>}
              {ctx && !ctx.isInTeachingWeek && <Badge>非教学周</Badge>}
            </div>
          </div>
          <img alt="" src="/campus-mark.svg" className="w-16 dark:brightness-150 md:hidden" />
          <img alt="" src="/campus-hall.svg" className="ml-auto hidden w-44 opacity-90 md:block dark:brightness-150" />
        </div>
      </header>

      {cached && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--warn-border)] bg-[var(--warn-soft)] px-3.5 py-2.5 text-[13px] text-[var(--warn-text)]"
        >
          <div className="flex min-w-0 items-center gap-2">
            <IconWifiOff size={15} className="shrink-0" />
            <span>
              {loading ? "已显示离线缓存数据，正在更新…" : "当前显示离线缓存内容，部分数据未能更新。"}
            </span>
          </div>
          {!loading && (
            <button
              type="button"
              onClick={load}
              className="min-h-8 shrink-0 rounded-lg border border-[var(--warn-border)] bg-[var(--bg-surface)]/80 px-2.5 text-xs font-medium text-[var(--warn-text)] transition-[background-color] duration-150 hover:bg-[var(--bg-surface)]"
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

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.43fr)_minmax(19rem,1fr)]">
        <div className="min-w-0 space-y-5">
          {next && time && (
            <button
              type="button"
              onClick={() => onNavigate("schedule")}
              className="block w-full space-y-2 rounded-xl bg-[var(--brand-soft)] px-4 py-4 text-left md:space-y-3 md:border md:border-[var(--border-strong)] md:bg-[var(--bg-surface)] md:p-6 md:hover:border-[var(--brand-soft-border)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-1 text-[13px]">
                <span className="font-semibold text-[var(--brand-ink)] md:rounded-full md:bg-[var(--warn-soft)] md:px-2.5 md:py-1 md:text-xs md:text-[var(--warn-text)]">
                  <span className="hidden md:inline">● {clock} · </span>
                  {time.ongoing ? "上课中" : "下一节"}
                  {next.weekday !== weekday
                    ? ` · ${WEEKDAY_NAMES[next.weekday]}`
                    : time.remaining > 0 && time.remaining <= 90
                      ? ` · ${time.remaining} 分钟后`
                      : ""}
                </span>
                <span className="hidden font-semibold text-[var(--brand-ink)] md:inline">查看周课表 →</span>
                <span className="md:hidden">
                  第{" "}
                  {next.startPeriod === next.endPeriod
                    ? next.startPeriod
                    : `${next.startPeriod}–${next.endPeriod}`}{" "}
                  节
                </span>
              </div>
              <div className="text-lg font-semibold md:text-xl">{next.courseName}</div>
              <div className="flex items-start gap-1.5 text-[13px] text-[var(--text-secondary)]">
                <IconClock size={15} className="mt-0.5 shrink-0 md:hidden" />
                {[
                  time.start && time.end ? `${time.start}–${time.end}` : "",
                  next.location || "地点待定",
                  next.teacher,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </button>
          )}

          <nav
            aria-label="教务快捷入口"
            className="grid grid-cols-5 border-b border-[var(--border-subtle)] pb-4 lg:hidden"
          >
            {quickEntries.map(({ key, label, icon: Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => onNavigate(key)}
                className="flex min-h-16 flex-col items-center justify-center gap-2 text-xs font-medium"
              >
                <Icon size={24} />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <Card className="max-md:border-0! max-md:bg-transparent! max-md:p-0! md:border-[var(--border-strong)]! md:p-6!">
            <SectionTitle
              title={`今日课程${todayCourses.length ? `（${todayCourses.length} 门）` : ""}`}
              action={
                <>
                  <span className="hidden text-[13px] text-[var(--text-secondary)] md:block">{date.split(" ")[0]}</span>
                  <button type="button" onClick={() => onNavigate("schedule")} className="min-h-9 text-sm font-medium text-[var(--brand-ink)] md:hidden">
                    周课表
                  </button>
                </>
              }
            />
            {ctx && !ctx.isInTeachingWeek ? (
              <EmptyState compact title="当前不在教学周内" detail="可在完整课表中切换其他学期和教学周" />
            ) : !schedule ? (
              loading ? (
                <div role="status" className="py-7 text-center text-sm text-[var(--text-muted)]">
                  正在加载课表…
                </div>
              ) : (
                <EmptyState compact title="暂时无法确认今日课程" detail="请稍后刷新，或打开完整课表查看" />
              )
            ) : todayCourses.length === 0 ? (
              <p className="py-4 text-sm text-[var(--text-secondary)]">
                {schedule.offline ? "上次保存的课表中，今天没有排课" : "今天没有排课"}
              </p>
            ) : (
              <ul className="space-y-2.5 md:space-y-3.5">
                {todayCourses.map((course, index) => {
                  const slot = timing(course);
                  const highlighted = course === next || slot.ongoing;
                  return (
                    <Fragment key={`${course.courseId}-${index}`}>
                      {index === startsAfterNow && marker}
                      <li className="flex items-start gap-3 text-sm">
                        <time className="w-12 shrink-0 pt-2 tabular-nums md:pt-4">
                          {slot.start || `第${course.startPeriod}节`}
                          <span className="block text-[var(--text-muted)] md:hidden">{slot.end}</span>
                        </time>
                        <div className={`min-w-0 flex-1 py-2 md:rounded-lg md:border md:border-[var(--border-strong)] md:p-4 ${highlighted ? "md:bg-[var(--brand-soft)]/50" : ""}`}>
                          <div className="flex items-start justify-between gap-2">
                            <strong className="break-words text-[15px] font-semibold">{course.courseName}</strong>
                            <span className={`shrink-0 text-[13px] tabular-nums ${highlighted ? "font-semibold text-[var(--brand-ink)]" : "text-[var(--text-secondary)]"}`}>
                              <span className="md:hidden">{slot.finished ? "已上" : slot.ongoing ? "上课中" : highlighted ? "待上" : ""}</span>
                              <span className="hidden md:inline">{slot.start && slot.end ? `${slot.start}–${slot.end}` : `第${course.startPeriod}节`}</span>
                            </span>
                          </div>
                          <div className="mt-1 text-[13px] text-[var(--text-secondary)]">
                            {[course.location || "地点待定", course.teacher].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                      </li>
                    </Fragment>
                  );
                })}
                {startsAfterNow === -1 && marker}
              </ul>
            )}
          </Card>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-2 text-[13px] text-[var(--text-secondary)]">
            {summary && (
              <button type="button" onClick={() => onNavigate("grades")} className="flex min-h-10 items-center gap-3 tabular-nums hover:text-[var(--brand-ink)]">
                <span>已获学分</span><strong>{summary.earnedCredits.toFixed(1)}</strong>
                <span>已通过课程</span><strong>{summary.passedCourses} 门</strong>
              </button>
            )}
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="inline-flex min-h-10 items-center gap-1.5 text-[13px] text-[var(--brand-ink)]"
            >
              <IconRefresh size={15} className={loading ? "motion-safe:animate-spin" : ""} />
              {loading ? "更新中" : "刷新"}
            </button>
          </div>
        </div>

        <div className="min-w-0 space-y-5">
          <Card className="hidden lg:block lg:border-[var(--border-strong)]! lg:p-6!">
            <SectionTitle title="教务服务" />
            <div>
              {quickEntries.map((entry) => {
                const Icon = entry.icon;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => onNavigate(entry.key)}
                    className="group flex w-full items-center gap-3 rounded-lg py-2 text-left hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[var(--brand-soft)] text-[var(--brand-ink)]">
                      <Icon size={20} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-[var(--text-primary)] group-hover:text-[var(--brand-ink)]">
                        {entry.label}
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
          {/* Latest Notices */}
          {notices && notices.items?.length > 0 && (
            <Card className="max-md:border-0! max-md:bg-transparent! max-md:p-0! md:border-[var(--border-strong)]! md:p-6!">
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
                      className="group flex w-full items-start justify-between gap-3 py-3 text-left"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-sm font-medium leading-snug text-[var(--text-primary)] transition-[color] duration-150 group-hover:text-[var(--brand-ink)]">
                          {n.title}
                        </div>
                      </div>
                      <time className="shrink-0 text-[13px] tabular-nums text-[var(--text-secondary)]">
                        {n.sentAt?.match(/^\d{4}-(\d{2}-\d{2})/)?.[1] ?? n.sentAt}
                      </time>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
