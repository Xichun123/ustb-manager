import { describe, expect, it } from "vitest";
import {
  DISMISS_STORAGE_KEY,
  SESSION_DISMISS_KEY,
  detectClientPlatform,
  shouldShowWebDownloadPrompt,
} from "./WebDownloadPrompt";

const store = (entries: Record<string, string> = {}) =>
  ({ getItem: (k: string) => entries[k] ?? null }) as Storage;

describe("WebDownloadPrompt helpers", () => {
  it("detects desktop, Android, and iOS/iPadOS platforms accurately", () => {
    const cases: [string, number | undefined, string][] = [
      ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/134", 0, "macos"],
      ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/134", 0, "windows"],
      ["Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile", 0, "android"],
      ["Mozilla/5.0 (X11; Linux x86_64) Chrome/134", 0, "linux"],
      ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_3 like Mac OS X)", 5, "ios"],
      // iPadOS Safari reports Macintosh UA with multi-touch points > 1
      ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", 5, "ios"],
      ["", 0, "other"],
    ];
    for (const [ua, touch, want] of cases) {
      expect(detectClientPlatform(ua, touch)).toBe(want);
    }
  });

  it("gates auto-prompt by runtime mode, auth, platform support, dismissal, and storage errors", () => {
    const broken = {
      getItem() {
        throw new Error("SecurityError");
      },
    } as unknown as Storage;

    const base = {
      mode: "web-server" as const,
      authenticated: true,
      platform: "macos" as const,
      localStorage: store(),
      sessionStorage: store(),
    };
    expect(shouldShowWebDownloadPrompt(base)).toBe(true);
    expect(shouldShowWebDownloadPrompt({ ...base, mode: "client-direct" })).toBe(false);
    expect(shouldShowWebDownloadPrompt({ ...base, authenticated: false })).toBe(false);
    expect(shouldShowWebDownloadPrompt({ ...base, platform: "ios" })).toBe(false);
    expect(
      shouldShowWebDownloadPrompt({ ...base, localStorage: store({ [DISMISS_STORAGE_KEY]: "1" }) }),
    ).toBe(false);
    expect(
      shouldShowWebDownloadPrompt({
        ...base,
        sessionStorage: store({ [SESSION_DISMISS_KEY]: "1" }),
      }),
    ).toBe(false);
    expect(
      shouldShowWebDownloadPrompt({ ...base, localStorage: broken, sessionStorage: broken }),
    ).toBe(true);
  });
});
