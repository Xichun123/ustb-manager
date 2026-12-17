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
    await expect(screen.getByRole("button", "导入凭证")).toBeVisible({ timeout: 12_000 });
    await screen.getByRole("button", "导入凭证").tap();

    const box = screen.getByRole("textbox").first();
    await expect(box).toBeVisible({ timeout: 5_000 });
    await box.tap();
    await box.fill("SESSION=mock-mac-e2e");
    await screen.getByRole("button", "验证并登录").tap();

    await expect(screen.getByText("你好，林知行")).toBeVisible({ timeout: 12_000 });
    await expect(screen.getByRole("button", "课表")).toBeVisible();
    await screen.getByRole("button", "校园网").tap();
    await expect(screen.getByText("本机校园网实时状态")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("校内网关已认证")).toBeVisible();
    await app.screenshot("mac-wifi");
  });
});
