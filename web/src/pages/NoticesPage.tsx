import { useEffect, useMemo, useState } from "react";
import { TextInput } from "@mantine/core";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type NoticeItem,
  type NoticePage,
} from "../lib/transport";
import { Badge, Card, EmptyState, ErrorBanner, SkeletonList } from "../components/UI";
import { SubHeader } from "../components/SubHeader";
import { OfflineBanner } from "../components/OfflineBanner";
import { PaginationBar } from "../components/PaginationBar";
import { NoticeDetails, formatNoticeDate } from "./NoticeDetails";
import { IconChevronRight, IconSearch } from "../components/Icons";
import { cn } from "../lib/utils";

export function NoticesPage({
  onBack,
  onSessionExpired,
}: {
  onBack: () => void;
  onSessionExpired: () => void;
}) {
  const [pageNum, setPageNum] = useState(1);
  const [query, setQuery] = useState("");
  const [data, setData] = useState<NoticePage | null>(null);
  const [active, setActive] = useState<NoticeItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setActive(null);

    void api
      .getNotices(pageNum, 20, { signal: controller.signal })
      .then((notices) => {
        if (!controller.signal.aborted) setData(notices);
      })
      .catch((cause) => {
        if (controller.signal.aborted || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) {
          onSessionExpired();
          return;
        }
        setError(getErrorMessage(cause, "暂时无法读取通知"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [pageNum, attempt, onSessionExpired]);

  const totalPages =
    data && data.pageSize > 0 ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const filteredItems = useMemo(() => {
    const items = data?.items ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (n) => n.title.toLowerCase().includes(q) || n.sender.toLowerCase().includes(q)
    );
  }, [data, query]);

  return (
    <div className="space-y-4 sm:space-y-5">
      <SubHeader
        title="通知公告"
        subtitle={data ? `共 ${data.total} 条教务通知` : "教务处与院系最新公告"}
        onBack={onBack}
        right={
          <div className="w-full sm:w-64">
            <TextInput
              type="search"
              aria-label="筛选本页通知"
              size="sm"
              radius="lg"
              leftSection={<IconSearch size={15} className="text-[var(--text-muted)]" />}
              value={query}
              onChange={(e) => {
                setQuery(e.currentTarget.value);
                setActive(null);
              }}
              placeholder="搜索本页通知"
            />
          </div>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {data?.offline && (
        <OfflineBanner
          compact
          message="当前通知列表来自离线缓存。"
          onRetry={() => setAttempt((n) => n + 1)}
          loading={loading}
        />
      )}

      <div className="space-y-4">
        {!error && (
          <Card className="overflow-hidden p-0!">
            {loading ? (
              <SkeletonList rows={6} label="正在加载通知…" />
            ) : filteredItems.length === 0 ? (
              <div className="p-6">
                <EmptyState title={query.trim() ? "本页无匹配通知" : "暂无教务通知"} />
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {filteredItems.map((n, index) => {
                  const selected = active?.id === n.id;
                  const sender = n.sender.trim();
                  const dateText = formatNoticeDate(n.sentAt);
                  const mobileMeta = [sender, dateText].filter(Boolean).join(" · ");
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => setActive(n)}
                      className={cn(
                        "group flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors duration-150 sm:gap-6 sm:px-6 sm:py-4",
                        selected
                          ? "bg-[var(--brand-soft)]"
                          : "hover:bg-[var(--bg-subtle)]/65",
                        index >= 12 && "list-row-deferred"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start gap-2 sm:items-center">
                          {n.isPinned && (
                            <Badge tone="gold" className="mt-0.5 sm:mt-0">
                              置顶
                            </Badge>
                          )}
                          <span
                            className={cn(
                              "line-clamp-2 text-[14.5px] font-medium leading-snug sm:line-clamp-1",
                              selected
                                ? "text-[var(--brand-ink)]"
                                : "text-[var(--text-primary)] group-hover:text-[var(--brand-ink)]"
                            )}
                          >
                            {n.title}
                          </span>
                          {n.hasAttachment && (
                            <Badge className="mt-0.5 sm:mt-0">附件</Badge>
                          )}
                        </div>

                        {sender && (
                          <div className="mt-1 hidden text-xs text-[var(--text-muted)] sm:block">
                            {sender}
                          </div>
                        )}
                        {mobileMeta && (
                          <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums sm:hidden">
                            {mobileMeta}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        {dateText && (
                          <span className="hidden text-xs text-[var(--text-muted)] tabular-nums sm:inline">
                            {dateText}
                          </span>
                        )}
                        <IconChevronRight
                          size={15}
                          className={cn(
                            "shrink-0 transition-transform duration-150 group-hover:translate-x-0.5",
                            selected
                              ? "text-[var(--brand-ink)]"
                              : "text-[var(--text-muted)]/70 group-hover:text-[var(--brand-ink)]"
                          )}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        )}

        {!loading && !error && data && (
          <PaginationBar
            page={pageNum}
            totalPages={totalPages}
            label="通知翻页"
            onPageChange={(next) => {
              setQuery("");
              setActive(null);
              setPageNum(next);
            }}
          />
        )}
      </div>

      {active && (
        <NoticeDetails
          modal
          key={active.id}
          active={active}
          onClose={() => setActive(null)}
          onSessionExpired={onSessionExpired}
        />
      )}
    </div>
  );
}
