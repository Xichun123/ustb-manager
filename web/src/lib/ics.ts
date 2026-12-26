import type { ExamItem, ScheduleCourse, SchedulePeriod } from "./transport";

const CRLF = "\r\n";
const TZID = "Asia/Shanghai";

export const DEFAULT_USTB_PERIODS: readonly SchedulePeriod[] = [
  { number: 1, start: "08:00", end: "08:45" },
  { number: 2, start: "08:50", end: "09:35" },
  { number: 3, start: "09:55", end: "10:40" },
  { number: 4, start: "10:50", end: "11:30" },
  { number: 5, start: "13:30", end: "14:15" },
  { number: 6, start: "14:20", end: "15:05" },
  { number: 7, start: "15:20", end: "16:05" },
  { number: 8, start: "16:10", end: "16:55" },
  { number: 9, start: "17:10", end: "17:55" },
  { number: 10, start: "18:00", end: "18:45" },
  { number: 11, start: "19:30", end: "20:15" },
  { number: 12, start: "20:20", end: "21:05" },
  { number: 13, start: "21:10", end: "21:55" },
];

export interface ScheduleICSOptions {
  termName?: string;
  termCode?: string;
  periods?: readonly SchedulePeriod[];
  anchorWeek?: number;
  weekDates?: Record<string, string>;
  semesterStartDate?: string;
  reminderMinutes?: number;
  now?: Date;
}

export interface ExamICSOptions {
  termName?: string;
  now?: Date;
}

interface YMD {
  year: number;
  month: number;
  day: number;
}

interface HM {
  hour: number;
  minute: number;
}

const utf8Encoder = new TextEncoder();

export function escapeICSText(value: string): string {
  return value
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\n/g, "\\n");
}

// RFC 5545 section 3.1: fold lines to at most 75 UTF-8 octets without splitting characters.
export function foldICSLine(line: string, maxOctets = 75): string {
  if (utf8Encoder.encode(line).length <= maxOctets) return line;
  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;
  let limit = maxOctets;

  for (const ch of line) {
    const chBytes = utf8Encoder.encode(ch).length;
    if (currentBytes + chBytes > limit && current.length > 0) {
      chunks.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
      limit = maxOctets;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current) chunks.push(current);
  return chunks.join(CRLF);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseYMD(raw?: string): YMD | null {
  if (!raw) return null;
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function addDays(base: YMD, deltaDays: number): YMD {
  const dt = new Date(Date.UTC(base.year, base.month - 1, base.day + deltaDays));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

function formatYMD(d: YMD): string {
  return `${d.year}-${pad2(d.month)}-${pad2(d.day)}`;
}

function parseHM(raw?: string): HM | null {
  if (!raw) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

function parseTimeRange(raw?: string): { start: HM; end: HM } | null {
  if (!raw) return null;
  const match = /(\d{1,2}:\d{2})\s*(?:-|–|—|~|至|到)\s*(\d{1,2}:\d{2})/.exec(raw.trim());
  if (!match) return null;
  const start = parseHM(match[1]);
  const end = parseHM(match[2]);
  if (!start || !end) return null;
  if (start.hour * 60 + start.minute >= end.hour * 60 + end.minute) return null;
  return { start, end };
}

function formatLocalDateTime(date: YMD, time: HM): string {
  return `${date.year}${pad2(date.month)}${pad2(date.day)}T${pad2(time.hour)}${pad2(time.minute)}00`;
}

function formatUTCStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

function stableHash(input: string): string {
  let h1 = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193) >>> 0;
  }
  return h1.toString(16).padStart(8, "0");
}

function formatExamPlace(building?: string, room?: string): string {
  const b = (building ?? "").trim();
  const r = (room ?? "").trim();
  if (b && r) {
    if (r.startsWith(b)) return `${b} ${r.slice(b.length).trim()}`.trim();
    return `${b} ${r}`;
  }
  return r || b;
}

function buildCalendarHeader(calendarName: string): string[] {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//USTB Manager//Academic Calendar//ZH",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeICSText(calendarName)}`,
    `X-WR-TIMEZONE:${TZID}`,
    "BEGIN:VTIMEZONE",
    `TZID:${TZID}`,
    "X-LIC-LOCATION:Asia/Shanghai",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0800",
    "TZOFFSETTO:+0800",
    "TZNAME:CST",
    "DTSTART:19700101T000000",
    "END:STANDARD",
    "END:VTIMEZONE",
  ];
}

function serializeLines(lines: string[]): string {
  return lines.map((line) => foldICSLine(line)).join(CRLF) + CRLF;
}

export function resolveSemesterStartDate(
  anchorWeek?: number,
  weekDates?: Record<string, string>,
  semesterStartDate?: string
): string | null {
  const explicit = parseYMD(semesterStartDate);
  if (explicit) return formatYMD(explicit);

  if (!anchorWeek || !Number.isInteger(anchorWeek) || anchorWeek < 1 || !weekDates) {
    return null;
  }

  for (let weekday = 1; weekday <= 7; weekday++) {
    const parsed = parseYMD(weekDates[String(weekday)]);
    if (parsed) {
      const anchorMonday = addDays(parsed, -(weekday - 1));
      const week1Monday = addDays(anchorMonday, -(anchorWeek - 1) * 7);
      return formatYMD(week1Monday);
    }
  }
  return null;
}

export function buildScheduleICS(
  courses: readonly ScheduleCourse[],
  options: ScheduleICSOptions
): string {
  const startDateStr = resolveSemesterStartDate(
    options.anchorWeek,
    options.weekDates,
    options.semesterStartDate
  );
  const week1Monday = parseYMD(startDateStr ?? undefined);
  if (!week1Monday || courses.length === 0) return "";

  const periodSource =
    options.periods !== undefined ? options.periods : DEFAULT_USTB_PERIODS;
  const periodMap = new Map<number, SchedulePeriod>();
  for (const period of periodSource) {
    periodMap.set(period.number, period);
  }

  const stamp = formatUTCStamp(options.now ?? new Date());
  const reminder = options.reminderMinutes ?? 15;
  const events: string[] = [];

  for (const course of courses) {
    const name = course.courseName?.trim();
    if (
      !name ||
      !Number.isInteger(course.weekday) ||
      course.weekday < 1 ||
      course.weekday > 7 ||
      !Number.isInteger(course.startPeriod) ||
      !Number.isInteger(course.endPeriod) ||
      course.startPeriod < 1 ||
      course.endPeriod < course.startPeriod
    ) {
      continue;
    }

    const startTime = parseHM(periodMap.get(course.startPeriod)?.start);
    const endTime = parseHM(periodMap.get(course.endPeriod)?.end);
    if (!startTime || !endTime) continue;

    const validWeeks = Array.from(
      new Set(
        (course.weeks ?? []).filter(
          (w) => Number.isInteger(w) && w >= 1 && w <= 30
        )
      )
    ).sort((a, b) => a - b);
    if (validWeeks.length === 0) continue;

    const location = [course.campus?.trim(), course.location?.trim()]
      .filter(Boolean)
      .join(" ");
    const periodLabel =
      course.startPeriod === course.endPeriod
        ? `第 ${course.startPeriod} 节`
        : `第 ${course.startPeriod}–${course.endPeriod} 节`;
    const descParts = [
      course.teacher?.trim() ? `教师：${course.teacher.trim()}` : "",
      `节次：${periodLabel}`,
      course.weekText?.trim() ? `周次：${course.weekText.trim()}` : "",
      course.courseCode?.trim() ? `课程代码：${course.courseCode.trim()}` : "",
    ].filter(Boolean);
    const description = descParts.join("\n");

    for (const week of validWeeks) {
      const eventDate = addDays(week1Monday, (week - 1) * 7 + (course.weekday - 1));
      const uidSeed = [
        options.termCode || options.termName || "term",
        course.courseId || course.courseCode || name,
        week,
        course.weekday,
        course.startPeriod,
        course.endPeriod,
      ].join("|");

      events.push(
        "BEGIN:VEVENT",
        `UID:ustb-course-${stableHash(uidSeed)}-w${week}d${course.weekday}p${course.startPeriod}@ustb-manager`,
        `DTSTAMP:${stamp}`,
        `DTSTART;TZID=${TZID}:${formatLocalDateTime(eventDate, startTime)}`,
        `DTEND;TZID=${TZID}:${formatLocalDateTime(eventDate, endTime)}`,
        `SUMMARY:${escapeICSText(name)}`
      );
      if (location) {
        events.push(`LOCATION:${escapeICSText(location)}`);
      }
      if (description) {
        events.push(`DESCRIPTION:${escapeICSText(description)}`);
      }
      if (reminder > 0) {
        events.push(
          "BEGIN:VALARM",
          "ACTION:DISPLAY",
          `TRIGGER:-PT${Math.round(reminder)}M`,
          `DESCRIPTION:${escapeICSText(`即将上课：${name}${location ? `（${location}）` : ""}`)}`,
          "END:VALARM"
        );
      }
      events.push("END:VEVENT");
    }
  }

  if (events.length === 0) return "";
  const calName = options.termName ? `北科课表 · ${options.termName}` : "北科教务课表";
  return serializeLines([...buildCalendarHeader(calName), ...events, "END:VCALENDAR"]);
}

export function buildExamsICS(
  exams: readonly ExamItem[],
  options: ExamICSOptions = {}
): string {
  if (exams.length === 0) return "";
  const stamp = formatUTCStamp(options.now ?? new Date());
  const events: string[] = [];

  for (const exam of exams) {
    const name = exam.courseName?.trim();
    const date = parseYMD(exam.date);
    const range = parseTimeRange(exam.time);
    if (!name || !date || !range) continue;

    const examType = exam.examType?.trim();
    const summary = examType ? `${name}（${examType}）` : `${name}（考试）`;
    const place = formatExamPlace(exam.building, exam.room);
    const seat = exam.seatNumber?.trim();
    const location = place
      ? seat
        ? `${place}（座位 ${seat}）`
        : place
      : seat
        ? `座位 ${seat}`
        : "";

    const descParts = [
      exam.courseCode?.trim() ? `课程代码：${exam.courseCode.trim()}` : "",
      examType ? `考试类型：${examType}` : "",
      place ? `考场：${place}` : "",
      seat ? `座位号：${seat}` : "",
      exam.college?.trim() ? `开课学院：${exam.college.trim()}` : "",
      exam.remark?.trim() ? `备注：${exam.remark.trim()}` : "",
    ].filter(Boolean);

    const uidSeed = [
      exam.id || exam.courseCode || name,
      exam.term || options.termName || "exam",
      exam.date,
      exam.time,
    ].join("|");

    events.push(
      "BEGIN:VEVENT",
      `UID:ustb-exam-${stableHash(uidSeed)}@ustb-manager`,
      `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${TZID}:${formatLocalDateTime(date, range.start)}`,
      `DTEND;TZID=${TZID}:${formatLocalDateTime(date, range.end)}`,
      `SUMMARY:${escapeICSText(summary)}`
    );
    if (location) {
      events.push(`LOCATION:${escapeICSText(location)}`);
    }
    if (descParts.length > 0) {
      events.push(`DESCRIPTION:${escapeICSText(descParts.join("\n"))}`);
    }
    events.push(
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-P1D",
      `DESCRIPTION:${escapeICSText(`明天考试：${name}${location ? `（${location}）` : ""}`)}`,
      "END:VALARM",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-PT1H",
      `DESCRIPTION:${escapeICSText(`1 小时后考试：${name}${location ? `（${location}）` : ""}`)}`,
      "END:VALARM",
      "END:VEVENT"
    );
  }

  if (events.length === 0) return "";
  const calName = options.termName ? `北科考试 · ${options.termName}` : "北科教务考试安排";
  return serializeLines([...buildCalendarHeader(calName), ...events, "END:VCALENDAR"]);
}

export function downloadICS(filename: string, content: string): boolean {
  if (!content || typeof document === "undefined" || typeof URL === "undefined") {
    return false;
  }
  const safeBase = filename.replace(/[<>:"/\\|?*]+/g, "-").trim() || "ustb-calendar";
  const finalName = safeBase.endsWith(".ics") ? safeBase : `${safeBase}.ics`;
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = finalName;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return true;
}
