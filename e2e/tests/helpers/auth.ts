import type { Screen } from "@e2e-dev/core";
import type { Browser } from "@e2e-dev/web";
import { expect } from "e2e";

export interface WebAppHandle {
  open(path?: string): Promise<void>;
  screenshot(name?: string): Promise<string>;
}

const DOWNLOAD_PROMPT_DISMISS_KEY = "ustb_web_download_prompt_dismissed_v1";

export function getWebBaseUrl(): string {
  return process.env.E2E_WEB_URL || "http://127.0.0.1:18090";
}

/**
 * Installs a lightweight clipboard stub so CopyButton tests succeed reliably in headless browsers.
 */
export async function installClipboardMock(browser: Browser): Promise<void> {
  await browser.addInitScript(() => {
    const store: { text: string } = { text: "" };
    (window as unknown as { __e2eClipboard?: { text: string } }).__e2eClipboard = store;
    const clipboard = {
      writeText: async (text: string) => {
        store.text = text;
      },
      readText: async () => store.text,
    };
    try {
      Object.defineProperty(navigator, "clipboard", {
        value: clipboard,
        configurable: true,
      });
    } catch {
      // Fallback if browser already exposes a non-configurable clipboard
    }
  });
}

/**
 * Authenticates via the real Go cmd/web /api/auth/cookie endpoint, installs the server-issued
 * HttpOnly session cookie into the isolated browser context, suppresses the already-tested
 * web download prompt, and opens the target route directly for fast parallel execution.
 */
export async function loginFast(
  app: WebAppHandle,
  browser: Browser,
  targetPath = "/",
  cookie = "SESSION=mock-e2e-session"
): Promise<void> {
  const baseUrl = getWebBaseUrl();
  const resp = await fetch(`${baseUrl}/api/auth/cookie`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: baseUrl,
      "Sec-Fetch-Site": "same-origin",
    },
    body: JSON.stringify({ cookie }),
  });
  if (!resp.ok) {
    throw new Error(`loginFast failed with HTTP ${resp.status}: ${await resp.text()}`);
  }
  const setCookie = resp.headers.get("set-cookie") || "";
  const match = /ustb_session=([^;]+)/.exec(setCookie);
  if (!match) {
    throw new Error(`loginFast did not receive ustb_session cookie: ${setCookie}`);
  }

  await browser.setCookies([
    {
      name: "ustb_session",
      value: match[1],
      url: baseUrl,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await browser.addInitScript((key: string) => {
    try {
      window.localStorage.setItem(key, "1");
    } catch {
      // ignore
    }
  }, DOWNLOAD_PROMPT_DISMISS_KEY);

  await app.open(targetPath);
}

/**
 * Interactive UI cookie login helper (kept for flows that explicitly exercise LoginPage).
 */
export async function loginViaCookie(
  app: WebAppHandle,
  screen: Screen,
  options?: {
    cookie?: string;
    dismissDownloadPrompt?: boolean;
    rememberDismiss?: boolean;
  }
): Promise<void> {
  const cookie = options?.cookie ?? "SESSION=mock-e2e-session";
  const dismissPrompt = options?.dismissDownloadPrompt ?? true;
  const rememberDismiss = options?.rememberDismiss ?? true;

  await app.open("/");
  await expect(screen.getByText("北科教务")).toBeVisible({ timeout: 10_000 });
  await screen.getByRole("button", "导入凭证").click();
  await screen.getByRole("textbox").fill(cookie);
  await screen.getByRole("button", "验证并登录").click();

  if (dismissPrompt) {
    await expect(screen.getByText("体验北科教务客户端")).toBeVisible({ timeout: 10_000 });
    if (rememberDismiss) {
      await screen.getByRole("checkbox", "不再提醒").click();
    }
    await screen.getByRole("button", "继续使用网页版").click();
    await expect(screen.getByText("体验北科教务客户端")).toHaveCount(0);
  }

  await expect(screen.getByText(/^(早安|上午好|下午好|晚上好)，林知行$/)).toBeVisible({
    timeout: 10_000,
  });
}
