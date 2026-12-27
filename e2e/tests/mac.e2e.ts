import { test } from "@e2e-dev/desktop";
import { expect } from "e2e";

test.describe("macOS Desktop App", { platforms: ["macos"] }, () => {
  test("launches USTB Manager window, logs in via MyGo IPC mock, and renders core workspaces", async ({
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

    // Native client-direct Today view must never show web client-download prompt
    await expect(screen.getByText(/^(早安|上午好|下午好|晚上好)，林知行$/)).toBeVisible({
      timeout: 12_000,
    });
    await expect(screen.getByText("体验北科教务客户端")).toHaveCount(0);
    await expect(screen.getByText("第 14 周")).toBeVisible();
    await app.screenshot("mac-today");

    // Top-level workspace smoke via real MyGo IPC bridge
    await screen.getByRole("radio", "学业").tap();
    await expect(screen.getByText("118.5")).toBeVisible();
    await screen.getByRole("button", /数据结构与算法/).first().tap();
    await expect(screen.getByText("教务总评成绩")).toBeVisible({ timeout: 5_000 });
    await expect(screen.getByRole("button", "关闭")).toHaveCount(1);
    await app.screenshot("mac-grades-modal");
    await screen.getByRole("button", "关闭").tap();
    await expect(screen.getByText("教务总评成绩")).toHaveCount(0);

    await screen.getByRole("button", "培养方案").tap();
    await expect(screen.getByRole("button", /学业警示/)).toBeVisible({ timeout: 5_000 });
    await screen.getByRole("button", /学业警示/).tap();
    await expect(screen.getByText(/尚未公布该学期的学业警示结果/)).toBeVisible({ timeout: 5_000 });
    await app.screenshot("mac-warning-modal");
    await screen.getByRole("button", "关闭").tap();

    await screen.getByRole("radio", "日程").tap();
    await screen.getByRole("button", "课表").tap();
    await expect(screen.getByRole("button", /操作系统原理.*张明远/)).toBeVisible();
    await app.screenshot("mac-schedule");

    await screen.getByRole("radio", "选课").tap();
    await expect(screen.getByText("分布式系统设计与实践")).toBeVisible();

    // Native client local campus WiFi portal detection
    await screen.getByRole("radio", "校园").tap();
    await expect(screen.getByText("本机校园网实时状态")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("校内网关已认证")).toBeVisible();
    await expect(screen.getByRole("checkbox", /记住密码/)).toBeVisible();
    await app.screenshot("mac-wifi");
  });
});
