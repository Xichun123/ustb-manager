import fs from "node:fs";
import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { installClipboardMock, loginFast } from "./helpers/auth";

test.describe("Web Academic Core Flows", () => {
  test("Today ongoing timeline, drill-down focus restore, offline snapshot recovery, QuickJump ⌘K & hash routing", async ({
    app,
    browser,
    screen,
  }) => {
    // Fix browser clock to Monday 08:30 (during Monday 08:00-09:35 操作系统原理) so ongoing timeline is deterministic
    await browser.clock.setFixedTime(new Date("2026-12-14T08:30:00"));
    await loginFast(app, browser, "/");

    // 1. Today single-column invariants & ongoing class timeline alignment
    await expect(screen.getByText("上午好，林知行")).toBeVisible({ timeout: 10_000 });
    await expect(screen.getByText("第 14 周")).toBeVisible();
    await expect(screen.getByText("上课中 · 65 分钟后下课")).toBeVisible();
    await expect(browser.locator('button[data-ongoing="true"]')).toBeVisible();
    await expect(browser.locator('time[aria-label^="当前时间"]')).toHaveCount(0);
    await expect(screen.getByRole("button", /关于开展2026年度本科教学评优的通知/)).toBeVisible();

    // 2. Drill-downs restore focus on close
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

    // 3. Offline snapshot recovery when live academic endpoints transiently fail
    await browser.route(/\/api\/(academic\/context|schedule|notices)/, (route) =>
      route.fulfill({ status: 503, json: { detail: "模拟教务系统维护中" } })
    );
    await screen.getByRole("button", "刷新").click();
    await expect(screen.getByText(/离线缓存/)).toBeVisible({ timeout: 8_000 });
    await expect(todayCourseBtn).toBeVisible();
    await browser.unrouteAll();
    await screen.getByRole("button", "重试").click();
    await expect(screen.getByText(/离线缓存/)).toHaveCount(0);

    // 4. QuickJump (Ctrl/Cmd+K) navigate + Escape close & Hash routing reload/back
    await browser.keyboard.press("Control+k");
    const quickInput = screen.getByRole("combobox", "搜索页面或快捷操作");
    await expect(quickInput).toBeVisible();
    await quickInput.fill("kaoshi");
    await quickInput.press("Enter");
    await expect(screen.getByRole("heading", "考试安排")).toBeVisible({ timeout: 8_000 });
    expect(await browser.url()).toContain("#exams");

    await browser.reload();
    await expect(screen.getByRole("heading", "考试安排")).toBeVisible({ timeout: 8_000 });

    await screen.getByRole("button", "月度校历").click();
    await expect(screen.getByRole("heading", "月度校历")).toBeVisible({ timeout: 8_000 });
    await browser.back();
    await expect(screen.getByRole("heading", "考试安排")).toBeVisible({ timeout: 8_000 });

    await browser.keyboard.press("Control+k");
    await expect(quickInput).toBeVisible();
    await quickInput.press("Escape");
    await expect(quickInput).toHaveCount(0);
  });

  test("Schedule modal, clipboard copy, 13th period, unscheduled courses, ICS export, week jump & sources/overlay", async ({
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

    // Course detail modal + one-click copy + focus restoration
    const firstCourse = screen.getByRole("button", /操作系统原理/);
    await firstCourse.click();
    await expect(screen.getByRole("dialog", "操作系统原理")).toBeVisible();
    await expect(screen.getByText("授课教师")).toBeVisible();

    await screen.getByRole("button", "复制课程信息").click();
    await expect(screen.getByRole("button", "已复制")).toBeVisible();
    const copiedText = await browser.evaluate(
      () => (window as unknown as { __e2eClipboard?: { text: string } }).__e2eClipboard?.text ?? ""
    );
    expect(copiedText).toContain("操作系统原理");
    expect(copiedText).toContain("张明远");

    await screen.getByRole("button", "关闭").click();
    await expect(firstCourse).toBeFocused();

    // 13th period + unscheduled courses
    await screen.getByRole("button", /夜间观测/).click();
    await expect(screen.getByText("21:10–21:55")).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    await screen.getByRole("button", /自主实践/).click();
    await expect(screen.getByText("未排时间")).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    // Export schedule to valid RFC 5545 .ics file
    const download = await browser.waitForDownload(async () => {
      await screen.getByRole("button", "更多课表操作").click();
      await screen.getByRole("menuitem", "导出日历").click();
    });
    expect(download.suggestedFilename).toMatch(/^北科课表-2026-2027-1\.ics$/);
    const icsContent = fs.readFileSync(download.absolutePath, "utf8");
    expect(icsContent).toContain("BEGIN:VCALENDAR");
    expect(icsContent).toContain("TZID=Asia/Shanghai");
    expect(icsContent).toContain("SUMMARY:操作系统原理");
    expect(icsContent).toContain("END:VCALENDAR");

    // Quick-jump week picker
    await screen.getByRole("button", "第 14 周").click();
    await screen.getByRole("button", "跳至第 1 周").click();
    await expect(screen.getByRole("button", "第 1 周")).toBeVisible();
    await screen.getByRole("button", "第 1 周").click();
    await screen.getByRole("button", "回到本周").click();
    await expect(screen.getByRole("button", "第 14 周")).toBeVisible();

    // Recommended & cart schedule sources + overlay
    await screen.getByRole("radio", "推荐课表").click();
    await expect(screen.getByRole("button", /材料力学/)).toBeVisible();
    await expect(screen.getByText("体育选修")).toHaveCount(0);
    await screen.getByRole("button", "整学期").click();
    await screen.getByRole("button", /共 2 条排课/).click();
    await expect(screen.getByText("教师甲")).toBeVisible();
    await expect(screen.getByText("教师乙")).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    await screen.getByRole("radio", "购物车课表").click();
    await expect(screen.getByRole("button", /大学摄影/)).toBeVisible();
    await screen.getByRole("checkbox", "同时显示已选课").click();
    await expect(screen.getByRole("button", /操作系统原理.*已选/)).toBeVisible();
  });

  test("Grades (component retry + pagination), Notices reader, Exams (order + ICS), Calendar race & Progress modals", async ({
    app,
    browser,
    screen,
  }) => {
    // --- 1. Grades: summary, component failure manual retry & pagination ---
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
    await expect(screen.getByText("单科排名 8 / 142")).toBeVisible();

    await screen.getByRole("button", /数据结构与算法/).click();
    await expect(screen.getByText("评分明细临时超时")).toBeVisible({ timeout: 8_000 });
    const gradeModalGeometry = await browser.evaluate(() => {
      const dialogs = document.querySelectorAll("[role=dialog]");
      const dialog = dialogs[0]?.getBoundingClientRect();
      const inner = document.querySelector(".mantine-Modal-inner")?.getBoundingClientRect();
      return {
        dialogCount: dialogs.length,
        vw: window.innerWidth,
        vh: window.innerHeight,
        innerWidth: inner?.width ?? 0,
        dx: dialog ? Math.abs(dialog.left + dialog.width / 2 - window.innerWidth / 2) : 999,
        dy: dialog ? Math.abs(dialog.top + dialog.height / 2 - window.innerHeight / 2) : 999,
      };
    });
    expect(gradeModalGeometry.dialogCount).toBe(1);
    expect(gradeModalGeometry.innerWidth).toBe(gradeModalGeometry.vw);
    expect(gradeModalGeometry.dx).toBeLessThanOrEqual(2);
    expect(gradeModalGeometry.dy).toBeLessThanOrEqual(2);
    await screen.getByRole("button", "重试").click();
    await expect(screen.getByText("平时成绩")).toBeVisible({ timeout: 8_000 });
    expect(componentAttempts).toBe(2);
    await screen.getByRole("button", "关闭").click();
    await expect(browser.locator("[role=dialog]")).toHaveCount(0);
    await browser.unrouteAll();

    await browser.route(/\/api\/grades(\?|$)/, (route) => {
      const pageNum = Number(new URL(route.request.url).searchParams.get("page") || "1");
      return route.fulfill({
        json: {
          total: 105,
          page: pageNum,
          pageSize: 100,
          items: [
            {
              id: `p${pageNum}-0`,
              taskId: `t${pageNum}-0`,
              term: "2025-2026-2",
              courseCode: `C${pageNum}01`,
              courseName: pageNum === 2 ? "第二页高等数学" : "第一页核心课程",
              credit: 3.0,
              score: "90",
              scoreNumeric: 90,
              courseNature: "必修",
              passed: true,
            },
          ],
        },
      });
    });
    await screen.getByRole("combobox", "筛选成绩学期").selectOption("2025-2026 学年春季");
    await expect(screen.getByText("共 105 条")).toBeVisible({ timeout: 8_000 });
    await screen.getByRole("button", "下一页").click();
    await expect(screen.getByRole("button", /第二页高等数学/)).toBeVisible({ timeout: 8_000 });
    await browser.unrouteAll();

    // --- 2. Notices + in-app USTB article reader ---
    await screen.getByRole("radio", "校园").click();
    await screen.getByRole("button", "通知公告").click();
    await screen.getByRole("button", /关于开展2026年度本科教学评优的通知/).click();
    await expect(screen.getByText("教通知【2026】204号")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByRole("link", /统计表模板\.docx/)).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    // --- 3. Exams: upcoming-first ordering & .ics export ---
    await screen.getByRole("radio", "日程").click();
    await screen.getByRole("button", "考试安排").click();
    await expect(screen.getByText(/还剩 2 场待考/)).toBeVisible({ timeout: 8_000 });
    const examOrder = await browser.evaluate(() =>
      Array.from(document.querySelectorAll("main ul li h2")).map((h) => h.textContent?.trim() || "")
    );
    expect(examOrder).toEqual(["信息系统分析与设计", "操作系统原理", "计算机网络"]);

    const examDownload = await browser.waitForDownload(async () => {
      await screen.getByRole("button", "导出日历").click();
    });
    expect(examDownload.suggestedFilename).toMatch(/^北科考试-2026-2027-1\.ics$/);
    const examICS = fs.readFileSync(examDownload.absolutePath, "utf8");
    expect(examICS).toContain("BEGIN:VCALENDAR");
    expect(examICS).toContain("信息系统分析与设计");

    // --- 4. Calendar: slow response cannot overwrite newer selected month ---
    await screen.getByRole("button", "月度校历").click();
    await expect(browser.locator("table.month-grid")).toBeVisible({ timeout: 8_000 });

    let releaseSlowOct: (() => void) | null = null;
    const slowOctGate = new Promise<void>((resolve) => {
      releaseSlowOct = resolve;
    });
    await browser.route(/\/api\/academic\/calendar/, async (route) => {
      const m = Number(new URL(route.request.url).searchParams.get("month") || "12");
      if (m === 10) {
        await Promise.race([slowOctGate, new Promise((r) => setTimeout(r, 400))]);
        return route.fulfill({
          json: {
            term: "2026-2027-1",
            year: 2026,
            month: 10,
            label: "2026年10月",
            daysInMonth: 31,
            dates: [{ date: "2026-10-15", day: 15, weekday: 4, week: 7 }],
          },
        });
      }
      if (m === 11) {
        return route.fulfill({
          json: {
            term: "2026-2027-1",
            year: 2026,
            month: 11,
            label: "2026年11月",
            daysInMonth: 30,
            dates: [{ date: "2026-11-04", day: 4, weekday: 3, week: 10 }],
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
    await new Promise((r) => setTimeout(r, 80));
    await expect(browser.locator('time[datetime="2026-11-04"]')).toBeVisible();
    await expect(browser.locator('time[datetime="2026-10-15"]')).toHaveCount(0);
    await browser.unrouteAll();

    // --- 5. Progress: warning modal, category grid, unmet filter, module tree pagination & modal ---
    await screen.getByRole("radio", "学业").click();
    await screen.getByRole("button", "培养方案").click();
    await expect(screen.getByText("教务暂未公布")).toBeVisible({ timeout: 8_000 });
    await screen.getByRole("button", /学业警示/).click();
    await expect(screen.getByText(/尚未公布该学期的学业警示结果/)).toBeVisible({ timeout: 5_000 });
    await screen.getByRole("button", "关闭").click();
    await expect(browser.locator("[role=dialog]")).toHaveCount(0);
    await expect(screen.getByRole("button", "查看实践教学的学分归属")).toBeVisible();

    await screen.getByRole("button", "查看实践教学的学分归属").click();
    await screen.getByRole("button", "未获得 (1)").click();
    await expect(screen.getByText("综合实训")).toBeVisible();
    await expect(screen.getByText("工程实践与创新")).toHaveCount(0);
    await screen.getByRole("button", "关闭").click();
    await expect(browser.locator("[role=dialog]")).toHaveCount(0);

    await screen.getByRole("button", /课程模块/).click();
    await expect(screen.getByText("通识教育课程")).toBeVisible({ timeout: 8_000 });

    const unmetToggle = screen.getByRole("button", "仅看未达标");
    await unmetToggle.click();
    await expect(screen.getByText("通识教育课程")).toHaveCount(0);
    await expect(screen.getByText("专业教育课程")).toBeVisible();
    await unmetToggle.click();

    await screen.getByRole("button", "专业教育课程明细").click();
    await expect(screen.getByText("算法分析")).toBeVisible();
    await screen.getByRole("button", "下一页").click();
    await expect(screen.getByText("工程设计专题")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await expect(browser.locator("[role=dialog]")).toHaveCount(0);
  });
});
