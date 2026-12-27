import { test } from "@e2e-dev/web";
import { expect } from "e2e";

test.describe("Web Auth Browser Flows", () => {
  test("SMS error survives auto puzzle refresh & tab switch, supports guest WiFi shortcut, Enter submit, download prompt & logout", async ({
    app,
    browser,
    screen,
  }) => {
    // 1. FB-001: SMS failure survives automatic puzzle refresh and per-method tab switching until manual retry
    await browser.setViewport({ width: 390, height: 844 });
    await browser.route(/\/api\/auth\/sms\/send$/, (route) =>
      route.fulfill({ status: 400, json: { detail: "拼图位置有误，请重试" } })
    );
    await app.open("/");
    await expect(screen.getByText("北科教务")).toBeVisible({ timeout: 10_000 });
    await expect(screen.getByText("体验北科教务客户端")).toHaveCount(0);

    await screen.getByRole("radio", /短信/).click();
    await screen.getByRole("textbox", /手机号/).fill("10000000000");
    const send = screen.getByRole("button", /发送验证码|获取验证码/);
    await expect(send).toBeVisible();
    const refreshed = browser.waitForResponse(/\/api\/auth\/sms\/start$/);
    await send.click();
    await refreshed;

    const failure = screen.getByText("拼图位置有误，请重试");
    await expect(failure).toBeVisible();
    await screen.getByRole("radio", "导入凭证").click();
    await expect(failure).toHaveCount(0);
    await screen.getByRole("radio", "短信登录").click();
    await expect(failure).toBeVisible();
    await screen.getByRole("button", "换一张").click();
    await expect(failure).toHaveCount(0);

    // SMS verify form submits via Enter key
    await browser.route(/\/api\/auth\/sms\/verify$/, (route) =>
      route.fulfill({ status: 400, json: { detail: "模拟短信验证码错误" } })
    );
    const codeInput = screen.getByRole("textbox", /短信验证码/);
    await codeInput.fill("123456");
    await codeInput.press("Enter");
    await expect(screen.getByText("模拟短信验证码错误")).toBeVisible();
    await browser.unrouteAll();

    // 2. Login page footer shortcut: check Campus WiFi without logging in to BYYT, then return to BYYT login
    await screen.getByRole("button", "仅查看校园网状态").click();
    await expect(screen.getByText("本机校园网实时状态")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("校内网关已认证")).toBeVisible();
    await screen.getByRole("button", "登录教务").first().click();
    await expect(screen.getByRole("radio", "导入凭证")).toBeVisible({ timeout: 8_000 });

    // 3. Desktop Cookie login via Ctrl/Meta+Enter shortcut + web-only client download prompt persistence
    await browser.setViewport({ width: 1120, height: 760 });
    await screen.getByRole("radio", "导入凭证").click();
    const cookieBox = screen.getByRole("textbox");
    await cookieBox.fill("SESSION=mock-e2e-session");
    await cookieBox.press("ControlOrMeta+Enter");

    await expect(screen.getByText("体验北科教务客户端")).toBeVisible({ timeout: 10_000 });
    await expect(screen.getByRole("link", /前往下载/)).toBeVisible();
    await screen.getByRole("checkbox", "不再提醒").click();
    await screen.getByRole("button", "继续使用网页版").click();
    await expect(screen.getByText("体验北科教务客户端")).toHaveCount(0);

    await app.open("/");
    await expect(screen.getByText(/^(早安|上午好|下午好|晚上好)，林知行$/)).toBeVisible({
      timeout: 10_000,
    });
    await expect(screen.getByText("体验北科教务客户端")).toHaveCount(0);

    // 4. Logout from ProfilePage clears session and returns to login screen
    await screen.getByRole("button", "我的").click();
    await expect(screen.getByText("林知行").last()).toBeVisible();
    await screen.getByRole("button", "下载多端客户端").click();
    await expect(screen.getByText("下载北科教务客户端")).toBeVisible();
    await screen.getByRole("button", "关闭").first().click();

    await screen.getByRole("button", "退出教务登录").click();
    await screen.getByRole("button", "确认退出").click();
    await expect(screen.getByRole("radio", "导入凭证")).toBeVisible({ timeout: 10_000 });
  });
});
