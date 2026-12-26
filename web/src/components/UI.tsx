import {
  Component,
  useCallback,
  useSyncExternalStore,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ErrorInfo,
  type ReactNode,
} from "react";
import * as ProgressPrimitive from "@radix-ui/react-progress";
import { IconAlert, IconCheck, IconClose, IconCopy } from "./Icons";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";

export class PageErrorBoundary extends Component<
  { children: ReactNode; resetKey?: string; onResetHome?: () => void },
  { error: string | null }
> {
  state: { error: string | null } = { error: null };

  static getDerivedStateFromError(err: Error) {
    return { error: err?.message || "页面渲染异常" };
  }

  componentDidUpdate(prevProps: { resetKey?: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Error captured cleanly into UI fallback state.
  }

  render() {
    if (this.state.error) {
      return (
        <div className="space-y-3">
          <ErrorBanner
            message={`页面显示出现异常：${this.state.error}`}
            onRetry={() => this.setState({ error: null })}
          />
          {this.props.onResetHome && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                this.setState({ error: null });
                this.props.onResetHome?.();
              }}
            >
              返回首页
            </Button>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}

// Mount only the active layout, so a hidden sheet cannot trap keyboard focus.
function subscribeToWidth(query: string, notify: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

export function useMedia(query: string) {
  return useSyncExternalStore(
    useCallback((notify: () => void) => subscribeToWidth(query, notify), [query]),
    () => window.matchMedia(query).matches,
    () => false
  );
}

export function DetailPanel({
  children,
  label,
  modal = false,
  onClose,
  className = "",
}: {
  children: ReactNode;
  label: string;
  modal?: boolean;
  onClose: () => void;
  className?: string;
}) {
  const wide = useMedia("(min-width: 64rem)") && !modal;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!wide) return;
    const el = panel.current;
    if (!el) return;
    const bounds = el.getBoundingClientRect();
    if (bounds.top < 0 || bounds.top > window.innerHeight / 3) {
      el.scrollIntoView({ block: "start" });
    }
  }, [wide, label]);
  if (wide) {
    return (
      <section
        ref={panel}
        aria-label={label}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
        className={cn(
          "detail-panel flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-card shadow-card",
          className
        )}
      >
        {children}
      </section>
    );
  }
  return (
    <Modal onClose={onClose} className={cn("flex max-w-xl flex-col p-0", className)}>
      <DialogTitle className="sr-only">{label}</DialogTitle>
      {children}
    </Modal>
  );
}

// Adapted from shadcn/ui Card. The default padding suits a single section.
export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        "min-w-0 rounded-2xl border bg-card p-4 text-foreground shadow-card sm:p-5",
        className
      )}
      {...props}
    />
  );
}

export function SectionTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 not-last:mb-3.5">
      <div className="min-w-0">
        <h2 className="text-base font-semibold leading-snug">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-3 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-[13px] text-[var(--danger-text)]"
    >
      <div className="flex min-w-0 items-center gap-2">
        <IconAlert size={16} className="shrink-0" />
        <span className="min-w-0 break-words">{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-8 shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--danger-text)] transition-[background-color] duration-150 hover:bg-[var(--bg-subtle)]"
        >
          重试
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  detail,
  action,
  compact = false,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-4 text-center ${
        compact ? "py-6" : "py-9"
      }`}
    >
      <p className="text-sm font-medium text-[var(--text-secondary)]">{title}</p>
      {detail && <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">{detail}</p>}
      {action && <div className="mt-3.5 flex justify-center">{action}</div>}
    </div>
  );
}

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      data-slot="skeleton"
      className={cn("ui-skeleton h-4 w-full", className)}
      {...props}
    />
  );
}

export function SkeletonList({
  rows = 4,
  label = "正在加载…",
  className,
}: {
  rows?: number;
  label?: string;
  className?: string;
}) {
  return (
    <div role="status" aria-busy="true" className={cn("space-y-3 p-4 sm:p-5", className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="h-9 w-12 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className={i % 2 === 0 ? "h-4 w-2/3" : "h-4 w-1/2"} />
            <Skeleton className="h-3 w-5/12" />
          </div>
          <Skeleton className="h-5 w-14 shrink-0" />
        </div>
      ))}
    </div>
  );
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand copy below.
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export function CopyButton({
  text,
  label = "复制",
  copiedLabel = "已复制",
  ariaLabel,
  variant = "outline",
  size = "sm",
  className,
}: {
  text: string;
  label?: string;
  copiedLabel?: string;
  ariaLabel?: string;
  variant?: ComponentProps<typeof Button>["variant"];
  size?: ComponentProps<typeof Button>["size"];
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = async () => {
    if (!text) return;
    const ok = await copyTextToClipboard(text);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Button
      variant={variant}
      size={size}
      aria-label={ariaLabel ?? (copied ? copiedLabel : label)}
      onClick={() => void handleCopy()}
      className={className}
    >
      {copied ? (
        <IconCheck size={14} className="text-[var(--ok-text)]" />
      ) : (
        <IconCopy size={14} />
      )}
      {size !== "icon" && <span>{copied ? copiedLabel : label}</span>}
    </Button>
  );
}

export function MetricStrip({
  items,
  className = "",
}: {
  items: {
    label: string;
    value: ReactNode;
    hint?: string;
    tone?: "default" | "brand" | "gold" | "emerald" | "rose";
  }[];
  className?: string;
}) {
  const valueClass: Record<string, string> = {
    default: "text-[var(--text-primary)]",
    brand: "text-[var(--brand-ink)]",
    gold: "text-[var(--gold)]",
    emerald: "text-[var(--ok-text)]",
    rose: "text-[var(--danger-text)]",
  };
  const cols =
    items.length === 2
      ? "grid-cols-2"
      : items.length === 3
        ? "grid-cols-2 sm:grid-cols-3"
        : "grid-cols-2 sm:grid-cols-4";
  return (
    <div
      className={cn(
        "grid overflow-hidden rounded-2xl border bg-card shadow-card",
        cols,
        className
      )}
    >
      {items.map((item, idx) => (
        <div
          key={item.label}
          className={`px-4 py-3.5 ${
            idx > 0 ? "border-l border-[var(--border-subtle)]" : ""
          } ${idx >= 2 ? "max-sm:border-t max-sm:border-[var(--border-subtle)]" : ""} ${
            idx === 2 ? "max-sm:border-l-0" : ""
          }`}
        >
          <div className="text-xs font-medium text-[var(--text-muted)]">{item.label}</div>
          <div
            className={`mt-1 text-[20px] font-semibold leading-tight tabular-nums ${
              valueClass[item.tone ?? "default"]
            }`}
          >
            {item.value}
          </div>
          {item.hint && (
            <div className="mt-1 truncate text-xs text-[var(--text-muted)] tabular-nums">
              {item.hint}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function ProgressBar({
  value,
  max,
  tone = "brand",
  className = "",
  label,
}: {
  value: number;
  max: number;
  tone?: "brand" | "gold" | "emerald" | "amber" | "rose";
  className?: string;
  label?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const fillClass: Record<string, string> = {
    brand: "bg-[var(--brand)]",
    gold: "bg-[#D99B16] dark:bg-[#F3C252]",
    emerald: "bg-emerald-600 dark:bg-emerald-400",
    amber: "bg-amber-500 dark:bg-amber-400",
    rose: "bg-rose-600 dark:bg-rose-400",
  };
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      aria-label={label}
      value={Math.round(pct)}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-track)]", className)}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(
          "h-full w-full rounded-full motion-safe:transition-transform motion-safe:duration-200",
          fillClass[tone]
        )}
        style={{ transform: `translateX(-${100 - pct}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className = "",
}: {
  children: ReactNode;
  tone?: "neutral" | "indigo" | "brand" | "gold" | "emerald" | "amber" | "rose";
  className?: string;
}) {
  const styles: Record<string, string> = {
    neutral: "border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
    indigo: "border-[var(--brand-soft-border)] bg-[var(--brand-soft)] text-[var(--brand-ink)]",
    brand: "border-[var(--brand-soft-border)] bg-[var(--brand-soft)] text-[var(--brand-ink)]",
    gold: "border-[var(--gold-border)] bg-[var(--gold-soft)] text-[var(--gold)]",
    emerald: "border-[var(--ok-border)] bg-[var(--ok-soft)] text-[var(--ok-text)]",
    amber: "border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn-text)]",
    rose: "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-text)]",
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium leading-4 ${styles[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Modal({
  busy = false,
  onClose,
  children,
  className,
}: {
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className={className} aria-busy={busy || undefined}>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function ModalCloseButton({
  onClick,
  buttonRef,
  className,
}: {
  onClick: () => void;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
  className?: string;
}) {
  return (
    <Button
      ref={buttonRef}
      variant="ghost"
      size="icon"
      onClick={onClick}
      aria-label="关闭"
      className={className}
    >
      <IconClose size={19} />
    </Button>
  );
}
