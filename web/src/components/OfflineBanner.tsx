import { IconWifiOff } from "./Icons";
import { Button } from "./ui/button";
import { cn } from "../lib/utils";

export interface OfflineBannerProps {
  message?: string;
  updatedAt?: string;
  retryLabel?: string;
  loading?: boolean;
  compact?: boolean;
  onRetry?: () => void;
  className?: string;
}

export function OfflineBanner({
  message = "当前显示离线缓存内容，部分数据可能已更新。",
  updatedAt,
  retryLabel = "重试",
  loading = false,
  compact = false,
  onRetry,
  className,
}: OfflineBannerProps) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-center justify-between gap-2.5 rounded-xl border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs text-[var(--warn-text)]",
        compact ? "px-3 py-2" : "px-3.5 py-2.5",
        className
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <IconWifiOff size={15} className="shrink-0" />
        <span className="min-w-0 break-words">
          {message}
          {updatedAt ? `（更新于 ${updatedAt}）` : ""}
        </span>
      </div>
      {onRetry && !loading && (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="min-h-8 shrink-0 border-[var(--warn-border)] bg-[var(--bg-surface)]/85 text-[var(--warn-text)] hover:bg-[var(--bg-surface)]"
        >
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
