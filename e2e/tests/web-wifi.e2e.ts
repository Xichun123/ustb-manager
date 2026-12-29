import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { loginFast } from "./helpers/auth";

test.describe("Web Campus WiFi & Mobile Layout", () => {
  test("P0-3: first off-campus visit to #wifi switches to WebVPN immediately while direct probe hangs", async ({
    app,
    browser,
    screen,
  }) => {
    let directHits = 0;
    let webvpnHits = 0;
    let releaseDirect: (() => void) | null = null;
    const directHold = new Promise<void>((resolve) => {
      releaseDirect = resolve;
    });

    await browser.route(/\/api\/wifi\/login\/start$/, async (route) => {
      const payload = route.request.postData
        ? (JSON.parse(route.request.postData) as { preferMode?: string })
        : {};
      if (payload.preferMode === "webvpn") {
        webvpnHits++;
        await route.fulfill({
          json: {
            token: "mock-webvpn-token",
            mode: "webvpn",
            captchaRequired: true,
            captchaBase64:
              "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          },
        });
        return;
      }
      directHits++;
      // Hang from the very first direct probe (simulating off-campus timeout) to verify
      // WifiLoginCard renders immediately without being blocked behind the page skeleton.
      await Promise.race([directHold, new Promise((r) => setTimeout(r, 8_000))]);
      try {
        await route.abort();
      } catch {
        // Request may already be cancelled by client AbortController
      }
    });

    try {
      await app.open("/#wifi");
      await expect(screen.getByRole("heading", "登录校园网自助服务")).toBeVisible({
        timeout: 4_000,
      });
      await expect(
        screen.getByText(/正在连接校内直连通道… 若在校外可直接切换至「校外 WebVPN」/)
      ).toBeVisible({ timeout: 4_000 });

      const webvpnBtn = screen.getByRole("button", "校外 WebVPN");
      await expect(webvpnBtn).toBeEnabled();
      const switchStart = Date.now();
      await webvpnBtn.click();

      await expect(
        screen.getByText("使用校园网账号密码，经学校 WebVPN 自动完成双步认证。")
      ).toBeVisible({
        timeout: 3_000,
      });
      await expect(screen.getByRole("textbox", "图形验证码")).toBeVisible({
        timeout: 3_000,
      });
      expect(Date.now() - switchStart).toBeLessThan(3_000);
      expect(directHits).toBe(1);
      expect(webvpnHits).toBe(1);

      await screen.getByRole("textbox", "上网账号").fill("U202400001");
      await screen.getByPlaceholder("校园网密码").fill("mock-pass");
      await screen.getByRole("textbox", "图形验证码").fill("1234");
      await expect(screen.getByRole("button", "登录校园网自助服务")).toBeEnabled();
    } finally {
      releaseDirect?.();
    }
  });

  test("WiFi portal, remember-password flow, 3-year bill switch, MAC unbind confirm (no retry), mobile 390px layout & dark mode", async ({
    app,
    browser,
    screen,
  }) => {
    await loginFast(app, browser, "/#wifi");

    // 1. Campus WiFi portal + dynamic captcha escalation on retry + login with remembered password
    await expect(screen.getByText("本机校园网实时状态")).toBeVisible({ timeout: 10_000 });
    await expect(screen.getByText("校内网关已认证")).toBeVisible();
    await expect(screen.getByText("¥ 12.50")).toBeVisible();

    const startPayloads: Array<{ preferMode?: string; prevToken?: string }> = [];
    let simulatedCaptchaGate = true;
    await browser.route(/\/api\/wifi\/login\/start$/, async (route) => {
      const payload = route.request.postData
        ? (JSON.parse(route.request.postData) as { preferMode?: string; prevToken?: string })
        : {};
      startPayloads.push(payload);
      if (payload.prevToken) {
        await route.fulfill({
          json: {
            token: "escalated-captcha-token",
            mode: "direct",
            captchaRequired: true,
            captchaBase64:
              "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          },
        });
        return;
      }
      await route.continue();
    });
    await browser.route(/\/api\/wifi\/login\/verify$/, async (route) => {
      if (simulatedCaptchaGate) {
        simulatedCaptchaGate = false;
        await route.fulfill({ status: 400, json: { detail: "请输入验证码" } });
        return;
      }
      await route.continue();
    });

    await screen.getByPlaceholder("校园网密码").fill("mock-wifi-pass");
    await screen.getByRole("checkbox", /记住密码/).click();
    await screen.getByRole("button", "登录校园网自助服务").click();

    // Failed attempt surfaces real Dr.COM tip and immediately reveals captcha input using prevToken
    await expect(screen.getByText("请输入验证码")).toBeVisible({ timeout: 5_000 });
    await expect(screen.getByRole("textbox", "图形验证码")).toBeVisible({ timeout: 5_000 });
    expect(startPayloads.some((p) => Boolean(p.prevToken))).toBe(true);

    // Clear route mocks and complete real backend login on fresh challenge
    await browser.unrouteAll();
    await screen.getByRole("button", "刷新图形验证码").click();
    await expect(screen.getByRole("button", "登录校园网自助服务")).toBeEnabled({ timeout: 5_000 });
    await screen.getByRole("button", "登录校园网自助服务").click();

    await expect(screen.getByText("共 2 台")).toBeVisible({ timeout: 8_000 });
    await expect(screen.getByText("MacBook Pro")).toBeVisible();
    await expect(screen.getByText("AA-11-BB-22-CC-33")).toBeVisible();
    await expect(screen.getByRole("button", "忘记密码")).toBeVisible();

    // 2. Switch to "账单与充值" tab: verify payment history & bill year switcher
    await screen.getByRole("tab", "账单与充值").click();
    await expect(screen.getByRole("cell", "微信充值")).toBeVisible();
    const thisYear = new Date().getFullYear();
    const prevYear = thisYear - 1;
    const yearSelect = screen.getByRole("combobox", "选择账单年份");
    await expect(screen.getByRole("cell", `${thisYear}-11`)).toBeVisible();
    await yearSelect.selectOption(`${prevYear} 年`);
    await expect(screen.getByRole("cell", `${prevYear}-11`)).toBeVisible({ timeout: 8_000 });
    await yearSelect.selectOption(`${thisYear} 年`);
    await expect(screen.getByRole("cell", `${thisYear}-11`)).toBeVisible({ timeout: 8_000 });

    // 3. Switch back to "设备管理" tab: MAC unbind requires confirmation dialog and never auto-retries
    await screen.getByRole("tab", "设备管理").click();
    const unbindPayloads: Array<{ mac?: string }> = [];
    await browser.route(/\/api\/wifi\/unbind$/, (route) => {
      const payload = route.request.postData
        ? (JSON.parse(route.request.postData) as { mac?: string })
        : {};
      unbindPayloads.push(payload);
      if (unbindPayloads.length === 1) {
        return route.fulfill({ status: 503, json: { detail: "模拟解绑超时" } });
      }
      return route.continue();
    });

    await screen.getByRole("button", "解绑").first().click();
    await expect(screen.getByText("确认解绑设备")).toBeVisible();
    await expect(screen.getByText("AA-11-BB-22-CC-33").last()).toBeVisible();
    await screen.getByRole("button", "确认解绑").click();
    await expect(screen.getByText("模拟解绑超时")).toBeVisible();
    expect(unbindPayloads.length).toBe(1);
    expect(unbindPayloads[0]).toEqual({ mac: "AA-11-BB-22-CC-33" });

    // Second manual attempt hits real Go core CSRF + mock unbindmac and succeeds
    await screen.getByRole("button", "解绑").first().click();
    await screen.getByRole("button", "确认解绑").click();
    await expect(screen.getByText("已解绑设备 AA-11-BB-22-CC-33")).toBeVisible({ timeout: 8_000 });
    expect(unbindPayloads.length).toBe(2);
    await browser.unrouteAll();

    // 4. Logout preserves remembered password for 1-click re-login; forgetting removes it
    await screen.getByRole("button", "退出校园网").click();
    await expect(screen.getByText("已加密记住")).toBeVisible({ timeout: 8_000 });
    await screen.getByRole("button", "使用已记住密码登录").click();
    await expect(screen.getByText("共 2 台")).toBeVisible({ timeout: 8_000 });
    await screen.getByRole("button", "忘记密码").click();
    await expect(screen.getByText("清除已记住的校园网密码？")).toBeVisible();
    await screen.getByRole("button", "确认清除").click();
    await expect(screen.getByText("已清除记住的校园网密码")).toBeVisible();
    await screen.getByRole("button", "退出校园网").click();
    await expect(screen.getByRole("button", "登录校园网自助服务")).toBeVisible({ timeout: 8_000 });

    // 5. Mobile 390x844 bottom navigation never overlaps scrollable main content; Profile has download entry & dark mode
    await browser.setViewport({ width: 390, height: 844 });
    const mobileNav = screen.getByRole("navigation", "底部导航");
    await expect(mobileNav).toBeVisible();
    const layoutMetrics = await browser.evaluate(() => {
      const main = document.querySelector("main[data-scroll-container]");
      const nav = document.querySelector('nav[aria-label="底部导航"]');
      if (!main || !nav) return { ok: false, mainBottom: 0, navTop: 0, navHeight: 0 };
      const mr = main.getBoundingClientRect();
      const nr = nav.getBoundingClientRect();
      return {
        ok: mr.bottom <= nr.top + 1 && nr.height >= 56 && nr.bottom <= window.innerHeight + 1,
        mainBottom: mr.bottom,
        navTop: nr.top,
        navHeight: nr.height,
      };
    });
    expect(layoutMetrics.ok).toBe(true);

    await screen.getByRole("button", "我的").click();
    await expect(screen.getByText("林知行").last()).toBeVisible();
    await screen.getByRole("button", "深色").click();
    const isDark = await browser.evaluate(() =>
      document.documentElement.classList.contains("dark")
    );
    expect(isDark).toBe(true);
  });
});
