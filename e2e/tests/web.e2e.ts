import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test.describe("Web Full Stack E2E (Go cmd/web + React UI + Sanitized Mock)", () => {
  test("SMS failure survives automatic puzzle refresh until a manual retry", async ({ app, browser, screen }) => {
    await browser.setViewport({ width: 390, height: 844 });
    await browser.route(/\/api\/auth\/sms\/send$/, route =>
      route.fulfill({ status: 400, json: { detail: "拼图位置有误，请重试" } })
    );
    await app.open("/");
    await screen.getByRole("button", /短信/).click();
    await screen.getByRole("textbox", /手机号/).fill("10000000000");
    const send = screen.getByRole("button", /发送验证码|获取验证码/);
    await expect(send).toBeVisible();
    const refreshed = browser.waitForResponse(/\/api\/auth\/sms\/start$/);
    await send.click();
    await refreshed;
    const failure = screen.getByText("拼图位置有误，请重试");
    await expect(failure).toBeVisible();
    await screen.getByRole("button", "导入凭证").click();
    await expect(failure).toHaveCount(0);
    await screen.getByRole("button", "短信登录").click();
    await expect(failure).toBeVisible();
    await screen.getByRole("button", "换一张").click();
    await expect(failure).toHaveCount(0);
  });

  test("login via cookie, navigate all core academic & selection flows, verify modals and dark mode", async ({
    app,
    browser,
    screen,
  }) => {
    await app.open("/");

    // 1. Login screen renders cleanly and supports switching tabs (prompt never blocks login)
    await expect(screen.getByText("北科教务")).toBeVisible({ timeout: 10_000 });
    await expect(screen.getByText("体验北科教务客户端")).toHaveCount(0);
    await screen.getByRole("button", "导入凭证").click();
    await screen.getByRole("textbox").fill("SESSION=mock-e2e-session");
    await screen.getByRole("button", "验证并登录").click();

    // 1.5. Web-only client download prompt appears after login and respects "不再提醒" across reloads
    await expect(screen.getByText("体验北科教务客户端")).toBeVisible({ timeout: 10_000 });
    await expect(screen.getByRole("link", /前往下载/)).toBeVisible();
    await screen.getByRole("checkbox", "不再提醒").click();
    await screen.getByRole("button", "继续使用网页版").click();
    await expect(screen.getByText("体验北科教务客户端")).toHaveCount(0);
    await app.open("/");
    await expect(screen.getByText(/^(早安|上午好|下午好|晚上好)，林知行$/)).toBeVisible({ timeout: 10_000 });
    await expect(screen.getByText("体验北科教务客户端")).toHaveCount(0);

    // 2. Today only previews one notice. The sidebar and mobile shortcuts take turns.
    await expect(screen.getByText("第 14 周")).toBeVisible();
    await expect(screen.getByRole("button", /关于开展2026年度本科教学评优的通知/)).toBeVisible();
    await expect(screen.getByText(/学业概览|已获学分|已通过课程|最新教务通知|本科教学工作常规通知/)).toHaveCount(0);
    await expect(screen.getByText(/GPA|绩点|排名|教务暂未公布/)).toHaveCount(0);
    const shortcuts = screen.getByRole("navigation", "教务快捷入口");
    await expect(shortcuts).toHaveCount(0);
    await expect(screen.getByRole("button", "考试安排")).toHaveCount(1);
    await browser.setViewport({ width: 390, height: 844 });
    await expect(shortcuts).toBeVisible();
    await expect(screen.getByRole("button", "考试安排")).toHaveCount(1);
    await browser.setViewport({ width: 1120, height: 760 });
    await expect(shortcuts).toHaveCount(0);

    // Today's drill-downs keep the chosen day and return to the same page.
    await screen.getByRole("button", /周一.*有课/).click();
    await screen.getByRole("button", /操作系统原理.*张明远/).last().click();
    await expect(screen.getByText("授课教师")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await screen.getByRole("button", /关于开展2026年度本科教学评优的通知/).click();
    await expect(screen.getByText("教通知【2026】204号")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await expect(screen.getByRole("button", "查看通知")).toBeVisible();
    await expect(screen.getByRole("button", /操作系统原理.*张明远/).last()).toBeVisible();
    await screen.getByRole("button", "学分明细").click();
    await expect(screen.getByText("学分归属")).toBeVisible();
    await browser.setViewport({ width: 390, height: 844 });
    await screen.getByRole("button", "查看实践教学的学分归属").click();
    await expect(screen.getByText("综合实训")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await browser.setViewport({ width: 1120, height: 680 });

    // 3. Schedule grid + normalized term name (not "-1") + course detail modal
    await screen.getByRole("button", "课表").click();
    await expect(screen.getByText("课程表")).toBeVisible();
    await expect(screen.getByRole("button", /操作系统原理.*张明远/)).toBeVisible({ timeout: 8_000 });
    const courseDetails = screen.getByRole("region", "课程详情");
    await expect(courseDetails).toHaveCount(0);
    await browser.setViewport({ width: 390, height: 844 });
    await screen.getByRole("button", /按日查看|^日$|日视图/).click();
    await browser.setViewport({ width: 1120, height: 680 });
    await expect(courseDetails).toHaveCount(0);
    const firstCourse = screen.getByRole("button", /操作系统原理/);
    await firstCourse.click();
    await expect(screen.getByRole("dialog", "操作系统原理")).toBeVisible();
    await expect(courseDetails).toBeVisible();
    await expect(screen.getByText("授课教师")).toBeVisible();
    await expect(screen.getByText("张明远").last()).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await expect(courseDetails).toHaveCount(0);
    await expect(screen.getByRole("region", "每周课程表")).toBeVisible();
    await expect(firstCourse).toBeFocused();

    const lateCourse = screen.getByRole("button", /夜间观测/);
    await lateCourse.click();
    await expect(screen.getByText("21:10–21:55")).toBeVisible();
    await screen.getByRole("button", "关闭").press("Escape");
    await expect(lateCourse).toBeFocused();
    await screen.getByRole("button", /自主实践/).click();
    await expect(screen.getByText("未排时间")).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    // Quick-jump week picker popover: jump directly to Week 1 and return to current Week 14
    await screen.getByRole("button", "第 14 周").click();
    await expect(screen.getByText("选择教学周")).toBeVisible();
    await screen.getByRole("button", "跳至第 1 周").click();
    await expect(screen.getByRole("button", "第 1 周")).toBeVisible();
    await screen.getByRole("button", "第 1 周").click();
    await screen.getByRole("button", "回到本周").click();
    await expect(screen.getByRole("button", "第 14 周")).toBeVisible();

    // Dedicated schedule sources share the current term, week and detail controls.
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

    // 4. Grades + component breakdown modal
    await screen.getByRole("button", "成绩").click();
    await expect(screen.getByText("成绩查询")).toBeVisible();
    await expect(screen.getByRole("button", /数据结构与算法/)).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("118.5")).toBeVisible();
    await expect(screen.getByText("52 / 0 门")).toBeVisible();
    await expect(screen.getByText("单科排名 8 / 142")).toBeVisible();
    await expect(screen.getByText(/GPA|绩点|专业排名|教务暂未公布/)).toHaveCount(0);
    await screen.getByRole("button", /数据结构与算法/).click();
    await expect(screen.getByText("评分组成明细")).toBeVisible();
    await expect(screen.getByText("平时成绩")).toBeVisible({ timeout: 8_000 });
    await screen.getByRole("button", "关闭").click();

    // 5. Notices + in-app USTB article reader modal
    await screen.getByRole("button", "通知公告").click();
    await expect(screen.getByText("关于开展2026年度本科教学评优的通知")).toBeVisible({
      timeout: 8_000,
    });
    await screen.getByRole("button", /关于开展2026年度本科教学评优的通知/).click();
    await expect(screen.getByText("教通知【2026】204号")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByRole("link", /统计表模板\.docx/)).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    // 6. Calendar
    await screen.getByRole("button", "月度校历").click();
    await expect(screen.getByRole("heading", "月度校历")).toBeVisible();

    // 7. Training progress (with "无" root flattened via queryMkyq) & read-only warnings
    await screen.getByRole("button", "培养方案").click();
    await expect(screen.getByText("培养方案与学业警示")).toBeVisible();
    await expect(screen.getByText("通识教育课程")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("专业教育课程")).toBeVisible();

    await expect(screen.getByText("教务暂未公布")).toBeVisible();

    await screen.getByRole("button", "专业教育课程明细").click();
    await expect(screen.getByText("算法分析")).toBeVisible();
    await screen.getByRole("button", "下一页").click();
    await expect(screen.getByText("工程设计专题")).toBeVisible();
    await screen.getByRole("button", "关闭").click();
    await screen.getByRole("button", "查看实践教学的学分归属").click();
    await expect(screen.getByText("未获得学分")).toBeVisible();
    await expect(screen.getByText("已获得学分")).toBeVisible();
    await expect(screen.getByText("计划内")).toBeVisible();
    await expect(screen.getByText("计划外")).toBeVisible();
    await expect(screen.getByText("归属未注明")).toBeVisible();
    await screen.getByRole("button", "未获得 (1)").click();
    await expect(screen.getByText("综合实训")).toBeVisible();
    await expect(screen.getByText("工程实践与创新")).toHaveCount(0);
    await screen.getByRole("button", "已获得 (2)").click();
    await expect(screen.getByText("工程实践与创新")).toBeVisible();
    await expect(screen.getByText("综合实训")).toHaveCount(0);
    await screen.getByRole("button", "关闭").click();
    await screen.getByRole("button", "查看美育课程的学分归属").click();
    await expect(screen.getByText("暂无课程明细")).toBeVisible();
    await screen.getByRole("button", "关闭").click();

    // 8. Course selection: single-column layout, dynamic methods, already-selected guardrail, and safe preflight check
    await screen.getByRole("button", "选课中心").click();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByRole("button", "查看购物车")).toHaveCount(0);
    await expect(screen.getByText("选课购物车")).toHaveCount(0);
    await expect(screen.getByText("最近操作")).toBeVisible();
    await screen.getByRole("button", /全部日志/).click();
    await expect(screen.getByText("选课操作记录")).toBeVisible();
    await expect(screen.getByRole("button", "操作日志")).toBeFocused();
    await screen.getByRole("button", "可选课程").click();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByRole("button", /待选课程.*3 门/)).toBeVisible();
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
    await expect(screen.getByRole("button", "冲突预检")).toHaveCount(3);
    await expect(screen.getByRole("button", "再次选课")).toHaveCount(0);
    await screen.getByRole("button", "展开选课操作").click();
    await expect(screen.getByRole("button", "再次选课")).toBeVisible();
    await expect(screen.getByRole("button", "冲突预检")).toHaveCount(4);
    await screen.getByRole("button", "冲突预检").nth(3).click();
    await expect(screen.getByText(/预检结果（-9）与已选课程时间存在重叠/)).toBeVisible();
    await screen.getByPlaceholder("课程名 / 代码 / 教师").fill("LAB1");
    await screen.getByRole("button", /创新实践Ⅰ/).click();
    await expect(screen.getByText("历史成绩 合格")).toBeVisible();
    await expect(screen.getByText(/预检结果/)).toHaveCount(0);
    await expect(screen.getByText("未查到对应的修读学期")).toBeVisible();
    await screen.getByPlaceholder("课程名 / 代码 / 教师").fill("");
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible();
    await expect(screen.getByText("创新实践Ⅰ")).toHaveCount(0);
    await screen.getByRole("button", "冲突预检").first().click();
    await expect(screen.getByText(/预检结果（-9）/)).toBeVisible({ timeout: 8_000 });

    await screen.getByRole("combobox", "空闲星期").selectOption("周一");
    await screen.getByRole("combobox", "起始节次").selectOption("第 1 节");
    await screen.getByRole("combobox", "结束节次").selectOption("第 2 节");
    await expect(screen.getByText("周一算法研讨")).toBeVisible();
    await screen.getByRole("button", "清除时间").click();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible();

    // The compact filters share state with desktop and must be recoverable when collapsed.
    await browser.setViewport({ width: 340, height: 740 });
    await screen.getByRole("button", "筛选").click();
    await screen.getByRole("combobox", "空闲星期").selectOption("周一");
    await screen.getByRole("combobox", "起始节次").selectOption("第 1 节");
    await screen.getByRole("combobox", "结束节次").selectOption("第 2 节");
    await expect(screen.getByText("周一算法研讨")).toBeVisible();
    await screen.getByRole("button", /^筛选/).click();
    await screen.getByRole("button", "清除筛选").click();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible();
    await browser.setViewport({ width: 1120, height: 680 });

    // Cart summary follows active selection method; cart submission stops on conflict and never retries a failed write.
    const cart = ["选修课甲", "选修课乙"].map((courseName, i) => ({
      actionId: `mock-action-${i}`, courseName, courseCode: `mock-${i}`, credits: 2,
    }));
    let checks = 0;
    let writes = 0;
    await browser.route(/\/api\/selection\/cart\?.*methodCode=bx-b-b/, route =>
      route.fulfill({ json: { total: 2, totalCredits: 4, items: cart } })
    );
    await browser.route(/\/api\/selection\/cart\?.*methodCode=xx-b-b/, route =>
      route.fulfill({ json: { total: 0, totalCredits: 0, items: [] } })
    );
    await browser.route(/\/api\/selection\/preflight$/, route => {
      const blocked = ++checks === 2;
      return route.fulfill({ json: {
        allowed: !blocked, code: blocked ? "-9" : "1", message: blocked ? "模拟时间冲突" : "通过",
      } });
    });
    await browser.route(/\/api\/selection\/cart\/submit$/, route => {
      writes++;
      return route.fulfill({ status: 503, json: { detail: "模拟提交失败" } });
    });
    await screen.getByRole("button", "专业选修课").click();
    await expect(screen.getByText("2 门 · 4.0 学分")).toHaveCount(0);
    await screen.getByRole("button", "专业必修课").click();
    const cartTab = screen.getByRole("button", /购物车.*2 门 · 4\.0 学分/);
    await expect(cartTab).toBeVisible();
    await cartTab.click();
    await expect(screen.getByText("当前分类购物车共 2 门 · 4.0 学分")).toBeVisible();
    await screen.getByRole("button", "提交购物车").click();
    await screen.getByRole("button", "确认并预检").click();
    await expect(screen.getByText(/模拟时间冲突，购物车未提交/)).toBeVisible();
    expect(checks).toBe(2);
    expect(writes).toBe(0);
    await screen.getByRole("button", "提交购物车").click();
    await screen.getByRole("button", "确认并预检").click();
    await expect(screen.getByText("模拟提交失败")).toBeVisible();
    expect(checks).toBe(4);
    expect(writes).toBe(1);

    // 9. Campus WiFi: passwordless on-campus portal status + remember password + 1-click re-login + forget
    await screen.getByRole("button", "校园网").click();
    await expect(screen.getByText("本机校园网实时状态")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("校内网关已认证")).toBeVisible();
    await expect(screen.getByText("¥ 12.50")).toBeVisible();
    await screen.getByPlaceholder("校园网密码").fill("mock-wifi-pass");
    await screen.getByRole("checkbox", /记住密码/).click();
    await screen.getByRole("button", "登录校园网自助服务").click();
    await expect(screen.getByText("共 2 台")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("MacBook Pro")).toBeVisible();
    await expect(screen.getByText("AA-11-BB-22-CC-33")).toBeVisible();
    await expect(screen.getByRole("cell", "微信充值")).toBeVisible();
    await expect(screen.getByRole("button", "忘记密码")).toBeVisible();
    await app.screenshot("web-wifi");

    // Logout keeps remembered password for 1-click re-login; forgetting clears it
    await screen.getByRole("button", "退出校园网").click();
    await expect(screen.getByText("已加密记住")).toBeVisible({ timeout: 8_000 });
    await screen.getByRole("button", "使用已记住密码登录").click();
    await expect(screen.getByText("共 2 台")).toBeVisible({ timeout: 8_000 });
    await screen.getByRole("button", "忘记密码").click();
    await expect(screen.getByText("已清除记住的校园网密码")).toBeVisible();
    await screen.getByRole("button", "退出校园网").click();
    await expect(screen.getByRole("button", "登录校园网自助服务")).toBeVisible({ timeout: 8_000 });

    // 10. Profile + dark mode toggle
    await screen.getByRole("button", "我的").click();
    await expect(screen.getByText("林知行").last()).toBeVisible();
    await screen.getByRole("button", "深色").click();
  });
});
