import type { Browser } from "@e2e-dev/web";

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
