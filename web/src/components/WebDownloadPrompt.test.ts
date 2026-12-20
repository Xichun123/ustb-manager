import { describe, expect, it } from "vitest";
import {
  CLIENT_RELEASES_URL,
  DISMISS_STORAGE_KEY,
  SESSION_DISMISS_KEY,
  detectClientPlatform,
  getPlatformCopy,
  shouldShowWebDownloadPrompt,
} from "./WebDownloadPrompt";

function makeMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe("WebDownloadPrompt helpers", () => {
  it("points directly to the latest GitHub Releases page", () => {
    expect(CLIENT_RELEASES_URL).toBe(
      "https://github.com/Xichun123/ustb-manager/releases/latest",
    );
  });

  it("detects desktop, Android, and iOS/iPadOS platforms accurately", () => {
    expect(
      detectClientPlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/134.0.0.0",
        0,
      ),
    ).toBe("macos");
    expect(
      detectClientPlatform(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0",
      ),
    ).toBe("windows");
    expect(
      detectClientPlatform(
        "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/134.0.0.0 Mobile",
      ),
    ).toBe("android");
    expect(
      detectClientPlatform("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/134.0.0.0"),
    ).toBe("linux");
    expect(
      detectClientPlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X)"),
    ).toBe("ios");
    // iPadOS Safari reports Macintosh UA with multi-touch points > 1
    expect(
      detectClientPlatform(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15",
        5,
      ),
    ).toBe("ios");
    expect(detectClientPlatform("")).toBe("other");
  });

  it("provides tailored platform CTA labels and installation tips", () => {
    expect(getPlatformCopy("macos").ctaLabel).toBe("前往下载 macOS 版");
    expect(getPlatformCopy("windows").ctaLabel).toBe("前往下载 Windows 版");
    expect(getPlatformCopy("android").ctaLabel).toBe("前往下载 Android 版");
    expect(getPlatformCopy("linux").ctaLabel).toBe("前往下载 Linux 版");
    expect(getPlatformCopy("other").ctaLabel).toBe("前往下载客户端");
  });

  it("only prompts authenticated web-server users on supported platforms unless dismissed", () => {
    const emptyLocal = makeMemoryStorage();
    const emptySession = makeMemoryStorage();

    expect(
      shouldShowWebDownloadPrompt({
        mode: "web-server",
        authenticated: true,
        platform: "macos",
        localStorage: emptyLocal,
        sessionStorage: emptySession,
      }),
    ).toBe(true);

    // Never prompt in native client-direct apps
    expect(
      shouldShowWebDownloadPrompt({
        mode: "client-direct",
        authenticated: true,
        platform: "macos",
        localStorage: emptyLocal,
        sessionStorage: emptySession,
      }),
    ).toBe(false);

    // Never prompt before authentication
    expect(
      shouldShowWebDownloadPrompt({
        mode: "web-server",
        authenticated: false,
        platform: "windows",
        localStorage: emptyLocal,
        sessionStorage: emptySession,
      }),
    ).toBe(false);

    // Never auto-prompt iOS users since there is no iOS installer
    expect(
      shouldShowWebDownloadPrompt({
        mode: "web-server",
        authenticated: true,
        platform: "ios",
        localStorage: emptyLocal,
        sessionStorage: emptySession,
      }),
    ).toBe(false);

    // Respect permanent "不再提醒" in localStorage
    expect(
      shouldShowWebDownloadPrompt({
        mode: "web-server",
        authenticated: true,
        platform: "macos",
        localStorage: makeMemoryStorage({ [DISMISS_STORAGE_KEY]: "1" }),
        sessionStorage: emptySession,
      }),
    ).toBe(false);

    // Respect current-session dismissal in sessionStorage
    expect(
      shouldShowWebDownloadPrompt({
        mode: "web-server",
        authenticated: true,
        platform: "android",
        localStorage: emptyLocal,
        sessionStorage: makeMemoryStorage({ [SESSION_DISMISS_KEY]: "1" }),
      }),
    ).toBe(false);

    // Gracefully survive restricted Storage access errors
    const brokenStorage = {
      getItem() {
        throw new Error("SecurityError");
      },
    } as unknown as Storage;
    expect(
      shouldShowWebDownloadPrompt({
        mode: "web-server",
        authenticated: true,
        platform: "linux",
        localStorage: brokenStorage,
        sessionStorage: brokenStorage,
      }),
    ).toBe(true);
  });
});
