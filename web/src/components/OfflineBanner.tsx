import { Alert } from "@mantine/core";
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
    <Alert
      role="status"
      variant="light"
      color="orange"
      radius={16}
      className={cn(
        "border border-[var(--warn-border)] bg-[var(--warn-soft)] text-xs text-[var(--warn-text)]",
        compact ? "px-3.5 py-2" : "px-4 py-2.5",
        className
      )}
      styles={{ body: { width: "100%" }, message: { color: "inherit" } }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <IconWifiOff size={15} className="shrink-0" />
          <span className="min-w-0 break-words font-medium">
            {message}
            {updatedAt ? `（更新于 ${updatedAt}）` : ""}
          </span>
        </div>
        {onRetry && !loading && (
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="min-h-7.5 shrink-0 border-[var(--warn-border)] bg-[var(--bg-surface)]/90 text-[var(--warn-text)]"
          >
            {retryLabel}
          </Button>
        )}
      </div>
    </Alert>
  );
}
