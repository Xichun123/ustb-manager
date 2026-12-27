import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ErrorInfo,
  type ReactNode,
} from "react";
import {
  ActionIcon,
  Alert,
  Badge as MantineBadge,
  Drawer,
  Modal as MantineModal,
  Paper,
  Progress,
  Skeleton as MantineSkeleton,
} from "@mantine/core";
import { IconAlert, IconCheck, IconClose, IconCopy } from "./Icons";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

const DialogKindContext = createContext<"modal" | "drawer">("modal");

export function ModalTitle({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const kind = useContext(DialogKindContext);
  if (kind === "drawer") {
    return (
      <Drawer.Title
        className={cn(
          "text-lg font-semibold leading-snug tracking-tight text-[var(--text-primary)]",
          className
        )}
      >
        {children}
      </Drawer.Title>
    );
  }
  return (
    <MantineModal.Title
      className={cn(
        "text-lg font-semibold leading-snug tracking-tight text-[var(--text-primary)]",
        className
      )}
    >
      {children}
    </MantineModal.Title>
  );
}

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
    // Captured cleanly into UI fallback state.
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
  size = 576,
  onClose,
  className = "",
}: {
  children: ReactNode;
  label: string;
  modal?: boolean;
  size?: string | number;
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
          "detail-panel apple-surface flex min-w-0 flex-col overflow-hidden",
          className
        )}
      >
        {children}
      </section>
    );
  }

  return (
    <Modal
      onClose={onClose}
      size={size}
      className={cn("flex flex-col overflow-hidden p-0!", className)}
    >
      <ModalTitle className="sr-only">{label}</ModalTitle>
      {children}
    </Modal>
  );
}

export function Card({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <Paper
      data-slot="card"
      data-apple-card="true"
      radius={20}
      className={cn("min-w-0 p-5 text-[var(--text-primary)] sm:p-6", className)}
      {...props}
    >
      {children}
    </Paper>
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
    <div className="flex items-center justify-between gap-3 not-last:mb-4">
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold leading-snug tracking-tight text-[var(--text-primary)]">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">{subtitle}</p>
        )}
      </div>
      {action}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Alert
      role="alert"
      variant="light"
      color="red"
      radius={16}
      className="border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-[var(--danger-text)]"
      styles={{ body: { width: "100%" }, message: { color: "inherit" } }}
    >
      <div className="flex items-center justify-between gap-3 text-[13px]">
        <div className="flex min-w-0 items-center gap-2.5">
          <IconAlert size={16} className="shrink-0" />
          <span className="min-w-0 break-words font-medium">{message}</span>
        </div>
        {onRetry && (
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="min-h-8 shrink-0 border-[var(--danger-border)] bg-[var(--bg-surface)] text-[var(--danger-text)]"
          >
            重试
          </Button>
        )}
      </div>
    </Alert>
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
      className={cn(
        "rounded-2xl bg-[var(--bg-subtle)]/65 px-5 text-center",
        compact ? "py-7" : "py-11"
      )}
    >
      <p className="text-sm font-medium text-[var(--text-secondary)]">{title}</p>
      {detail && (
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-muted)]">{detail}</p>
      )}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <MantineSkeleton
      aria-hidden="true"
      radius="md"
      className={cn("h-4 w-full", className)}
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
    <div role="status" aria-busy="true" className={cn("space-y-3.5 p-5 sm:p-6", className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3.5">
          <MantineSkeleton height={38} width={48} radius="lg" className="shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <MantineSkeleton height={15} width={i % 2 === 0 ? "62%" : "48%"} radius="md" />
            <MantineSkeleton height={12} width="38%" radius="md" />
          </div>
          <MantineSkeleton height={20} width={52} radius="xl" className="shrink-0" />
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
    <div className={cn("grid overflow-hidden rounded-[20px] bg-card", cols, className)}>
      {items.map((item, idx) => (
        <div
          key={item.label}
          className={cn(
            "px-5 py-4",
            idx > 0 && "border-l border-[var(--border-subtle)]",
            idx >= 2 && "max-sm:border-t max-sm:border-[var(--border-subtle)]",
            idx === 2 && "max-sm:border-l-0"
          )}
        >
          <div className="text-xs font-medium text-[var(--text-muted)]">{item.label}</div>
          <div
            className={cn(
              "mt-1.5 text-[22px] font-bold leading-tight tracking-tight tabular-nums",
              valueClass[item.tone ?? "default"]
            )}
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
  size = "sm",
}: {
  value: number;
  max: number;
  tone?: "brand" | "gold" | "emerald" | "amber" | "rose";
  className?: string;
  label?: string;
  size?: "xs" | "sm" | "md";
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const colorMap: Record<string, string> = {
    brand: "appleBlue",
    gold: "orange",
    emerald: "green",
    amber: "orange",
    rose: "red",
  };
  return (
    <Progress
      aria-label={label}
      value={pct}
      size={size}
      radius="xl"
      color={colorMap[tone]}
      className={cn("w-full bg-[var(--bg-track)]", className)}
      styles={{
        root: { backgroundColor: "var(--bg-track)" },
        section: { transition: "width 240ms cubic-bezier(0.22, 1, 0.36, 1)" },
      }}
    />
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
  const toneStyles: Record<string, string> = {
    neutral: "bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-subtle)]",
    indigo: "bg-[var(--brand-soft)] text-[var(--brand-ink)] border-transparent",
    brand: "bg-[var(--brand-soft)] text-[var(--brand-ink)] border-transparent",
    gold: "bg-[var(--gold-soft)] text-[var(--gold)] border-transparent",
    emerald: "bg-[var(--ok-soft)] text-[var(--ok-text)] border-transparent",
    amber: "bg-[var(--warn-soft)] text-[var(--warn-text)] border-transparent",
    rose: "bg-[var(--danger-soft)] text-[var(--danger-text)] border-transparent",
  };
  return (
    <MantineBadge
      variant="light"
      radius={999}
      size="sm"
      className={cn(
        "h-auto shrink-0 border px-2.5 py-0.5 text-[11px] font-semibold leading-4 normal-case",
        toneStyles[tone],
        className
      )}
      styles={{
        root: { textTransform: "none" },
        label: { overflow: "visible" },
      }}
    >
      {children}
    </MantineBadge>
  );
}

export function Modal({
  busy = false,
  onClose,
  children,
  className,
  size = "md",
}: {
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  size?: string | number;
}) {
  const isMobile = useMedia("(max-width: 47.999rem)");
  const openerRef = useRef<HTMLElement | null>(null);
  if (
    openerRef.current === null &&
    typeof document !== "undefined" &&
    document.activeElement instanceof HTMLElement
  ) {
    openerRef.current = document.activeElement;
  }

  useEffect(() => {
    const opener = openerRef.current;
    return () => {
      if (opener?.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  const handleClose = () => {
    if (!busy) onClose();
  };

  if (isMobile) {
    return (
      <DialogKindContext.Provider value="drawer">
        <Drawer.Root
          opened
          onClose={handleClose}
          position="bottom"
          size="auto"
          closeOnClickOutside={!busy}
          closeOnEscape={!busy}
          returnFocus={false}
          portalProps={{ reuseTargetNode: false }}
          transitionProps={{ duration: 180, transition: "slide-up" }}
        >
          <Drawer.Overlay
            backgroundOpacity={0.38}
            blur={6}
            onClick={(e) => e.stopPropagation()}
          />
          <Drawer.Content
            aria-busy={busy || undefined}
            onClick={(e) => e.stopPropagation()}
            classNames={{
              content: cn(
                "max-h-[90dvh] rounded-t-[24px] p-5 safe-bottom",
                className
              ),
            }}
            styles={{
              content: {
                borderRadius: "24px 24px 0 0",
                height: "auto",
                maxHeight: "90dvh",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
              },
            }}
          >
            <div
              aria-hidden="true"
              className="mx-auto mt-2.5 mb-1 h-1 w-9 shrink-0 rounded-full bg-[var(--border-strong)]"
            />
            {children}
          </Drawer.Content>
        </Drawer.Root>
      </DialogKindContext.Provider>
    );
  }

  return (
    <DialogKindContext.Provider value="modal">
      <MantineModal.Root
        opened
        onClose={handleClose}
        centered
        size={size}
        radius={20}
        closeOnClickOutside={!busy}
        closeOnEscape={!busy}
        returnFocus={false}
        portalProps={{ reuseTargetNode: false }}
        transitionProps={{ duration: 160, transition: "pop" }}
      >
        <MantineModal.Overlay
          backgroundOpacity={0.34}
          blur={8}
          onClick={(e) => e.stopPropagation()}
        />
        <MantineModal.Content
          aria-busy={busy || undefined}
          onClick={(e) => e.stopPropagation()}
          classNames={{
            content: cn(
              "max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain p-6",
              className
            ),
          }}
        >
          {children}
        </MantineModal.Content>
      </MantineModal.Root>
    </DialogKindContext.Provider>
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
    <ActionIcon
      ref={buttonRef}
      type="button"
      variant="subtle"
      color="gray"
      radius={999}
      size={34}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label="关闭"
      className={cn(
        "shrink-0 bg-[var(--bg-subtle)]/80 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
        className
      )}
    >
      <IconClose size={17} />
    </ActionIcon>
  );
}
