import { test } from "@e2e-dev/desktop";
import { expect } from "e2e";

test.describe("macOS Desktop App", { platforms: ["macos"] }, () => {
  test("launches USTB Manager window, logs in via isolated mock, and renders core UI", async ({
    app,
    screen,
    desktop,
  }) => {
    await app.open();
    const wins = await desktop.windows();
    expect(wins.length).toBeGreaterThanOrEqual(1);

    // Wait for WKWebView React login UI to finish rendering (no blank-frame false pass)
    await expect(screen.getByRole("radio", "导入凭证")).toBeVisible({ timeout: 12_000 });
    await screen.getByRole("radio", "导入凭证").tap();

    const box = screen.getByRole("textbox").first();
    await expect(box).toBeVisible({ timeout: 5_000 });
    await box.tap();
    await box.fill("SESSION=mock-mac-e2e");
    await screen.getByRole("button", "验证并登录").tap();

    await expect(screen.getByText(/^(早安|上午好|下午好|晚上好)，林知行$/)).toBeVisible({ timeout: 12_000 });
    await expect(screen.getByText("体验北科教务客户端")).toHaveCount(0);
    await expect(screen.getByText("第 14 周")).toBeVisible();
    await expect(screen.getByRole("button", /关于开展2026年度本科教学评优的通知/)).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText(/学业概览|最新教务通知|已获学分|已通过课程/)).toHaveCount(0);
    await app.screenshot("mac-today");
    await expect(screen.getByText(/GPA|绩点|排名|教务暂未公布/)).toHaveCount(0);
    await screen.getByRole("radio", "学业").tap();
    await expect(screen.getByText("通过 / 未通过")).toBeVisible();
    await expect(screen.getByText("118.5")).toBeVisible();
    await expect(screen.getByText("52 / 0 门")).toBeVisible();
    // WKWebView exposes table cells in both row and column accessibility trees.
    const grade = screen.getByRole("button", /数据结构与算法.*单科排名 8 \/ 142/).first();
    await expect(grade).toBeVisible();
    await expect(screen.getByText(/GPA|绩点|专业排名|教务暂未公布/)).toHaveCount(0);
    await grade.tap();
    await expect(screen.getByText("平时成绩（30%）")).toBeVisible();
    await expect(screen.getByText("单科排名 8 / 142").first()).toBeVisible();
    await screen.getByRole("button", "关闭").tap();
    await screen.getByRole("radio", "日程").tap();
    await expect(screen.getByRole("button", "课表")).toBeVisible();
    await screen.getByRole("button", "课表").tap();
    await screen.getByRole("radio", "推荐课表").tap();
    await expect(screen.getByRole("button", /材料力学/)).toBeVisible();
    await expect(screen.getByRole("button", /专业英语/)).toBeVisible();
    await expect(screen.getByRole("button", /体育选修/)).toHaveCount(0);
    await screen.getByRole("radio", "购物车课表").tap();
    await screen.getByRole("button", /大学摄影/).tap();
    await expect(screen.getByText("08:00–09:35")).toBeVisible();
    await screen.getByRole("button", "关闭").tap();
    await screen.getByRole("checkbox", "同时显示已选课").tap();
    await expect(screen.getByRole("button", /操作系统原理.*已选/)).toBeVisible();
    await screen.getByRole("radio", "个人课表").tap();
    const lateCourse = screen.getByRole("button", /夜间观测/);
    await expect(screen.getByRole("button", /操作系统原理.*张明远/)).toBeVisible();
    await expect(screen.getByText("授课教师")).toHaveCount(0);
    await app.screenshot("mac-schedule");
    await screen.getByRole("button", "第 14 周").tap();
    await expect(screen.getByText("选择教学周")).toBeVisible();
    await screen.getByRole("button", "跳至第 1 周").tap();
    await expect(screen.getByRole("button", "第 1 周")).toBeVisible();
    await screen.getByRole("button", "第 1 周").tap();
    await screen.getByRole("button", "回到本周").tap();
    await expect(screen.getByRole("button", "第 14 周")).toBeVisible();
    await screen.getByText(/夜间观测/).first().scrollIntoView({ timeout: 5_000 });
    await lateCourse.tap();
    await expect(screen.getByText("21:10–21:55")).toBeVisible();
    await screen.getByRole("button", "关闭").tap();
    await screen.getByRole("radio", "学业").tap();
    await screen.getByRole("button", "培养方案").tap();
    await screen.getByRole("button", "专业教育课程明细").tap();
    await expect(screen.getByText("算法分析")).toBeVisible();
    await screen.getByRole("button", "关闭").tap();
    await screen.getByRole("button", "查看实践教学的学分归属").tap();
    await expect(screen.getByText("计划外")).toBeVisible();
    await screen.getByRole("button", "关闭").tap();
    await screen.getByRole("radio", "选课").tap();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible();
    await expect(screen.getByRole("button", "查看购物车")).toHaveCount(0);
    await expect(screen.getByRole("button", /全部日志/)).toBeVisible();
    await screen.getByRole("button", /^筛选/).tap();
    await expect(screen.getByRole("combobox", "空闲星期")).toBeVisible();
    await screen.getByRole("button", "完成").tap();
    await expect(screen.getByText("未通过")).toBeVisible();
    await screen.getByRole("button", /待选课程/).tap();
    await screen.getByRole("button", /本次已选/).tap();
    await expect(screen.getByText("曾修读")).toBeVisible();
    await screen.getByRole("button", /已修通过/).tap();
    await screen.getByRole("button", /数据结构与算法/).tap();
    await expect(screen.getByText("课程代码 CS201")).toBeVisible();
    await screen.getByRole("button", "展开选课操作").tap();
    await expect(screen.getByRole("button", "再次选课")).toBeVisible();
    await screen.getByRole("radio", "校园").tap();
    await expect(screen.getByText("本机校园网实时状态")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("校内网关已认证")).toBeVisible();
    await expect(screen.getByRole("checkbox", /记住密码/)).toBeVisible();
    await app.screenshot("mac-wifi");
  });
});
