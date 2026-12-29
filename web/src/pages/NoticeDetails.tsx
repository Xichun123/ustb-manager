import { useEffect, useState } from "react";
import { Alert } from "@mantine/core";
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

export function formatNoticeDate(raw?: string): string {
  if (!raw) return "";
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim());
  return match ? match[1] : raw.trim();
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

  const rawBody = active.content || article?.content || "";
  const paragraphs = rawBody
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <DetailPanel
      modal={modal}
      size={680}
      label={active.title}
      onClose={onClose}
      className={
        url
          ? "min-h-[20rem] max-h-[min(82dvh,48rem)]"
          : "max-h-[min(82dvh,48rem)]"
      }
    >
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6 sm:py-5">
        <div className="min-w-0 flex-1">
          {article?.docNumber && (
            <div className="mb-2">
              <Badge tone="gold">{article.docNumber}</Badge>
            </div>
          )}
          <h2 className="text-lg font-bold leading-snug tracking-tight text-[var(--text-primary)] wrap-anywhere">
            {active.title}
          </h2>
          <p className="mt-1.5 text-xs text-[var(--text-muted)] tabular-nums">
            {[active.sender, formatShortNoticeTime(active.sentAt)].filter(Boolean).join(" · ")}
          </p>
        </div>
        <ModalCloseButton onClick={onClose} />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 pb-6 sm:px-6 sm:py-5 sm:pb-7">
        {articleLoading ? (
          <SkeletonList rows={4} label="正在加载通知原文…" className="px-0 py-2" />
        ) : articleError ? (
          <Alert
            variant="light"
            color="orange"
            radius={16}
            className="border border-[var(--warn-border)] bg-[var(--warn-soft)] px-4 py-3 text-xs text-[var(--warn-text)]"
            styles={{ message: { color: "inherit" } }}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="wrap-anywhere">{articleError}</span>
              <Button size="sm" variant="outline" onClick={() => setAttempt((count) => count + 1)}>
                重试
              </Button>
            </div>
          </Alert>
        ) : paragraphs.length > 0 ? (
          <div className="max-w-[65ch] space-y-4 text-[15.5px] leading-[1.75] text-[var(--text-primary)] wrap-anywhere">
            {paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>
        ) : (
          <p className="text-[15.5px] leading-[1.75] text-[var(--text-muted)]">
            该通知无正文文本
          </p>
        )}

        {article && article.links.length > 0 && (
          <div className="mt-6 space-y-2 rounded-2xl bg-[var(--bg-subtle)]/80 p-4">
            <div className="text-xs font-semibold text-[var(--text-secondary)]">文中链接与附件</div>
            <div className="space-y-1">
              {article.links.map((lk) => (
                <a
                  key={lk.url}
                  href={lk.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="-mx-2 flex min-h-11 items-center gap-2 rounded-xl px-2 py-2 text-sm font-medium text-[var(--brand-ink)] wrap-anywhere transition-colors duration-150 ease-out hover:bg-[var(--bg-hover)]/60 hover:underline"
                >
                  <IconExternal size={14} className="shrink-0" />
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
        <div className="flex shrink-0 items-center justify-end border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)]/45 px-4 py-3.5 sm:px-6">
          <a
            href={active.externalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[var(--brand-solid)] px-4 text-xs font-semibold text-white transition-[background-color] duration-150 ease-out hover:bg-[var(--brand-solid-hover)] md:min-h-9.5"
          >
            <span>浏览器查看原文</span>
            <IconExternal size={13} />
          </a>
        </div>
      )}
    </DetailPanel>
  );
}
