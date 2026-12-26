import { Modal, ModalCloseButton } from "../components/UI";
import {
  CLIENT_RELEASES_URL,
  detectClientPlatform,
  getPlatformCopy,
} from "../components/WebDownloadPrompt";
import { IconExternal } from "../components/Icons";
import { Button } from "../components/ui/button";
import { DialogTitle } from "../components/ui/dialog";

export function ClientDownloadDialog({ onClose }: { onClose: () => void }) {
  const platform =
    typeof navigator !== "undefined"
      ? detectClientPlatform(navigator.userAgent, navigator.maxTouchPoints ?? 0)
      : "other";
  const copy = getPlatformCopy(platform);

  return (
    <Modal onClose={onClose} className="w-full max-w-[440px]">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/icon-192.png"
              alt=""
              width={44}
              height={44}
              className="size-11 shrink-0 rounded-xl object-cover shadow-xs ring-1 ring-black/10 dark:ring-white/12"
            />
            <div className="min-w-0">
              <DialogTitle className="text-[17px] font-semibold leading-snug text-[var(--text-primary)]">
                下载北科教务客户端
              </DialogTitle>
              <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
                支持 macOS、Windows、Linux 与 Android
              </p>
            </div>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>

        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
          客户端由本机直连学校，登录凭据加密保存在设备上。离线时也能查看已同步的课表。
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">{copy.tip}</p>

        <div className="flex flex-col gap-2 pt-1">
          <a
            href={CLIENT_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white transition-[background-color] duration-150 hover:bg-[var(--brand-hover)]"
          >
            <span>{copy.ctaLabel}</span>
            <IconExternal size={15} />
          </a>
          <Button variant="outline" onClick={onClose} className="w-full">
            关闭
          </Button>
        </div>
      </div>
    </Modal>
  );
}
