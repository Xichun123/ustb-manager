import { Fragment, useEffect, useState } from "react";
import {
  ArrowRight,
  Bell,
  BookOpen,
  Check,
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
import { services, type RouteKey } from "../lib/navigation";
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
    <li className="flex items-center gap-3 py-1 text-xs font-semibold text-[var(--warn-text)]">
      <time className="w-12 shrink-0" aria-label={`当前时间 ${clock}`}>
        {clock}
      </time>
      <span className="relative h-px flex-1 bg-current before:absolute before:-top-0.5 before:size-[5px] before:rounded-full before:bg-current" />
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
    <div className="mx-auto max-w-[60rem] space-y-3 md:space-y-4">
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1>{studentName ? `${greeting}，${studentName}` : "今日概览"}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground sm:text-sm">
            <span>{date}</span>
            {!!ctx?.week && (
              <>
                <span aria-hidden="true">·</span>
                <span>第 {ctx.week} 周</span>
              </>
            )}
            <time className="hidden md:inline">· {clock}</time>
            {activeTerm?.label && <span className="hidden lg:inline">· {activeTerm.label}</span>}
            {ctx?.isSummerSemester && <Badge tone="amber">夏季学期</Badge>}
            {ctx && !ctx.isInTeachingWeek && <Badge>非教学周</Badge>}
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button
            size="icon"
            variant="outline"
            aria-label="刷新"
            title={syncedAt ? `刷新（上次同步 ${syncedAt}）` : "刷新"}
            disabled={loading}
            onClick={load}
          >
            <RefreshCw size={17} className={loading ? "motion-safe:animate-spin" : ""} />
          </Button>
          <Button
            size="icon"
            variant="outline"
            aria-label="查看通知"
            title="查看通知"
            onClick={() => onNavigate("notices")}
          >
            <Bell size={18} />
          </Button>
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

      <div className="flex flex-col gap-3 md:gap-4">
        <button
          type="button"
          className="campus-feature group relative flex w-full min-w-0 flex-col items-start justify-center overflow-hidden rounded-2xl p-4 text-left shadow-card sm:px-6 md:py-5"
          onClick={() => (next ? setCourseDetail(next) : onNavigate("schedule"))}
        >
          <img
            src="/campus-autumn.webp"
            alt=""
            width={1200}
            height={462}
            decoding="async"
            fetchPriority="high"
            className="absolute inset-y-0 right-0 h-full object-cover transition-transform duration-200 group-hover:scale-[1.025]"
          />
          {next && time ? (
            <span className="campus-copy relative flex flex-col items-start gap-1.5">
              <span className="flex w-max max-w-[115%] items-center gap-1.5 text-xs font-semibold text-balance text-secondary-foreground sm:text-sm">
                <Clock3 size={16} /> {upcomingLabel()}
              </span>
              <strong className="line-clamp-3 text-xl leading-tight tracking-tight sm:line-clamp-2 sm:text-[1.75rem]">
                {next.courseName}
              </strong>
              <span className="flex flex-wrap items-center gap-x-2 text-xs font-semibold sm:text-sm">
                {time.start && time.end && (
                  <span className="whitespace-nowrap">
                    {time.start}–{time.end}
                  </span>
                )}
                <span className="whitespace-nowrap">{periodLabel(next)}</span>
              </span>
              <span className="flex max-w-full items-start gap-1.5 text-xs text-[var(--text-secondary)] sm:text-sm">
                <MapPin size={15} className="mt-0.5 shrink-0" />
                <span className="flex min-w-0 flex-wrap gap-x-2">
                  <strong className="min-w-0 font-semibold">{next.location || "地点待定"}</strong>
                  {next.teacher && <span className="truncate">{next.teacher}</span>}
                </span>
              </span>
              {time.ongoing && time.duration > 0 && (
                <span
                  aria-hidden="true"
                  className="mt-1 block h-1 w-full max-w-[14rem] overflow-hidden rounded-full bg-[var(--brand-soft-border)]/70"
                >
                  <span
                    className="block h-full rounded-full bg-[var(--brand)] motion-safe:transition-[width] motion-safe:duration-200"
                    style={{ width: `${time.progress}%` }}
                  />
                </span>
              )}
            </span>
          ) : (
            <span className="campus-copy relative space-y-3">
              <strong role="status" className="block text-xl leading-snug sm:text-2xl">
                {scheduleStatus()}
              </strong>
              <span className="flex items-center gap-1.5 text-sm font-semibold text-secondary-foreground">
                查看周课表 <ArrowRight size={16} />
              </span>
            </span>
          )}
        </button>

        <Card className="py-3 sm:py-4">
          <SectionTitle
            title={day === weekday ? "今日课程" : `${WEEKDAYS[day - 1]}课程`}
            action={
              <div className="flex min-h-9 items-center gap-2">
                {day !== weekday && (
                  <Button variant="secondary" size="sm" onClick={() => setSelectedDay(undefined)}>
                    回到今天
                  </Button>
                )}
                {next && (
                  <Button
                    variant="link"
                    size="sm"
                    className="px-0"
                    onClick={() => onNavigate("schedule")}
                  >
                    周课表 <ArrowRight size={15} />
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
                  className="mt-4 border-t pt-5 text-center text-sm text-muted-foreground"
                  role="status"
                >
                  {day === weekday && !next
                    ? `本周共 ${courses.length} 条排课`
                    : `${day === weekday ? "今天" : WEEKDAYS[day - 1]}暂无定时排课`}
                </div>
              ) : (
                <ul className="mt-3 border-t pt-1">
                  {dayCourses.map((course, index) => {
                    const slot = timing(course);
                    const highlighted = course === next || slot.ongoing;
                    return (
                      <Fragment key={`${course.courseId}-${index}`}>
                        {timeline.showMarker && timeline.beforeIndex === index && marker}
                        <li>
                          <button
                            type="button"
                            data-course={courseTone(course)}
                            data-ongoing={slot.ongoing || undefined}
                            onClick={() => setCourseDetail(course)}
                            className={cn(
                              "-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-xl px-1.5 py-2 text-left hover:bg-muted sm:gap-3 sm:pr-2",
                              slot.ongoing && "bg-[var(--brand-soft)]/55 hover:bg-[var(--brand-soft)]/80"
                            )}
                          >
                            <span className="w-12 shrink-0 text-xs text-muted-foreground">
                              <strong className="block text-sm font-semibold text-foreground">
                                {slot.start || `第${course.startPeriod}节`}
                              </strong>
                              {slot.end}
                            </span>
                            <span className="hidden size-10 shrink-0 place-items-center rounded-xl bg-[var(--course-bg)] text-[var(--course-ink)] sm:grid">
                              {slot.finished ? <Check size={18} /> : <BookOpen size={18} />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block md:grid md:grid-cols-2 md:items-center md:gap-4">
                                <strong
                                  className={cn(
                                    "block text-sm font-semibold sm:text-base",
                                    highlighted && "text-secondary-foreground"
                                  )}
                                >
                                  {course.courseName}
                                </strong>
                                <span className="mt-1 block text-xs text-muted-foreground md:mt-0 md:text-sm">
                                  {[course.location || "地点待定", course.teacher]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              </span>
                              {slot.ongoing && slot.duration > 0 && (
                                <span className="mt-1.5 flex items-center gap-2">
                                  <span
                                    aria-hidden="true"
                                    className="block h-1 flex-1 max-w-[12rem] overflow-hidden rounded-full bg-[var(--bg-track)]"
                                  >
                                    <span
                                      className="block h-full rounded-full bg-[var(--brand)] motion-safe:transition-[width] motion-safe:duration-200"
                                      style={{ width: `${slot.progress}%` }}
                                    />
                                  </span>
                                  <span className="shrink-0 text-xs font-medium text-secondary-foreground tabular-nums">
                                    剩 {slot.untilEnd} 分钟
                                  </span>
                                </span>
                              )}
                            </span>
                            <span
                              className={cn(
                                "shrink-0 text-xs text-muted-foreground md:w-20 md:text-right",
                                highlighted && "font-semibold text-secondary-foreground"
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
                              className="hidden shrink-0 text-muted-foreground sm:block"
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

        <div className="-mt-1 flex items-center justify-between gap-4 px-1 text-sm text-muted-foreground md:-mt-2">
          {notice ? (
            <button
              type="button"
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-md text-left hover:text-secondary-foreground"
              onClick={() => setNoticeDetail(notice)}
            >
              <Megaphone size={17} className="shrink-0" />
              <span className="sr-only">教务通知</span>
              <span className="line-clamp-2 sm:line-clamp-1">{notice.title}</span>
            </button>
          ) : (
            <span role="status">
              {loading ? "正在读取通知…" : notices ? "暂无教务通知" : "暂时无法获取通知"}
            </span>
          )}
          <Button
            variant="ghost"
            className="min-h-11 gap-1 px-0 hover:bg-transparent hover:text-secondary-foreground"
            onClick={() => onNavigate("progress")}
          >
            学分明细 <ChevronRight size={15} />
          </Button>
        </div>

        <nav aria-label="教务快捷入口" className="service-shortcuts -mx-2 grid grid-cols-5 md:hidden">
          {services.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => onNavigate(key)}
              className="group flex min-w-0 flex-col items-center justify-center gap-2 rounded-xl py-2 text-xs font-medium hover:bg-muted"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-secondary text-secondary-foreground transition-transform group-hover:-translate-y-0.5">
                <Icon size={21} />
              </span>
              {label}
            </button>
          ))}
        </nav>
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
