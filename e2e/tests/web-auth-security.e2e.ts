import http from "node:http";
import zlib from "node:zlib";
import { test } from "@e2e-dev/web";
import { expect } from "e2e";
import { getWebBaseUrl } from "./helpers/auth";

interface RawHTTPResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

function rawRequest(
  baseUrl: string,
  method: string,
  reqPath: string,
  headers: Record<string, string> = {},
  body?: string
): Promise<RawHTTPResponse> {
  return new Promise((resolve, reject) => {
    const target = new URL(reqPath, baseUrl);
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: target.pathname + target.search,
        method,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
          });
        });
      }
    );
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function extractSessionCookie(setCookie: string | string[] | undefined): {
  rawHeader: string;
  value: string;
} | null {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const item of list) {
    const match = /^ustb_session=([^;]*)/.exec(item);
    if (match) return { rawHeader: item, value: match[1] };
  }
  return null;
}

test.describe("Web Auth & Server Security Contract", () => {
  test("enforces security headers, strict CSP, CSRF 403, 404/405 boundaries, gzip+ETag 304, no-store, cookie rotation & logout cleanup", async () => {
    const baseUrl = getWebBaseUrl();

    // 1. Security headers + strict CSP (no 'unsafe-inline' in script-src) + precompressed gzip + ETag 304
    const rootResp = await rawRequest(baseUrl, "GET", "/", {
      "Accept-Encoding": "gzip",
    });
    expect(rootResp.status).toBe(200);
    expect(rootResp.headers["x-content-type-options"]).toBe("nosniff");
    expect(rootResp.headers["x-frame-options"]).toBe("DENY");
    expect(rootResp.headers["referrer-policy"]).toBe("no-referrer");
    expect(String(rootResp.headers["permissions-policy"] || "")).toContain("camera=()");
    expect(rootResp.headers["cross-origin-opener-policy"]).toBe("same-origin");

    const csp = String(rootResp.headers["content-security-policy"] || "");
    const scriptSrc = csp
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("script-src "));
    expect(scriptSrc).toBeTruthy();
    expect(scriptSrc!).toContain("'self'");
    expect(scriptSrc!).not.toContain("'unsafe-inline'");
    expect(scriptSrc!).not.toContain("'unsafe-eval'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");

    expect(rootResp.headers["content-encoding"]).toBe("gzip");
    expect(String(rootResp.headers["vary"] || "")).toContain("Accept-Encoding");
    const etag = String(rootResp.headers["etag"] || "");
    expect(etag.length).toBeGreaterThan(2);
    const html = zlib.gunzipSync(rootResp.body).toString("utf8");
    expect(html.toLowerCase()).toContain("<!doctype html>");

    const notModified = await rawRequest(baseUrl, "GET", "/", {
      "Accept-Encoding": "gzip",
      "If-None-Match": etag,
    });
    expect(notModified.status).toBe(304);
    expect(notModified.body.length).toBe(0);

    // 2. Static & reserved route boundaries: 404 for directory/dotfile/missing asset/OpenAPI, 405 for POST on SPA
    for (const badPath of [
      "/assets/",
      "/.keep",
      "/assets/missing.js",
      "/openapi.yaml",
      "/openapi.json",
      "/schemas/RuntimeInfo.json",
    ]) {
      const resp = await rawRequest(baseUrl, "GET", badPath);
      expect(resp.status).toBe(404);
    }

    const postSpa = await rawRequest(baseUrl, "POST", "/schedule", {
      Origin: baseUrl,
      "Sec-Fetch-Site": "same-origin",
    });
    expect(postSpa.status).toBe(405);

    // 3. Health & readiness JSON probes
    for (const probe of ["/healthz", "/readyz"]) {
      const resp = await rawRequest(baseUrl, "GET", probe);
      expect(resp.status).toBe(200);
      expect(String(resp.headers["content-type"] || "")).toContain("application/json");
      expect(String(resp.headers["cache-control"] || "")).toContain("no-store");
    }

    // 4. Cross-site CSRF protection rejects cross-site POST /api/auth/logout with 403
    const csrfResp = await rawRequest(baseUrl, "POST", "/api/auth/logout", {
      Origin: "https://evil.example",
      "Sec-Fetch-Site": "cross-site",
      "Content-Type": "application/json",
    });
    expect(csrfResp.status).toBe(403);

    // 5. All /api/* endpoints enforce Cache-Control: private, no-store
    for (const apiPath of ["/api/runtime", "/api/auth/status"]) {
      const resp = await rawRequest(baseUrl, "GET", apiPath);
      expect(resp.status).toBe(200);
      expect(resp.headers["cache-control"]).toBe("private, no-store");
    }

    // 6. Session fixation protection (token rotation on login) & cookie clear on logout
    const fixedToken = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const loginResp = await rawRequest(
      baseUrl,
      "POST",
      "/api/auth/cookie",
      {
        "Content-Type": "application/json",
        Cookie: `ustb_session=${fixedToken}`,
        Origin: baseUrl,
        "Sec-Fetch-Site": "same-origin",
      },
      JSON.stringify({ cookie: "SESSION=mock-security-e2e" })
    );
    expect(loginResp.status).toBe(200);
    expect(loginResp.headers["cache-control"]).toBe("private, no-store");

    const rotated = extractSessionCookie(loginResp.headers["set-cookie"]);
    expect(rotated).not.toBeNull();
    expect(rotated!.value.length).toBeGreaterThanOrEqual(32);
    expect(rotated!.value).not.toBe(fixedToken);
    expect(rotated!.rawHeader.toLowerCase()).toContain("httponly");
    expect(rotated!.rawHeader.toLowerCase()).toContain("samesite=lax");

    const profileWithRotated = await rawRequest(baseUrl, "GET", "/api/profile", {
      Cookie: `ustb_session=${rotated!.value}`,
    });
    expect(profileWithRotated.status).toBe(200);
    expect(profileWithRotated.headers["cache-control"]).toBe("private, no-store");

    const profileWithFixed = await rawRequest(baseUrl, "GET", "/api/profile", {
      Cookie: `ustb_session=${fixedToken}`,
    });
    expect(profileWithFixed.status).toBe(401);

    const logoutResp = await rawRequest(baseUrl, "POST", "/api/auth/logout", {
      Cookie: `ustb_session=${rotated!.value}`,
      Origin: baseUrl,
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json",
    });
    expect(logoutResp.status).toBe(200);
    const cleared = extractSessionCookie(logoutResp.headers["set-cookie"]);
    expect(cleared).not.toBeNull();
    expect(cleared!.value).toBe("");
    expect(cleared!.rawHeader.toLowerCase()).toMatch(/max-age=0|expires=thu, 01 jan 1970/);

    const profileAfterLogout = await rawRequest(baseUrl, "GET", "/api/profile", {
      Cookie: `ustb_session=${rotated!.value}`,
    });
    expect(profileAfterLogout.status).toBe(401);
  });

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
