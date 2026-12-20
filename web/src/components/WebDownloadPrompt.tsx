import { useId, useRef, useState } from "react";
import { IconCheck, IconExternal } from "./Icons";
import { Modal, ModalCloseButton } from "./UI";

export const CLIENT_RELEASES_URL =
  "https://github.com/Xichun123/ustb-manager/releases/latest";
export const DISMISS_STORAGE_KEY = "ustb_web_download_prompt_dismissed_v1";
export const SESSION_DISMISS_KEY = "ustb_web_download_prompt_closed_session";

export type ClientPlatform = "macos" | "windows" | "linux" | "android" | "ios" | "other";

export interface PlatformCopy {
  ctaLabel: string;
  tip: string;
}

const BENEFITS = [
  {
    title: "本机直连学校系统",
    detail: "会话凭据仅加密保存在当前设备，长期使用更省心",
  },
  {
    title: "课表离线随时可看",
    detail: "无网络或教室信号较弱时，仍可快速查阅已同步课表",
  },
  {
    title: "校园网内网直连",
    detail: "实时读取本机网关流量余额，支持记住密码免重复输入",
  },
] as const;

export function detectClientPlatform(
  userAgent: string,
  maxTouchPoints = 0,
): ClientPlatform {
  const ua = userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1)) {
    return "ios";
  }
  if (/Android/i.test(ua)) return "android";
  if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
  if (/Windows/i.test(ua)) return "windows";
  if (/Linux/i.test(ua)) return "linux";
  return "other";
}

export function getPlatformCopy(platform: ClientPlatform): PlatformCopy {
  switch (platform) {
    case "macos":
      return {
        ctaLabel: "前往下载 macOS 版",
        tip: "在 GitHub 发布页按设备芯片选择对应的 .dmg 安装包。",
      };
    case "windows":
      return {
        ctaLabel: "前往下载 Windows 版",
        tip: "在 GitHub 发布页下载 .exe 安装程序或便携包。",
      };
    case "android":
      return {
        ctaLabel: "前往下载 Android 版",
        tip: "在 GitHub 发布页下载 .apk 文件即可安装使用。",
      };
    case "linux":
      return {
        ctaLabel: "前往下载 Linux 版",
        tip: "在 GitHub 发布页选择 .deb、.rpm 或 .tar.gz 安装包。",
      };
    default:
      return {
        ctaLabel: "前往下载客户端",
        tip: "在 GitHub 发布页选择对应系统的安装包。",
      };
  }
}

function readStorage(storage: Storage | null | undefined, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage: Storage | null | undefined, key: string, value: string): void {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore storage write errors in restricted privacy contexts.
  }
}

export function shouldShowWebDownloadPrompt(options: {
  mode?: string;
  authenticated?: boolean;
  platform: ClientPlatform;
  localStorage?: Storage | null;
  sessionStorage?: Storage | null;
}): boolean {
  if (options.mode !== "web-server" || !options.authenticated) return false;
  if (options.platform === "ios") return false;
  if (readStorage(options.localStorage, DISMISS_STORAGE_KEY) === "1") return false;
  if (readStorage(options.sessionStorage, SESSION_DISMISS_KEY) === "1") return false;
  return true;
}

function getBrowserPlatform(): ClientPlatform {
  if (typeof navigator === "undefined") return "other";
  return detectClientPlatform(navigator.userAgent, navigator.maxTouchPoints ?? 0);
}

/**
 * Standalone web-only outer overlay prompting newly signed-in browser users
 * to try the native desktop/Android client. Never renders in client-direct mode.
 */
export function WebDownloadPrompt({
  mode,
  authenticated,
}: {
  mode?: string;
  authenticated?: boolean;
}) {
  const titleId = useId();
  const [platform] = useState<ClientPlatform>(getBrowserPlatform);
  const [dismissed, setDismissed] = useState(false);
  const [dontRemind, setDontRemind] = useState(false);
  const dontRemindRef = useRef(false);

  const visible =
    !dismissed &&
    shouldShowWebDownloadPrompt({
      mode,
      authenticated,
      platform,
      localStorage: typeof window !== "undefined" ? window.localStorage : null,
      sessionStorage: typeof window !== "undefined" ? window.sessionStorage : null,
    });

  if (!visible) return null;

  const copy = getPlatformCopy(platform);

  const handleClose = () => {
    if (typeof window !== "undefined") {
      writeStorage(window.sessionStorage, SESSION_DISMISS_KEY, "1");
      if (dontRemindRef.current) {
        writeStorage(window.localStorage, DISMISS_STORAGE_KEY, "1");
      }
    }
    setDismissed(true);
  };

  return (
    <Modal labelledBy={titleId} onClose={handleClose} className="w-full max-w-[440px]">
      <div className="-mx-3 -my-1 max-h-[calc(86dvh-2.25rem)] overflow-x-hidden overflow-y-auto px-3 py-1">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/icon-192.png"
              alt=""
              className="h-11 w-11 shrink-0 rounded-xl object-cover shadow-xs ring-1 ring-black/10 dark:ring-white/12"
            />
            <div className="min-w-0">
              <h1
                id={titleId}
                className="text-[17px] font-semibold leading-snug text-[var(--text-primary)]"
              >
                体验北科教务客户端
              </h1>
              <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
                支持 macOS、Windows、Linux 与 Android
              </p>
            </div>
          </div>
          <ModalCloseButton onClick={handleClose} />
        </div>

        <ul className="mt-4 space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
          {BENEFITS.map((item) => (
            <li key={item.title} className="flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--brand-soft)] text-[var(--brand-ink)]"
              >
                <IconCheck size={12} />
              </span>
              <div className="min-w-0 text-[13px] leading-relaxed">
                <span className="font-semibold text-[var(--text-primary)]">{item.title}</span>
                <span className="text-[var(--text-secondary)]">：{item.detail}</span>
              </div>
            </li>
          ))}
        </ul>

        <p className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[13px] leading-relaxed text-[var(--text-secondary)] dark:bg-[#111928]">
          {copy.tip}
        </p>

        <div className="mt-5">
          <a
            href={CLIENT_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            autoFocus
            onClick={handleClose}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white transition-[background-color] duration-150 hover:bg-[var(--brand-hover)]"
          >
            <span>{copy.ctaLabel}</span>
            <IconExternal size={15} />
          </a>

          <div className="mt-2.5 flex items-center justify-between gap-3">
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-[13px] text-[var(--text-secondary)] select-none hover:text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={dontRemind}
                onChange={(e) => {
                  dontRemindRef.current = e.target.checked;
                  setDontRemind(e.target.checked);
                }}
                className="h-4 w-4 cursor-pointer rounded accent-[var(--brand)]"
              />
              <span>不再提醒</span>
            </label>

            <button
              type="button"
              onClick={handleClose}
              className="-mr-2 min-h-10 rounded-lg px-2 text-[13px] font-medium text-[var(--text-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              继续使用网页版
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
