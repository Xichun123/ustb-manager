import fs from "node:fs";
import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { installClipboardMock, loginFast } from "./helpers/auth";

test.describe("Web Academic Core Flows", () => {
  test("Today single-column view, ongoing timeline alignment, focus restore, offline snapshot recovery, QuickJump ⌘K & hash routing", async ({
    app,
    browser,
    screen,
  }) => {
    // Fix browser clock to Monday 08:30 (during Monday 08:00-09:35 操作系统原理) so ongoing timeline is deterministic
    await browser.clock.setFixedTime(new Date("2026-12-14T08:30:00"));
    await loginFast(app, browser, "/");

    // 1. Today single-column invariants & ongoing class timeline alignment (no misaligned time divider)
    await expect(screen.getByText("上午好，林知行")).toBeVisible({ timeout: 10_000 });
    await expect(screen.getByText("第 14 周")).toBeVisible();
    await expect(screen.getByText("上课中 · 65 分钟后下课")).toBeVisible();
    await expect(browser.locator('button[data-ongoing="true"]')).toBeVisible();
    await expect(screen.getByText("剩 65 分钟")).toBeVisible();
    await expect(browser.locator('time[aria-label^="当前时间"]')).toHaveCount(0);

    await expect(screen.getByRole("button", /关于开展2026年度本科教学评优的通知/)).toBeVisible();
    await expect(
      screen.getByText(/学业概览|已获学分|已通过课程|最新教务通知|本科教学工作常规通知/)
    ).toHaveCount(0);
    await expect(screen.getByText(/GPA|绩点|排名|教务暂未公布/)).toHaveCount(0);

    // Zero-sidebar top bar vs mobile bottom navigation alternation (and single sub-nav entry)
    const bottomNav = screen.getByRole("navigation", "底部导航");
    await expect(bottomNav).toHaveCount(0);
    await expect(screen.getByRole("radio", "日程")).toBeVisible();
    await expect(screen.getByRole("button", "考试安排")).toHaveCount(1);
    await browser.setViewport({ width: 390, height: 844 });
    await expect(bottomNav).toBeVisible();
    await expect(screen.getByRole("button", "考试安排")).toHaveCount(1);
    await browser.setViewport({ width: 1120, height: 760 });
    await expect(bottomNav).toHaveCount(0);

    // 2. Today drill-downs keep selected day and restore focus on close
    await screen.getByRole("button", /周一.*有课/).click();
    const todayCourseBtn = screen.getByRole("button", /操作系统原理.*张明远/).last();
    await todayCourseBtn.click();
    await expect(screen.getByText("授课教师")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await expect(todayCourseBtn).toBeFocused();

    const todayNoticeBtn = screen.getByRole("button", /关于开展2026年度本科教学评优的通知/);
    await todayNoticeBtn.click();
    await expect(screen.getByText("教通知【2026】204号")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await expect(todayNoticeBtn).toBeFocused();
    await expect(screen.getByRole("button", "查看通知")).toBeVisible();
    await expect(todayCourseBtn).toBeVisible();

    // 3. Offline snapshot recovery when live academic endpoints transiently fail
    await browser.route(/\/api\/academic\/context/, (route) =>
      route.fulfill({ status: 503, json: { detail: "模拟教务系统维护中" } })
    );
    await browser.route(/\/api\/schedule/, (route) =>
      route.fulfill({ status: 503, json: { detail: "模拟教务系统维护中" } })
    );
    await browser.route(/\/api\/notices/, (route) =>
      route.fulfill({ status: 503, json: { detail: "模拟教务系统维护中" } })
    );
    await screen.getByRole("button", "刷新").click();
    await expect(screen.getByText(/离线缓存/)).toBeVisible({ timeout: 8_000 });
    await expect(todayCourseBtn).toBeVisible();
    await browser.unrouteAll();
    await screen.getByRole("button", "重试").click();
    await expect(screen.getByText(/离线缓存/)).toHaveCount(0);

    // Today "学分明细" jump + 390px mobile category detail sheet
    await screen.getByRole("button", "学分明细").click();
    await expect(screen.getByText("学分归属")).toBeVisible();
    await browser.setViewport({ width: 390, height: 844 });
    await screen.getByRole("button", "查看实践教学的学分归属").click();
    await expect(screen.getByText("综合实训")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await browser.setViewport({ width: 1120, height: 760 });

    // 4. QuickJump (Ctrl/Cmd+K) open, filter, navigate, Escape close & Hash routing reload/back
    await browser.keyboard.press("Control+k");
    const quickInput = screen.getByRole("combobox", "搜索页面或快捷操作");
    await expect(quickInput).toBeVisible();
    await quickInput.fill("kaoshi");
    await quickInput.press("Enter");
    await expect(screen.getByRole("heading", "考试安排")).toBeVisible({ timeout: 8_000 });
    expect(await browser.url()).toContain("#exams");

    // Hash route survives page reload
    await browser.reload();
    await expect(screen.getByRole("heading", "考试安排")).toBeVisible({ timeout: 8_000 });
    expect(await browser.url()).toContain("#exams");

    // Browser back returns to previous hash route
    await screen.getByRole("button", "月度校历").click();
    await expect(screen.getByRole("heading", "月度校历")).toBeVisible({ timeout: 8_000 });
    expect(await browser.url()).toContain("#calendar");
    await browser.back();
    await expect(screen.getByRole("heading", "考试安排")).toBeVisible({ timeout: 8_000 });
    expect(await browser.url()).toContain("#exams");

    // QuickJump closes cleanly via Escape
    await browser.keyboard.press("Control+k");
    await expect(quickInput).toBeVisible();
    await quickInput.press("Escape");
    await expect(quickInput).toHaveCount(0);
  });

  test("Full-width schedule: 390↔1120 switch, focus restore, 13th period, week jump, sources/overlay, ICS export, copy & refresh", async ({
    app,
    browser,
    screen,
  }) => {
    await installClipboardMock(browser);
    await loginFast(app, browser, "/#schedule");

    await expect(screen.getByText("课程表")).toBeVisible({ timeout: 10_000 });
    await expect(screen.getByRole("button", /操作系统原理.*张明远/)).toBeVisible({
      timeout: 8_000,
    });

    const courseDetails = screen.getByRole("region", "课程详情");
    await expect(courseDetails).toHaveCount(0);
    await browser.setViewport({ width: 390, height: 844 });
    await screen.getByRole("button", /按日查看|^日$|日视图/).click();
    await browser.setViewport({ width: 1120, height: 680 });
    await expect(courseDetails).toHaveCount(0);

    // Course detail modal + one-click copy + focus restoration
    const firstCourse = screen.getByRole("button", /操作系统原理/);
    await firstCourse.click();
    await expect(screen.getByRole("dialog", "操作系统原理")).toBeVisible();
    await expect(courseDetails).toBeVisible();
    await expect(screen.getByText("授课教师")).toBeVisible();
    await expect(screen.getByText("张明远").last()).toBeVisible();

    await screen.getByRole("button", "复制课程信息").click();
    await expect(screen.getByRole("button", "已复制")).toBeVisible();
    const copiedText = await browser.evaluate(
      () => (window as unknown as { __e2eClipboard?: { text: string } }).__e2eClipboard?.text ?? ""
    );
    expect(copiedText).toContain("操作系统原理");
    expect(copiedText).toContain("张明远");

    await screen.getByRole("button", "关闭").click();
    await expect(courseDetails).toHaveCount(0);
    await expect(screen.getByRole("region", "每周课程表")).toBeVisible();
    await expect(firstCourse).toBeFocused();

    // 13th period + Escape focus restore + unscheduled courses
    const lateCourse = screen.getByRole("button", /夜间观测/);
    await lateCourse.click();
    await expect(screen.getByText("21:10–21:55")).toBeVisible();
    await screen.getByRole("button", "关闭").press("Escape");
    await expect(lateCourse).toBeFocused();

    await screen.getByRole("button", /自主实践/).click();
    await expect(screen.getByText("未排时间")).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    // Export schedule to valid RFC 5545 .ics file (inside Mantine Menu)
    const download = await browser.waitForDownload(async () => {
      await screen.getByRole("button", "更多课表操作").click();
      await screen.getByRole("menuitem", "导出日历").click();
    });
    expect(download.suggestedFilename).toMatch(/^北科课表-2026-2027-1\.ics$/);
    const icsContent = fs.readFileSync(download.absolutePath, "utf8");
    expect(icsContent).toContain("BEGIN:VCALENDAR");
    expect(icsContent).toContain("TZID=Asia/Shanghai");
    expect(icsContent).toContain("BEGIN:VEVENT");
    expect(icsContent).toContain("SUMMARY:操作系统原理");
    expect(icsContent).toContain("END:VCALENDAR");
    await expect(screen.getByText(/已导出.*课表日历/)).toBeVisible();

    // Refresh button triggers live reload cleanly
    const refreshResp = browser.waitForResponse(/\/api\/schedule/);
    await screen.getByRole("button", "刷新课表").click();
    await refreshResp;
    await expect(screen.getByRole("button", /操作系统原理/)).toBeVisible();

    // Quick-jump week picker
    await screen.getByRole("button", "第 14 周").click();
    await expect(screen.getByText("选择教学周")).toBeVisible();
    await screen.getByRole("button", "跳至第 1 周").click();
    await expect(screen.getByRole("button", "第 1 周")).toBeVisible();
    await screen.getByRole("button", "第 1 周").click();
    await screen.getByRole("button", "回到本周").click();
    await expect(screen.getByRole("button", "第 14 周")).toBeVisible();

    // Recommended & cart schedule sources + overlay
    await screen.getByRole("radio", "推荐课表").click();
    await expect(screen.getByRole("button", /材料力学/)).toBeVisible();
    await expect(courseDetails).toHaveCount(0);
    await expect(screen.getByRole("button", /专业英语/)).toBeVisible();
    await expect(screen.getByText("体育选修")).toHaveCount(0);
    await screen.getByRole("button", "整学期").click();
    await expect(screen.getByText("6 条排课")).toBeVisible();
    await expect(screen.getByText("体育选修")).toHaveCount(0);
    await screen.getByRole("button", /共 2 条排课/).click();
    await expect(screen.getByText("教师甲")).toBeVisible();
    await expect(screen.getByText("教师乙")).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    await screen.getByRole("radio", "购物车课表").click();
    await expect(screen.getByRole("button", /大学摄影/)).toBeVisible();
    await expect(courseDetails).toHaveCount(0);
    await screen.getByRole("button", /大学摄影/).click();
    await expect(screen.getByText("08:00–09:35")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await screen.getByRole("checkbox", "同时显示已选课").click();
    await expect(screen.getByRole("button", /操作系统原理.*已选/)).toBeVisible();
    await screen.getByRole("button", /共 2 条排课/).click();
    await expect(screen.getByText("教师乙")).toBeVisible();
    await expect(screen.getByText("王思齐")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await screen.getByRole("button", "第 14 周").click();
    await screen.getByRole("button", "下一周").click();
    await expect(screen.getByText("教务系统未返回本周的购物车排课")).toBeVisible();
    await expect(screen.getByText("正在加载已选课…")).toHaveCount(0);
    await screen.getByRole("button", "查看整学期").click();
    await expect(screen.getByRole("button", /大学摄影/)).toBeVisible();
    await screen.getByRole("combobox", "选择学期").selectOption("2025-2026 学年春季");
    await expect(screen.getByText("教务系统未返回本学期的购物车排课")).toBeVisible();
    await screen.getByRole("radio", "个人课表").click();
    await expect(screen.getByRole("button", /操作系统原理/)).toBeVisible();
  });

  test("Grades (>100 pagination, sort, component retry, no GPA/rank), Notices, Exams (sort+ICS), Calendar (FB-013+race) & Progress (1440×699+unmet+a11y)", async ({
    app,
    browser,
    screen,
  }) => {
    // --- 1. Grades: zero GPA/overall-rank hard check + component failure retry ---
    let componentAttempts = 0;
    await browser.route(/\/api\/grades\/components/, (route) => {
      componentAttempts++;
      if (componentAttempts === 1) {
        return route.fulfill({ status: 503, json: { detail: "评分明细临时超时" } });
      }
      return route.continue();
    });

    await loginFast(app, browser, "/#grades");
    await expect(screen.getByText("成绩查询")).toBeVisible({ timeout: 10_000 });
    await expect(screen.getByRole("button", /数据结构与算法/)).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("118.5")).toBeVisible();
    await expect(screen.getByText("52 / 0 门")).toBeVisible();
    await expect(screen.getByText("单科排名 8 / 142")).toBeVisible();
    await expect(screen.getByText(/GPA|绩点|专业排名|教务暂未公布/)).toHaveCount(0);

    // Component failure -> manual retry succeeds
    await screen.getByRole("button", /数据结构与算法/).click();
    await expect(screen.getByText("评分组成明细")).toBeVisible();
    await expect(screen.getByText("评分明细临时超时")).toBeVisible({ timeout: 8_000 });
    await screen.getByRole("button", "重试").click();
    await expect(screen.getByText("平时成绩")).toBeVisible({ timeout: 8_000 });
    expect(componentAttempts).toBe(2);
    await screen.getByRole("button", "关闭").click();
    await browser.unrouteAll();

    // >100 pagination + sorting switch
    await browser.route(/\/api\/grades(\?|$)/, (route) => {
      const u = new URL(route.request.url);
      const pageNum = Number(u.searchParams.get("page") || "1");
      if (pageNum === 2) {
        return route.fulfill({
          json: {
            total: 105,
            page: 2,
            pageSize: 100,
            items: Array.from({ length: 5 }, (_, idx) => ({
              id: `p2-${idx}`,
              taskId: `t2-${idx}`,
              term: "2025-2026-2",
              courseCode: `P20${idx}`,
              courseName: idx === 0 ? "第二页高等数学" : `第二页课程 ${idx}`,
              credit: 2.0,
              score: "85",
              scoreNumeric: 85,
              courseNature: "必修",
              passed: true,
            })),
          },
        });
      }
      const items = [
        {
          id: "low-score-high-credit",
          taskId: "tl1",
          term: "2025-2026-2",
          courseCode: "C001",
          courseName: "低分高学分课",
          credit: 5.0,
          score: "72",
          scoreNumeric: 72,
          courseNature: "必修",
          passed: true,
        },
        {
          id: "high-score-low-credit",
          taskId: "th1",
          term: "2025-2026-2",
          courseCode: "C002",
          courseName: "高分低学分课",
          credit: 1.0,
          score: "98",
          scoreNumeric: 98,
          courseNature: "选修",
          passed: true,
        },
        ...Array.from({ length: 98 }, (_, i) => ({
          id: `filler-${i}`,
          taskId: `tf-${i}`,
          term: "2025-2026-2",
          courseCode: `F${String(i).padStart(3, "0")}`,
          courseName: `常规课程 ${i + 1}`,
          credit: 2.0,
          score: "82",
          scoreNumeric: 82,
          courseNature: "必修",
          passed: true,
        })),
      ];
      return route.fulfill({
        json: { total: 105, page: 1, pageSize: 100, items },
      });
    });

    await screen.getByRole("combobox", "筛选成绩学期").selectOption("2025-2026 学年春季");
    await expect(screen.getByText("共 105 条")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText(/GPA|绩点|专业排名|教务暂未公布/)).toHaveCount(0);

    const getOrder = () =>
      browser.evaluate(() => {
        const texts = Array.from(document.querySelectorAll("table.grades-table tbody tr td button"))
          .slice(0, 5)
          .map((el) => el.textContent?.trim() || "");
        return texts;
      });

    await screen.getByRole("combobox", "成绩排序方式").selectOption("成绩由高到低");
    const byScore = await getOrder();
    expect(byScore[0]).toBe("高分低学分课");

    await screen.getByRole("combobox", "成绩排序方式").selectOption("学分由高到低");
    const byCredit = await getOrder();
    expect(byCredit[0]).toBe("低分高学分课");

    await screen.getByRole("button", "下一页").click();
    await expect(screen.getByRole("button", /第二页高等数学/)).toBeVisible({ timeout: 8_000 });
    await browser.unrouteAll();

    // --- 2. Notices + in-app USTB article reader ---
    await screen.getByRole("radio", "校园").click();
    await screen.getByRole("button", "通知公告").click();
    await expect(screen.getByText("关于开展2026年度本科教学评优的通知")).toBeVisible({
      timeout: 8_000,
    });
    await screen.getByRole("button", /关于开展2026年度本科教学评优的通知/).click();
    await expect(screen.getByText("教通知【2026】204号")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByRole("link", /统计表模板\.docx/)).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    // --- 3. Exams: upcoming-first ordering, upcoming summary & .ics export ---
    await screen.getByRole("radio", "日程").click();
    await screen.getByRole("button", "考试安排").click();
    await expect(screen.getByRole("heading", "考试安排")).toBeVisible();
    await expect(screen.getByText(/还剩 2 场待考/)).toBeVisible({ timeout: 8_000 });
    const examOrder = await browser.evaluate(() =>
      Array.from(document.querySelectorAll("main ul li h2")).map((h) => h.textContent?.trim() || "")
    );
    expect(examOrder).toEqual(["信息系统分析与设计", "操作系统原理", "计算机网络"]);
    await expect(screen.getByText("已结束").last()).toBeVisible();

    const examDownload = await browser.waitForDownload(async () => {
      await screen.getByRole("button", "导出日历").click();
    });
    expect(examDownload.suggestedFilename).toMatch(/^北科考试-2026-2027-1\.ics$/);
    const examICS = fs.readFileSync(examDownload.absolutePath, "utf8");
    expect(examICS).toContain("BEGIN:VCALENDAR");
    expect(examICS).toContain("信息系统分析与设计");
    expect(examICS).toContain("END:VCALENDAR");

    // --- 4. Calendar: FB-013 missing day does not shift columns + slow response cannot overwrite newer month ---
    await screen.getByRole("button", "月度校历").click();
    await expect(screen.getByRole("heading", "月度校历")).toBeVisible();
    await expect(browser.locator("table.month-grid")).toBeVisible({ timeout: 8_000 });

    let releaseSlowOct: (() => void) | null = null;
    const slowOctGate = new Promise<void>((resolve) => {
      releaseSlowOct = resolve;
    });
    await browser.route(/\/api\/academic\/calendar/, async (route) => {
      const u = new URL(route.request.url);
      const m = Number(u.searchParams.get("month") || "12");
      if (m === 10) {
        await Promise.race([slowOctGate, new Promise((r) => setTimeout(r, 400))]);
        return route.fulfill({
          json: {
            term: "2026-2027-1",
            year: 2026,
            month: 10,
            label: "2026年10月",
            daysInMonth: 31,
            dates: [
              { date: "2026-10-01", day: 1, weekday: 4, week: 5 },
              { date: "2026-10-15", day: 15, weekday: 4, week: 7 },
            ],
          },
        });
      }
      if (m === 11) {
        // Deliberately omit 2026-11-03 (Tuesday) to verify FB-013 strict Mon..Sun column alignment
        return route.fulfill({
          json: {
            term: "2026-2027-1",
            year: 2026,
            month: 11,
            label: "2026年11月",
            daysInMonth: 30,
            dates: [
              { date: "2026-11-01", day: 1, weekday: 7, week: 9 },
              { date: "2026-11-02", day: 2, weekday: 1, week: 10 },
              // 2026-11-03 (Tuesday) intentionally missing
              { date: "2026-11-04", day: 4, weekday: 3, week: 10 },
              { date: "2026-11-05", day: 5, weekday: 4, week: 10 },
            ],
          },
        });
      }
      return route.continue();
    });

    const monthSelect = screen.getByRole("combobox", "选择校历月份");
    await monthSelect.selectOption("10 月");
    await monthSelect.selectOption("11 月");
    await expect(browser.locator('time[datetime="2026-11-04"]')).toBeVisible({ timeout: 8_000 });
    releaseSlowOct?.();
    // Wait briefly to confirm the late October response does not clobber November
    await new Promise((r) => setTimeout(r, 80));
    await expect(browser.locator('time[datetime="2026-11-04"]')).toBeVisible();
    await expect(browser.locator('time[datetime="2026-10-15"]')).toHaveCount(0);

    const wedCellInfo = await browser.evaluate(() => {
      const wedTime = document.querySelector('time[datetime="2026-11-04"]');
      const td = wedTime?.closest("td");
      const prevTd = td?.previousElementSibling;
      return {
        cellIndex: td ? (td as HTMLTableCellElement).cellIndex : -1,
        tuesdayEmpty: prevTd ? prevTd.textContent?.trim() === "" : false,
      };
    });
    // cellIndex 0 = 周次 header, 1 = 周一 (11-02), 2 = 周二 (blank), 3 = 周三 (11-04)
    expect(wedCellInfo).toEqual({ cellIndex: 3, tuesdayEmpty: true });
    await browser.unrouteAll();

    // --- 5. Progress: 1440x699 credit attribution visibility + "仅看未达标" + tri-state a11y + original assertions ---
    await browser.setViewport({ width: 1440, height: 699 });
    await screen.getByRole("radio", "学业").click();
    await screen.getByRole("button", "培养方案").click();
    await expect(screen.getByText("培养方案与学业警示")).toBeVisible();
    await expect(screen.getByText("通识教育课程")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("专业教育课程")).toBeVisible();
    await expect(screen.getByText("学分归属")).toBeVisible();
    await expect(screen.getByText("教务暂未公布")).toBeVisible();

    const creditHeadingInViewport = await browser.evaluate(() => {
      const headings = Array.from(document.querySelectorAll("h2"));
      const target = headings.find((h) => h.textContent?.trim() === "学分归属");
      if (!target) return false;
      const r = target.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= window.innerWidth + 1;
    });
    expect(creditHeadingInViewport).toBe(true);

    // "仅看未达标" hides passed module (通识教育课程 42/42) and keeps unmet module (专业教育课程 76.5/118)
    const unmetModuleToggle = screen.getByRole("button", "仅看未达标").first();
    await expect(unmetModuleToggle).toHaveAttribute("aria-pressed", "false");
    await unmetModuleToggle.click();
    await expect(unmetModuleToggle).toHaveAttribute("aria-pressed", "true");
    await expect(screen.getByText("通识教育课程")).toHaveCount(0);
    await expect(screen.getByText("专业教育课程")).toBeVisible();
    await unmetModuleToggle.click();
    await expect(screen.getByText("通识教育课程")).toBeVisible();

    // Module detail pagination
    await screen.getByRole("button", "专业教育课程明细").click();
    await expect(screen.getByText("算法分析")).toBeVisible();
    await screen.getByRole("button", "下一页").click();
    await expect(screen.getByText("工程设计专题")).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    // Category attribution + tri-state filter group a11y attributes
    await screen.getByRole("button", "查看实践教学的学分归属").click();
    await expect(screen.getByText("未获得学分")).toBeVisible();
    await expect(screen.getByText("已获得学分")).toBeVisible();
    await expect(screen.getByText("计划内")).toBeVisible();
    await expect(screen.getByText("计划外")).toBeVisible();
    await expect(screen.getByText("归属未注明")).toBeVisible();

    const filterGroup = screen.getByRole("group", "按学分获得状态筛选");
    await expect(filterGroup).toBeVisible();
    const allBtn = screen.getByRole("button", "全部 (3)");
    const unearnedBtn = screen.getByRole("button", "未获得 (1)");
    const earnedBtn = screen.getByRole("button", "已获得 (2)");
    await expect(allBtn).toHaveAttribute("aria-pressed", "true");
    await expect(unearnedBtn).toHaveAttribute("aria-pressed", "false");

    await unearnedBtn.click();
    await expect(unearnedBtn).toHaveAttribute("aria-pressed", "true");
    await expect(allBtn).toHaveAttribute("aria-pressed", "false");
    await expect(screen.getByText("综合实训")).toBeVisible();
    await expect(screen.getByText("工程实践与创新")).toHaveCount(0);

    await earnedBtn.click();
    await expect(earnedBtn).toHaveAttribute("aria-pressed", "true");
    await expect(unearnedBtn).toHaveAttribute("aria-pressed", "false");
    await expect(screen.getByText("工程实践与创新")).toBeVisible();
    await expect(screen.getByText("综合实训")).toHaveCount(0);
    await screen.getByRole("button", "关闭").click();

    await screen.getByRole("button", "查看美育课程的学分归属").click();
    await expect(screen.getByText("暂无课程明细")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
  });
});
