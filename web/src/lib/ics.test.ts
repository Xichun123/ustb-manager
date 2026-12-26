import { describe, expect, it } from "vitest";
import {
  buildExamsICS,
  buildScheduleICS,
  escapeICSText,
  foldICSLine,
  resolveSemesterStartDate,
} from "./ics";
import type { ExamItem, ScheduleCourse } from "./transport";

function makeCourse(overrides: Partial<ScheduleCourse> = {}): ScheduleCourse {
  return {
    courseId: "c-1",
    courseCode: "CS301",
    courseName: "操作系统原理",
    teacher: "张明远",
    weekday: 2,
    startPeriod: 3,
    endPeriod: 4,
    weeks: [1, 2],
    weekText: "1-2周",
    location: "机电楼 304",
    campus: "学院路",
    ...overrides,
  };
}

describe("ICS escaping & folding", () => {
  it("escapes RFC 5545 reserved characters and normalizes line breaks", () => {
    expect(escapeICSText("算法,设计;分析\\进阶\r\n第二行\n第三行")).toBe(
      "算法\\,设计\\;分析\\\\进阶\\n第二行\\n第三行"
    );
  });

  it("folds long UTF-8 lines to <= 75 octets without splitting multi-byte characters", () => {
    const encoder = new TextEncoder();
    const longLine = `SUMMARY:${"北京科技大学本研一体教务系统课程表导出测试超长标题".repeat(3)}`;
    const folded = foldICSLine(longLine);
    const segments = folded.split("\r\n");
    expect(segments.length).toBeGreaterThan(1);
    for (const seg of segments) {
      expect(encoder.encode(seg).length).toBeLessThanOrEqual(75);
      expect(seg).not.toContain("\uFFFD");
    }
    // Unfolding (removing CRLF + leading space) restores the exact original string.
    expect(folded.replace(/\r\n /g, "")).toBe(longLine);
  });
});

describe("resolveSemesterStartDate", () => {
  it("derives week 1 Monday accurately across year boundaries", () => {
    // 2027-01-03 is Sunday of week 18 -> Monday of week 18 is 2026-12-28 -> week 1 Monday is 2026-08-31.
    expect(resolveSemesterStartDate(18, { "7": "2027-01-03" })).toBe("2026-08-31");
    // 2026-09-07 is Monday of week 1.
    expect(resolveSemesterStartDate(1, { "1": "2026-09-07" })).toBe("2026-09-07");
    expect(resolveSemesterStartDate(undefined, undefined, "2026-09-01")).toBe("2026-09-01");
    expect(resolveSemesterStartDate(0, { "1": "2026-09-07" })).toBeNull();
    expect(resolveSemesterStartDate(2, { "1": "2026-02-30" })).toBeNull();
  });
});

describe("buildScheduleICS", () => {
  const fixedNow = new Date(Date.UTC(2026, 8, 1, 0, 0, 0));

  it("expands multi-week classes with Asia/Shanghai timezone, CRLF endings, and 15m VALARM", () => {
    const ics = buildScheduleICS(
      [
        makeCourse({ weeks: [1, 18], weekday: 5, startPeriod: 1, endPeriod: 2 }),
        // Invalid/unscheduled rows should be skipped cleanly.
        makeCourse({ courseId: "unsched", weekday: 0, startPeriod: 0, endPeriod: 0 }),
        makeCourse({ courseId: "no-weeks", weeks: [] }),
        makeCourse({ courseId: "bad-period", startPeriod: 99, endPeriod: 99 }),
      ],
      {
        termName: "2026-2027 学年秋季",
        termCode: "2026-2027-1",
        anchorWeek: 1,
        weekDates: { "1": "2026-08-31" },
        now: fixedNow,
      }
    );

    expect(ics).toContain("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n");
    expect(ics).toContain("TZID:Asia/Shanghai\r\n");
    expect(ics).toContain("END:VCALENDAR\r\n");
    // Unfold to assert full property values cleanly.
    const unfolded = ics.replace(/\r\n /g, "");
    const eventCount = (unfolded.match(/BEGIN:VEVENT/g) ?? []).length;
    expect(eventCount).toBe(2);
    // Week 1 Friday: 2026-08-31 + 4 days = 2026-09-04
    expect(unfolded).toContain("DTSTART;TZID=Asia/Shanghai:20260904T080000");
    expect(unfolded).toContain("DTEND;TZID=Asia/Shanghai:20260904T093500");
    // Week 18 Friday: 2026-08-31 + 17*7 + 4 = 123 days = 2027-01-01 (cross-year!)
    expect(unfolded).toContain("DTSTART;TZID=Asia/Shanghai:20270101T080000");
    expect(unfolded).toContain("LOCATION:学院路 机电楼 304");
    expect(unfolded).toContain("TRIGGER:-PT15M");
    expect(unfolded).toContain("DTSTAMP:20260901T000000Z");
  });

  it("returns empty string when anchor dates or valid events are missing", () => {
    expect(buildScheduleICS([makeCourse()], { termName: "测试" })).toBe("");
    expect(
      buildScheduleICS(
        [makeCourse({ weekday: 0, startPeriod: 0, endPeriod: 0 })],
        { anchorWeek: 1, weekDates: { "1": "2026-09-07" } }
      )
    ).toBe("");
  });
});

describe("buildExamsICS", () => {
  const fixedNow = new Date(Date.UTC(2026, 11, 20, 8, 0, 0));

  it("generates exam events with room, seat, and 1-day + 1-hour alarms", () => {
    const exams: ExamItem[] = [
      {
        id: "ex-1",
        term: "2026-2027-1",
        courseCode: "CS201",
        courseName: "数据结构与算法",
        examType: "期末考试",
        date: "2027-01-08",
        dateDisplay: "1月8日",
        time: "09:00–11:00",
        weekdayName: "周五",
        building: "教学楼",
        room: "教学楼 201",
        seatNumber: "18",
        college: "计算机学院",
        remark: "闭卷,带学生证",
      },
      {
        id: "ex-bad",
        term: "2026-2027-1",
        courseCode: "CS202",
        courseName: "待定考试",
        examType: "期末",
        date: "",
        dateDisplay: "待定",
        time: "待定",
        weekdayName: "",
        building: "",
        room: "",
        college: "",
      },
    ];

    const ics = buildExamsICS(exams, { termName: "2026-2027 学年秋季", now: fixedNow });
    const unfolded = ics.replace(/\r\n /g, "");
    expect((unfolded.match(/BEGIN:VEVENT/g) ?? []).length).toBe(1);
    expect(unfolded).toContain("SUMMARY:数据结构与算法（期末考试）");
    expect(unfolded).toContain("DTSTART;TZID=Asia/Shanghai:20270108T090000");
    expect(unfolded).toContain("DTEND;TZID=Asia/Shanghai:20270108T110000");
    expect(unfolded).toContain("LOCATION:教学楼 201（座位 18）");
    expect(unfolded).toContain("闭卷\\,带学生证");
    expect(unfolded).toContain("TRIGGER:-P1D");
    expect(unfolded).toContain("TRIGGER:-PT1H");
  });

  it("returns empty string when no exams have valid date and time range", () => {
    expect(buildExamsICS([])).toBe("");
  });
});
