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
import { NoticeDetails, formatShortNoticeTime } from "./NoticeDetails";
import { IconChevronRight, IconExternal, IconSearch } from "../components/Icons";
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
              placeholder="筛选本页标题或部门"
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

      <div className={active ? "notice-workspace" : ""}>
        <div className="min-w-0 space-y-4">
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
                    return (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => setActive(n)}
                        aria-expanded={selected}
                        className={cn(
                          "group flex w-full items-start justify-between gap-3 px-5 py-4 text-left transition-colors duration-150 sm:px-6",
                          selected
                            ? "bg-[var(--brand-soft)]"
                            : "hover:bg-[var(--bg-subtle)]/75",
                          index >= 12 && "list-row-deferred"
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div
                            className={cn(
                              "line-clamp-2 text-[15px] font-semibold leading-snug",
                              selected
                                ? "text-[var(--brand-ink)]"
                                : "text-[var(--text-primary)] group-hover:text-[var(--brand-ink)]"
                            )}
                          >
                            {n.title}
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)] tabular-nums">
                            {n.isPinned && <Badge tone="gold">置顶</Badge>}
                            {n.hasAttachment && <Badge>附件</Badge>}
                            <span>{n.sender}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatShortNoticeTime(n.sentAt)}</span>
                            {n.externalUrl && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-0.5 text-[var(--text-muted)]">
                                  <IconExternal size={11} />
                                  <span>原文链接</span>
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <IconChevronRight
                          size={16}
                          className={cn(
                            "mt-1 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5",
                            selected
                              ? "text-[var(--brand-ink)]"
                              : "text-[var(--text-muted)] group-hover:text-[var(--brand-ink)]"
                          )}
                        />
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
            key={active.id}
            active={active}
            onClose={() => setActive(null)}
            onSessionExpired={onSessionExpired}
          />
        )}
      </div>
    </div>
  );
}
