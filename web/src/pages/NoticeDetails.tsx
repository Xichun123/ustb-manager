import { useEffect, useState } from "react";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type NoticeArticle,
  type NoticeItem,
} from "../lib/transport";
import { Badge, DetailPanel, ModalCloseButton, SkeletonList } from "../components/UI";
import { Button } from "../components/ui/button";
import { IconExternal } from "../components/Icons";

export function formatShortNoticeTime(raw?: string): string {
  if (!raw) return "";
  const match = /^(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?/.exec(raw.trim());
  if (!match) return raw;
  return match[2] ? `${match[1]} ${match[2]}` : match[1];
}

export function NoticeDetails({
  active,
  modal,
  onClose,
  onSessionExpired,
}: {
  active: NoticeItem;
  modal?: boolean;
  onClose: () => void;
  onSessionExpired?: () => void;
}) {
  const url = active.content ? undefined : active.externalUrl;
  const [article, setArticle] = useState<NoticeArticle | null>(null);
  const [articleLoading, setArticleLoading] = useState(Boolean(url));
  const [articleError, setArticleError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    setArticleLoading(true);
    setArticleError(undefined);
    void api
      .getNoticeArticle(url, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setArticle(response);
      })
      .catch((error) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        if (isSessionExpiredError(error)) {
          onSessionExpired?.();
          return;
        }
        setArticleError(getErrorMessage(error, "暂时无法加载通知原文"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setArticleLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [url, attempt, onSessionExpired]);

  return (
    <DetailPanel
      modal={modal}
      label={active.title}
      onClose={onClose}
      className={url ? "h-[min(82dvh,46rem)]" : undefined}
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
        <div className="min-w-0 flex-1">
          {article?.docNumber && (
            <div className="mb-1.5">
              <Badge tone="gold">{article.docNumber}</Badge>
            </div>
          )}
          <h2 className="text-lg font-semibold leading-snug">{active.title}</h2>
          <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
            {[active.sender, formatShortNoticeTime(active.sentAt)].filter(Boolean).join(" · ")}
          </p>
        </div>
        <ModalCloseButton onClick={onClose} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 pb-6">
        {articleLoading ? (
          <SkeletonList rows={4} label="正在加载通知原文…" className="px-0 py-2" />
        ) : articleError ? (
          <div className="rounded-xl border border-[var(--warn-border)] bg-[var(--warn-soft)] px-4 py-3 text-xs leading-relaxed text-[var(--warn-text)]">
            {articleError}
            <Button
              size="sm"
              variant="outline"
              className="ml-2"
              onClick={() => setAttempt((count) => count + 1)}
            >
              重试
            </Button>
          </div>
        ) : (
          <div className="max-w-[65ch] whitespace-pre-wrap text-[15px] leading-[1.85]">
            {active.content || article?.content || "该通知无正文文本"}
          </div>
        )}

        {article && article.links.length > 0 && (
          <div className="mt-5 space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/80 p-3.5">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">文中链接与附件</div>
            <div className="space-y-1.5">
              {article.links.map((lk) => (
                <a
                  key={lk.url}
                  href={lk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 break-words text-sm font-medium text-[var(--brand-ink)] hover:underline"
                >
                  <IconExternal size={13} className="shrink-0" />
                  <span>{lk.label}</span>
                </a>
              ))}
            </div>
          </div>
        )}

        {active.hasAttachment && (
          <div className="mt-3 text-xs text-[var(--text-muted)]">
            该通知包含教务系统附件，如需下载可在教务系统网页端查看。
          </div>
        )}
      </div>
      {active.externalUrl && (
        <div className="flex shrink-0 items-center justify-end border-t border-[var(--border-strong)] bg-[var(--bg-subtle)]/55 px-5 py-3">
          <a
            href={active.externalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[var(--brand)] px-4 text-xs font-medium text-white transition-[background-color] duration-150 hover:bg-[var(--brand-hover)]"
          >
            <span>浏览器查看原文</span>
            <IconExternal size={13} />
          </a>
        </div>
      )}
    </DetailPanel>
  );
}
