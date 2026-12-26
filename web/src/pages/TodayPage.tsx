import { Fragment, useEffect, useState } from "react";
import { Tooltip } from "@mantine/core";
import {
  ArrowRight,
  Bell,
  ChevronRight,
  Clock3,
  MapPin,
  Megaphone,
  RefreshCw,
} from "lucide-react";
import type { NoticePage, ScheduleCourse, TodaySnapshot } from "../lib/transport";
import {
  activeTermFor,
  currentSchedule,
  refreshToday,
  timelineMarkerPosition,
} from "../lib/today";
import type { RouteKey } from "../lib/navigation";
import { useClock } from "../lib/useClock";
import {
  WEEKDAYS,
  courseTiming,
  courseTone,
  currentWeekDates,
  filterScheduledCourses,
  periodLabel,
} from "../lib/schedule";
import { cn } from "../lib/utils";
import {
  Badge,
  Card,
  EmptyState,
  ErrorBanner,
  ProgressBar,
  SectionTitle,
  SkeletonList,
} from "../components/UI";
import { OfflineBanner } from "../components/OfflineBanner";
import { Button } from "../components/ui/button";
import { WeekStrip } from "../components/WeekStrip";
import { NoticeDetails } from "./NoticeDetails";
import { ScheduleDetails } from "./schedule/ScheduleDetails";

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
  const [selectedDay, setSelectedDay] = useState<number>();
  const [courseDetail, setCourseDetail] = useState<ScheduleCourse>();
  const [noticeDetail, setNoticeDetail] = useState<NoticePage["items"][number]>();
  const [syncedAt, setSyncedAt] = useState<string>();
  const now = useClock(true);
  const today = now.toDateString();

  useEffect(() => {
    setData({});
    setSelectedDay(undefined);
    setCourseDetail(undefined);
    setSyncedAt(undefined);
  }, [today]);

  useEffect(() => {
    setLoading(true);
    setIncomplete(false);
    return refreshToday({
      update: setData,
      done: (partial) => {
        setIncomplete(partial);
        setLoading(false);
        if (!partial) {
          setSyncedAt(new Date().toTimeString().slice(0, 5));
        }
      },
      expired: onSessionExpired,
    });
  }, [attempt, onSessionExpired, today]);

  const load = () => setAttempt((n) => n + 1);
  const { academic: ctx, notices } = data;
  const notice = notices?.items?.[0];
  const activeTerm = activeTermFor(ctx);
  const schedule = currentSchedule(data);
  const cached = Boolean(ctx?.offline || schedule?.offline || notices?.offline);
  const weekday = now.getDay() || 7;
  const date = `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS[weekday - 1]}`;
  const courses = filterScheduledCourses(schedule?.items ?? []).sort(
    (a, b) => a.weekday - b.weekday || a.startPeriod - b.startPeriod
  );
  const day = selectedDay ?? weekday;
  const dayCourses = courses.filter((course) => course.weekday === day);
  const periods = schedule?.periods ?? [];
  const timing = (course: ScheduleCourse) => courseTiming(course, periods, now);
  const next = courses.find((course) => course.weekday >= weekday && !timing(course).finished);
  const time = next && timing(next);
  const clock = now.toTimeString().slice(0, 5);
  const greeting =
    now.getHours() < 6
      ? "早安"
      : now.getHours() < 12
        ? "上午好"
        : now.getHours() < 18
          ? "下午好"
          : "晚上好";

  const timeline = timelineMarkerPosition(dayCourses, periods, now, day === weekday);
  const marker = timeline.showMarker && (
    <li className="flex items-center gap-3 py-1.5 text-xs font-semibold text-[var(--warn-text)]">
      <time className="w-12 shrink-0 tabular-nums" aria-label={`当前时间 ${clock}`}>
        {clock}
      </time>
      <span className="relative h-px flex-1 bg-current before:absolute before:-top-[2.5px] before:size-1.5 before:rounded-full before:bg-current" />
    </li>
  );

  function upcomingLabel() {
    if (!next || !time) return;
    if (time.ongoing) return `上课中 · ${time.untilEnd} 分钟后下课`;
    if (next.weekday !== weekday) return `下一节 · ${WEEKDAYS[next.weekday - 1]}`;
    if (time.remaining > 0 && time.remaining <= 90) return `下一节 · ${time.remaining} 分钟后`;
    return "下一节";
  }

  function scheduleStatus() {
    if (ctx && !ctx.isInTeachingWeek) return "当前不在教学周内";
    if (!schedule) return loading ? "正在同步课表…" : "暂时无法确认今日课程";
    if (courses.some((course) => course.weekday === weekday)) return "今天的课程已结束";
    return schedule.offline ? "上次保存的课表中，今天没有排课" : "今天没有排课";
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1>{studentName ? `${greeting}，${studentName}` : "今日概览"}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--text-muted)]">
            <span>{date}</span>
            {!!ctx?.week && (
              <>
                <span aria-hidden="true">·</span>
                <span>第 {ctx.week} 周</span>
              </>
            )}
            <time className="hidden tabular-nums md:inline">· {clock}</time>
            {activeTerm?.label && <span className="hidden lg:inline">· {activeTerm.label}</span>}
            {ctx?.isSummerSemester && <Badge tone="amber">夏季学期</Badge>}
            {ctx && !ctx.isInTeachingWeek && <Badge>非教学周</Badge>}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Tooltip label={syncedAt ? `刷新（上次同步 ${syncedAt}）` : "刷新"}>
            <Button
              size="icon"
              variant="outline"
              aria-label="刷新"
              disabled={loading}
              onClick={load}
            >
              <RefreshCw size={16} className={loading ? "motion-safe:animate-spin" : ""} />
            </Button>
          </Tooltip>
          <Tooltip label="查看通知">
            <Button
              size="icon"
              variant="outline"
              aria-label="查看通知"
              onClick={() => onNavigate("notices")}
            >
              <Bell size={16} />
            </Button>
          </Tooltip>
        </div>
      </header>

      {cached && (
        <OfflineBanner
          loading={loading}
          message={
            loading
              ? "已显示离线缓存数据，正在更新…"
              : "当前显示离线缓存内容，部分数据未能更新。"
          }
          onRetry={load}
        />
      )}
      {!loading && incomplete && !cached && (
        <ErrorBanner
          message={ctx ? "部分教务数据暂时无法更新。" : "学期同步失败，请检查网络后重试。"}
          onRetry={load}
        />
      )}

      {/* Luminous pure-white Apple focus card (inset left capsule bar & Mantine Progress) */}
      <button
        type="button"
        onClick={() => (next ? setCourseDetail(next) : onNavigate("schedule"))}
        className="apple-surface group relative flex w-full min-w-0 flex-col items-start overflow-hidden py-5 pr-5 pl-7 text-left transition-all duration-150 hover:border-[var(--brand-soft-border)] sm:py-6 sm:pr-7 sm:pl-9"
      >
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-y-4 left-3 w-[3.5px] rounded-full transition-colors sm:inset-y-5 sm:left-4",
            time?.ongoing
              ? "bg-[var(--brand)]"
              : "bg-[var(--border-strong)] group-hover:bg-[var(--brand)]"
          )}
        />
        {time?.ongoing && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 size-64 rounded-full bg-[var(--brand)]/[0.06] blur-3xl dark:bg-[var(--brand)]/[0.11]"
          />
        )}

        {next && time ? (
          <span className="relative flex w-full flex-col gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--brand-ink)] sm:text-[13px]">
              {time.ongoing ? (
                <span className="size-2 rounded-full bg-[var(--brand)]" aria-hidden="true" />
              ) : (
                <Clock3 size={14} className="shrink-0" />
              )}
              <span>{upcomingLabel()}</span>
            </span>

            <span className="flex items-start justify-between gap-4">
              <strong className="line-clamp-2 text-[22px] font-bold leading-snug tracking-[-0.025em] text-[var(--text-primary)] sm:text-[26px]">
                {next.courseName}
              </strong>
              <ChevronRight
                size={18}
                className="mt-1.5 shrink-0 text-[var(--text-muted)] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[var(--brand-ink)]"
              />
            </span>

            <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[var(--text-secondary)] sm:text-sm">
              <span className="inline-flex items-center gap-2">
                {time.start && time.end && (
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    {time.start}–{time.end}
                  </span>
                )}
                <span className="tabular-nums">{periodLabel(next)}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin size={14} className="shrink-0 text-[var(--text-muted)]" />
                <strong className="font-medium text-[var(--text-primary)]">
                  {next.location || "地点待定"}
                </strong>
                {next.teacher && (
                  <>
                    <span aria-hidden="true" className="text-[var(--text-muted)]">
                      ·
                    </span>
                    <span>{next.teacher}</span>
                  </>
                )}
              </span>
            </span>

            {time.ongoing && time.duration > 0 && (
              <span className="mt-1.5 block w-full max-w-md">
                <ProgressBar
                  value={time.progress}
                  max={100}
                  tone="brand"
                  size="sm"
                  label="当前课程进度"
                />
              </span>
            )}
          </span>
        ) : (
          <span className="relative flex w-full items-center justify-between gap-4 py-1">
            <span className="space-y-1">
              <strong
                role="status"
                className="block text-xl font-bold tracking-[-0.02em] text-[var(--text-primary)] sm:text-2xl"
              >
                {scheduleStatus()}
              </strong>
              <span className="block text-xs text-[var(--text-muted)] sm:text-sm">
                点击查看完整周课表安排
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-[var(--brand-ink)]">
              周课表 <ArrowRight size={15} />
            </span>
          </span>
        )}
      </button>

      {/* Clean Agenda Card */}
      <Card className="p-4 sm:p-6">
        <SectionTitle
          title={day === weekday ? "今日课程" : `${WEEKDAYS[day - 1]}课程`}
          action={
            <div className="flex items-center gap-2">
              {day !== weekday && (
                <Button variant="secondary" size="sm" onClick={() => setSelectedDay(undefined)}>
                  回到今天
                </Button>
              )}
              {next && (
                <Button variant="link" size="sm" onClick={() => onNavigate("schedule")}>
                  周课表 <ArrowRight size={14} />
                </Button>
              )}
            </div>
          }
        />

        {schedule ? (
          <>
            <WeekStrip
              day={day}
              onChange={setSelectedDay}
              dates={currentWeekDates(now)}
              items={courses}
            />

            {!dayCourses.length ? (
              <div
                className="mt-5 border-t border-[var(--border-subtle)] pt-7 pb-2 text-center text-sm text-[var(--text-muted)]"
                role="status"
              >
                {day === weekday && !next
                  ? `本周共 ${courses.length} 条排课`
                  : `${day === weekday ? "今天" : WEEKDAYS[day - 1]}暂无定时排课`}
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] pt-1">
                {dayCourses.map((course, index) => {
                  const slot = timing(course);
                  const highlighted = course === next || slot.ongoing;
                  return (
                    <Fragment key={`${course.courseId}-${index}`}>
                      {timeline.showMarker && timeline.beforeIndex === index && marker}
                      <li className="py-1 first:pt-2 last:pb-0">
                        <button
                          type="button"
                          data-course={courseTone(course)}
                          data-ongoing={slot.ongoing || undefined}
                          onClick={() => setCourseDetail(course)}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-2xl px-2.5 py-3 text-left transition-colors duration-150 sm:gap-4 sm:px-3.5",
                            slot.ongoing
                              ? "bg-[var(--brand-soft)]/70 hover:bg-[var(--brand-soft)]"
                              : "hover:bg-[var(--bg-subtle)]/80"
                          )}
                        >
                          <span className="w-12 shrink-0 text-xs text-[var(--text-muted)] tabular-nums">
                            <strong className="block text-[14px] font-semibold text-[var(--text-primary)]">
                              {slot.start || `第${course.startPeriod}节`}
                            </strong>
                            {slot.end}
                          </span>

                          <span
                            aria-hidden="true"
                            className="h-9 w-[3px] shrink-0 rounded-full"
                            style={{ backgroundColor: "var(--course-accent)" }}
                          />

                          <span className="min-w-0 flex-1">
                            <span className="block sm:flex sm:items-baseline sm:justify-between sm:gap-3">
                              <strong
                                className={cn(
                                  "block truncate text-[15px] font-semibold",
                                  highlighted
                                    ? "text-[var(--brand-ink)]"
                                    : slot.finished
                                      ? "text-[var(--text-secondary)]"
                                      : "text-[var(--text-primary)]"
                                )}
                              >
                                {course.courseName}
                              </strong>
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-[var(--text-muted)] sm:text-[13px]">
                              {[course.location || "地点待定", course.teacher]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>

                            {slot.ongoing && slot.duration > 0 && (
                              <span className="mt-2 flex items-center gap-2.5">
                                <span className="block max-w-[11rem] flex-1">
                                  <ProgressBar
                                    value={slot.progress}
                                    max={100}
                                    tone="brand"
                                    size="xs"
                                    label={`${course.courseName}进度`}
                                  />
                                </span>
                                <span className="shrink-0 text-xs font-semibold text-[var(--brand-ink)] tabular-nums">
                                  剩 {slot.untilEnd} 分钟
                                </span>
                              </span>
                            )}
                          </span>

                          <span
                            className={cn(
                              "shrink-0 text-xs tabular-nums",
                              highlighted
                                ? "font-semibold text-[var(--brand-ink)]"
                                : "text-[var(--text-muted)]"
                            )}
                          >
                            {slot.finished
                              ? "已上"
                              : slot.ongoing
                                ? "上课中"
                                : highlighted
                                  ? "下一节"
                                  : periodLabel(course)}
                          </span>

                          <ChevronRight
                            size={16}
                            className="hidden shrink-0 text-[var(--text-muted)] sm:block"
                          />
                        </button>
                      </li>
                    </Fragment>
                  );
                })}
                {timeline.showMarker && timeline.beforeIndex === dayCourses.length && marker}
              </ul>
            )}
          </>
        ) : loading ? (
          <SkeletonList rows={3} label="正在读取本周安排…" className="px-0 py-2" />
        ) : (
          <EmptyState compact title="可在周课表中切换学期或教学周" />
        )}
      </Card>

      {/* Quiet 1-line footer: latest notice + 学分明细 */}
      <div className="flex items-center justify-between gap-4 px-1 text-[13px] text-[var(--text-muted)]">
        {notice ? (
          <button
            type="button"
            className="flex min-h-10 min-w-0 items-center gap-2 rounded-xl px-1 text-left transition-colors hover:text-[var(--brand-ink)]"
            onClick={() => setNoticeDetail(notice)}
          >
            <Megaphone size={15} className="shrink-0 text-[var(--text-muted)]" />
            <span className="sr-only">教务通知</span>
            <span className="line-clamp-1">{notice.title}</span>
          </button>
        ) : (
          <span role="status" className="px-1">
            {loading ? "正在读取通知…" : notices ? "暂无教务通知" : "暂时无法获取通知"}
          </span>
        )}

        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 gap-1 px-2 text-[var(--text-secondary)] hover:text-[var(--brand-ink)]"
          onClick={() => onNavigate("progress")}
        >
          学分明细 <ChevronRight size={14} />
        </Button>
      </div>

      {courseDetail && schedule && (
        <ScheduleDetails
          courses={[courseDetail]}
          source="个人课表"
          day={WEEKDAYS[courseDetail.weekday - 1]}
          periods={schedule.periods ?? []}
          onClose={() => setCourseDetail(undefined)}
        />
      )}
      {noticeDetail && (
        <NoticeDetails
          modal
          active={noticeDetail}
          onClose={() => setNoticeDetail(undefined)}
          onSessionExpired={onSessionExpired}
        />
      )}
    </div>
  );
}
