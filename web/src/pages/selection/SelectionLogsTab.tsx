import { useEffect, useState } from "react";
import {
  api,
  isAbortError,
  isSessionExpiredError,
  type SelectionLogItem,
} from "../../lib/transport";
import { logBadgeTone } from "../../lib/selection";
import { Badge, Card, EmptyState, SkeletonList } from "../../components/UI";
import { Button } from "../../components/ui/button";
import { IconChevronRight } from "../../components/Icons";

export function RecentOperation({
  onOpen,
  onSessionExpired,
}: {
  onOpen: () => void;
  onSessionExpired: () => void;
}) {
  const [recent, setRecent] = useState<SelectionLogItem>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    void api.querySelectionLogs({ signal: controller.signal }).then(
      (logs) => {
        if (active) setRecent(logs[0]);
      },
      (err) => {
        if (!active || isAbortError(err)) return;
        if (isSessionExpiredError(err)) {
          onSessionExpired();
          return;
        }
        setFailed(true);
      }
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, [onSessionExpired]);

  if (!recent && !failed) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 px-1 text-sm text-muted-foreground sm:flex-nowrap sm:gap-3">
      <span className="shrink-0">最近操作</span>
      {recent ? (
        <>
          <span className="order-3 w-full truncate font-medium text-foreground sm:order-none sm:w-auto sm:min-w-0">
            {recent.courseName || recent.courseCode}
          </span>
          <Badge tone={logBadgeTone(recent.action)}>{recent.action || "记录"}</Badge>
          {recent.time && (
            <span className="hidden shrink-0 text-xs tabular-nums sm:inline">
              {recent.time}
            </span>
          )}
        </>
      ) : (
        <span className="min-w-0 flex-1 text-xs">暂时无法获取操作记录</span>
      )}
      <Button
        variant="ghost"
        className="ml-auto min-h-11 shrink-0 gap-1 px-0 hover:bg-transparent hover:text-secondary-foreground"
        onClick={onOpen}
      >
        全部日志 <IconChevronRight size={15} />
      </Button>
    </div>
  );
}

export function SelectionLogsTab({
  loading,
  logs,
}: {
  loading: boolean;
  logs: SelectionLogItem[];
}) {
  return (
    <Card className="overflow-hidden p-0!">
      <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] sm:px-5">
        选课操作记录{logs.length > 0 ? ` · 共 ${logs.length} 条` : ""}
      </div>
      {loading ? (
        <SkeletonList rows={4} label="正在加载操作日志…" />
      ) : logs.length === 0 ? (
        <div className="p-5">
          <EmptyState compact title="暂无操作记录" />
        </div>
      ) : (
        <div className="divide-y divide-[var(--border-subtle)]">
          {logs.map((l, idx) => (
            <div
              key={`${l.time}-${l.courseCode}-${idx}`}
              className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <Badge tone={logBadgeTone(l.action)}>{l.action || "记录"}</Badge>
                <span className="truncate font-medium text-[var(--text-primary)]">
                  {l.courseName || l.courseCode}
                </span>
              </div>
              <span className="shrink-0 text-xs text-[var(--text-muted)] tabular-nums">
                {l.time}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
