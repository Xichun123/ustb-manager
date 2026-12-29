import { useRef, useState, type ReactNode } from "react";
import { Checkbox } from "@mantine/core";
import { IconExternal } from "./Icons";
import { Button } from "./ui/button";
import { Modal, ModalCloseButton, ModalTitle } from "./UI";

export const CLIENT_RELEASES_URL =
  "https://github.com/Xichun123/ustb-manager/releases/latest";
export const DISMISS_STORAGE_KEY = "ustb_web_download_prompt_dismissed_v1";
export const SESSION_DISMISS_KEY = "ustb_web_download_prompt_closed_session";
export const CLIENT_DOWNLOAD_DESCRIPTION =
  "本机直连学校、凭据本地加密保存，支持离线看课表；前往发布页下载对应安装包。";

export type ClientPlatform = "macos" | "windows" | "linux" | "android" | "ios" | "other";

export interface PlatformCopy {
  ctaLabel: string;
  tip: string;
}

export function detectClientPlatform(
  userAgent: string,
  maxTouchPoints = 0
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

export function ClientDownloadContent({
  title,
  platform,
  onClose,
  footer,
}: {
  title: string;
  platform: ClientPlatform;
  onClose: () => void;
  footer?: ReactNode;
}) {
  const copy = getPlatformCopy(platform);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <img
            src="/icon-192.png"
            alt=""
            width={44}
            height={44}
            className="size-11 shrink-0 rounded-2xl object-cover shadow-xs ring-1 ring-black/8 dark:ring-white/12"
          />
          <ModalTitle>{title}</ModalTitle>
        </div>
        <ModalCloseButton onClick={onClose} />
      </div>

      <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
        {CLIENT_DOWNLOAD_DESCRIPTION}
      </p>

      <div className="space-y-3 pt-1">
        <a
          href={CLIENT_RELEASES_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-solid)] px-4 text-sm font-medium text-white transition-[background-color] duration-150 ease-out hover:bg-[var(--brand-solid-hover)]"
        >
          <span>{copy.ctaLabel}</span>
          <IconExternal size={15} />
        </a>
        {footer}
      </div>
    </div>
  );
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
    <Modal onClose={handleClose} size={440}>
      <ClientDownloadContent
        title="体验北科教务客户端"
        platform={platform}
        onClose={handleClose}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-h-11 items-center md:min-h-0">
              <Checkbox
                label="不再提醒"
                size="sm"
                radius="sm"
                checked={dontRemind}
                onChange={(e) => {
                  dontRemindRef.current = e.currentTarget.checked;
                  setDontRemind(e.currentTarget.checked);
                }}
                styles={{
                  body: { alignItems: "center" },
                  label: { color: "var(--text-secondary)", fontSize: "13px", cursor: "pointer" },
                }}
              />
            </div>

            <Button variant="outline" onClick={handleClose}>
              继续使用网页版
            </Button>
          </div>
        }
      />
    </Modal>
  );
}
