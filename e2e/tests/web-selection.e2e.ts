import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { loginFast } from "./helpers/auth";

test.describe("Web Course Selection Center & Write Redlines", () => {
  test("single-column layout, announcements, available-only filter, history groups, free-time & compact 340px filters", async ({
    app,
    browser,
    screen,
  }) => {
    await loginFast(app, browser, "/#selection");
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible({ timeout: 10_000 });

    // Single-column invariants: no side cart panel; bottom recent operation jumps & focuses logs tab
    await expect(screen.getByRole("button", "查看购物车")).toHaveCount(0);
    await expect(screen.getByText("选课购物车")).toHaveCount(0);
    await expect(screen.getByText("最近操作")).toBeVisible();
    await screen.getByRole("button", /全部日志/).click();
    await expect(screen.getByText(/选课操作记录/)).toBeVisible();
    await expect(screen.getByRole("button", "操作日志")).toBeFocused();
    await screen.getByRole("button", "可选课程").click();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible({ timeout: 8_000 });

    // Collapsible selection announcements
    const announcementToggle = screen.getByRole("button", /选课通知（1 条）/);
    await expect(announcementToggle).toBeVisible();
    await expect(announcementToggle).toHaveAttribute("aria-expanded", "false");
    await announcementToggle.click();
    await expect(announcementToggle).toHaveAttribute("aria-expanded", "true");
    await expect(screen.getByText(/请在规定选课时段内完成选课/)).toBeVisible();
    await announcementToggle.click();
    await expect(announcementToggle).toHaveAttribute("aria-expanded", "false");

    // Instant "仅看有余量" filter hides full courses without extra network request
    await expect(screen.getByText("计算机图形学")).toBeVisible();
    await expect(screen.getByText("已满 40 / 40")).toBeVisible();
    const onlyAvail = screen.getByRole("checkbox", "仅看有余量");
    await onlyAvail.click();
    await expect(screen.getByText("计算机图形学")).toHaveCount(0);
    await expect(screen.getByText(/已隐藏 2 门已满课程/)).toBeVisible();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible();
    await onlyAvail.click();
    await expect(screen.getByText("计算机图形学")).toBeVisible();

    // Pending / Selected / Passed groups + course history + repeat-selection guardrail
    await expect(screen.getByRole("button", /待选课程.*4 门/)).toBeVisible();
    await expect(screen.getByText("未通过")).toBeVisible();
    await expect(screen.getByText("已有成绩")).toBeVisible();
    await expect(screen.getByRole("button", "已选 · 去管理")).toHaveCount(0);
    await expect(screen.getByText("数据结构与算法")).toHaveCount(0);

    await screen.getByRole("button", /本次已选.*1 门/).click();
    await expect(screen.getByRole("button", "已选 · 去管理")).toBeVisible();
    await expect(screen.getByText("曾修读")).toBeVisible();

    await screen.getByRole("button", /已修通过.*2 门/).click();
    await screen.getByRole("button", /数据结构与算法/).click();
    await expect(screen.getByText("课程代码 CS201")).toBeVisible();
    await expect(screen.getByText("2025-2026 学年春季 · 正常考试 · 成绩 94")).toBeVisible();
    await expect(screen.getByRole("button", "冲突预检")).toHaveCount(4);
    await expect(screen.getByRole("button", "再次选课")).toHaveCount(0);
    await screen.getByRole("button", "展开选课操作").click();
    await expect(screen.getByRole("button", "再次选课")).toBeVisible();
    await expect(screen.getByRole("button", "冲突预检")).toHaveCount(5);
    await screen.getByRole("button", "冲突预检").nth(4).click();
    await expect(screen.getByText(/预检结果（-9）与已选课程时间存在重叠/)).toBeVisible();

    // Debounced keyword search + fallback when no term history exists
    await screen.getByPlaceholder("课程名 / 代码 / 教师").fill("LAB1");
    await expect(screen.getByRole("button", /已修通过.*1 门/)).toBeVisible({ timeout: 5_000 });
    await screen.getByRole("button", /创新实践Ⅰ/).click();
    await expect(screen.getByText("历史成绩 合格")).toBeVisible();
    await expect(screen.getByText(/预检结果/)).toHaveCount(0);
    await expect(screen.getByText("未查到对应的修读学期")).toBeVisible();
    await screen.getByPlaceholder("课程名 / 代码 / 教师").fill("");
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible();
    await expect(screen.getByText("创新实践Ⅰ")).toHaveCount(0);

    await screen.getByRole("button", "冲突预检").first().click();
    await expect(screen.getByText(/预检结果（-9）/)).toBeVisible({ timeout: 8_000 });

    // Free-time filter inside Mantine Popover on desktop
    await screen.getByRole("button", /^筛选/).click();
    await screen.getByRole("combobox", "空闲星期").selectOption("周一");
    await screen.getByRole("combobox", "起始节次").selectOption("第 1 节");
    await screen.getByRole("combobox", "结束节次").selectOption("第 2 节");
    await expect(screen.getByText("周一算法研讨")).toBeVisible();
    await screen.getByRole("button", "清除时间").click();
    await screen.getByRole("button", "完成").click();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible();

    // Compact 340px mobile filters share state with desktop via bottom Drawer and remain clearable when closed
    await browser.setViewport({ width: 340, height: 740 });
    await screen.getByRole("button", /^筛选/).click();
    await screen.getByRole("combobox", "空闲星期").selectOption("周一");
    await screen.getByRole("combobox", "起始节次").selectOption("第 1 节");
    await screen.getByRole("combobox", "结束节次").selectOption("第 2 节");
    await screen.getByRole("button", "完成").click();
    await expect(screen.getByText("周一算法研讨")).toBeVisible();
    await screen.getByRole("button", "清除筛选").click();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible();
  });

  test("cart preflight redlines (-9/-1/503 no-retry), cart-to-schedule overlay jump, and P0-1 cross-category drop", async ({
    app,
    browser,
    screen,
  }) => {
    await loginFast(app, browser, "/#selection");
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible({ timeout: 10_000 });

    const cart = ["选修课甲", "选修课乙"].map((courseName, i) => ({
      actionId: `mock-action-${i}`,
      courseName,
      courseCode: `mock-${i}`,
      credits: 2,
    }));

    let preflightScenario: "conflict" | "blocked" | "clear" = "conflict";
    let checks = 0;
    let writes = 0;

    await browser.route(/\/api\/selection\/cart\?.*methodCode=bx-b-b/, (route) =>
      route.fulfill({ json: { total: 2, totalCredits: 4, items: cart } })
    );
    await browser.route(/\/api\/selection\/cart\?.*methodCode=xx-b-b/, (route) =>
      route.fulfill({ json: { total: 0, totalCredits: 0, items: [] } })
    );
    await browser.route(/\/api\/selection\/preflight$/, (route) => {
      checks++;
      if (preflightScenario === "conflict" && checks === 2) {
        return route.fulfill({
          json: { allowed: false, code: "-9", status: "conflict", message: "模拟时间冲突" },
        });
      }
      if (preflightScenario === "blocked") {
        return route.fulfill({
          json: { allowed: false, code: "-1", status: "blocked", message: "当前课程禁止选课" },
        });
      }
      return route.fulfill({
        json: { allowed: true, code: "1", status: "clear", message: "通过" },
      });
    });
    await browser.route(/\/api\/selection\/cart\/submit$/, (route) => {
      writes++;
      return route.fulfill({ status: 503, json: { detail: "模拟提交失败" } });
    });

    // Cart summary badge tracks active selection method
    await screen.getByRole("button", "专业选修课").click();
    await expect(screen.getByText("2 门 · 4.0 学分")).toHaveCount(0);
    await screen.getByRole("button", "专业必修课").click();
    const cartTab = screen.getByRole("button", /购物车.*2 门 · 4\.0 学分/);
    await expect(cartTab).toBeVisible();
    await cartTab.click();
    await expect(screen.getByText("当前分类购物车共 2 门 · 4.0 学分")).toBeVisible();

    // 1. -9 conflict halts submission before write
    await screen.getByRole("button", "提交购物车").click();
    await screen.getByRole("button", "确认并预检").click();
    await expect(screen.getByText(/模拟时间冲突，购物车未提交/)).toBeVisible();
    expect(checks).toBe(2);
    expect(writes).toBe(0);

    // 2. -1 blocked halts submission before write
    preflightScenario = "blocked";
    await screen.getByRole("button", "提交购物车").click();
    await screen.getByRole("button", "确认并预检").click();
    await expect(screen.getByText(/当前课程禁止选课，购物车未提交/)).toBeVisible();
    expect(checks).toBe(3);
    expect(writes).toBe(0);

    // 3. All clear -> 503 submit failure fires strictly once (zero auto-retry)
    preflightScenario = "clear";
    await screen.getByRole("button", "提交购物车").click();
    await screen.getByRole("button", "确认并预检").click();
    await expect(screen.getByText("模拟提交失败")).toBeVisible();
    expect(checks).toBe(5);
    expect(writes).toBe(1);

    // 4. Cart -> Schedule overlay jump opens cart schedule with "同时显示已选课" pre-enabled
    await screen.getByRole("button", "在课表核对周次").click();
    await expect(screen.getByText("课程表")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByRole("radio", "购物车课表")).toBeChecked();
    await expect(screen.getByRole("checkbox", "同时显示已选课")).toBeChecked();
    await expect(screen.getByRole("button", /操作系统原理.*已选/)).toBeVisible({ timeout: 8_000 });

    // 5. P0-1: Cross-category drop sends course's own methodCode (xx-b-b), not currently browsed bx-b-b, and never retries on failure
    await browser.unrouteAll();
    const dropRequests: Array<{ methodCode?: string; actionId?: string }> = [];
    await browser.route(/\/api\/selection\/drop$/, (route) => {
      const payload = route.request.postData
        ? (JSON.parse(route.request.postData) as { methodCode?: string; actionId?: string })
        : {};
      dropRequests.push(payload);
      if (dropRequests.length === 1) {
        return route.fulfill({ status: 503, json: { detail: "模拟退课服务繁忙" } });
      }
      return route.fulfill({ json: { success: true, message: "退课成功" } });
    });

    await screen.getByRole("radio", "选课").click();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible({ timeout: 8_000 });
    // Ensure browse method is bx-b-b ("专业必修课") while dropping a course from xx-b-b ("人工智能导论")
    await expect(screen.getByRole("button", "专业必修课")).toHaveAttribute("aria-pressed", "true");
    await screen.getByRole("button", "已选课程").click();
    await expect(screen.getByText("人工智能导论")).toBeVisible({ timeout: 8_000 });

    // First drop attempt returns 503 -> zero auto-retry, payload carries course's own methodCode "xx-b-b"
    await screen.getByRole("button", "退课").nth(1).click();
    await expect(screen.getByText("确认退选课程")).toBeVisible();
    await screen.getByRole("button", "确认退课").click();
    await expect(screen.getByText("模拟退课服务繁忙")).toBeVisible();
    expect(dropRequests.length).toBe(1);
    expect(dropRequests[0]).toEqual({ methodCode: "xx-b-b", actionId: "act-selected-xx" });

    // Second manual attempt succeeds with the same course methodCode
    await screen.getByRole("button", "退课").nth(1).click();
    await screen.getByRole("button", "确认退课").click();
    await expect(screen.getByText("退课成功")).toBeVisible();
    expect(dropRequests.length).toBe(2);
    expect(dropRequests[1]).toEqual({ methodCode: "xx-b-b", actionId: "act-selected-xx" });
  });
});
