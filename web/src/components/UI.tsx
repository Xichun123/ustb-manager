import {
  Component,
  useCallback,
  useSyncExternalStore,
  useEffect,
  useRef,
  type ErrorInfo,
  type ReactNode,
} from "react";
import { IconAlert, IconClose } from "./Icons";

export class PageErrorBoundary extends Component<
  { children: ReactNode; resetKey?: string },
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
        <ErrorBanner
          message={`页面显示出现异常：${this.state.error}`}
          onRetry={() => this.setState({ error: null })}
        />
      );
    }
    return this.props.children;
  }
}

// A hidden native dialog can still make the page inert. Mount only the active layout.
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
  onClose,
  className = "",
}: {
  children: ReactNode;
  label: string;
  onClose: () => void;
  className?: string;
}) {
  const wide = useMedia("(min-width: 64rem)");
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!wide) return;
    const el = panel.current;
    if (!el) return;
    const bounds = el.getBoundingClientRect();
    if (bounds.top > window.innerHeight / 3 || bounds.bottom > window.innerHeight) {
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
        className={`detail-panel flex min-w-0 flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${className}`}
      >
        {children}
      </section>
    );
  }
  return (
    <Modal label={label} onClose={onClose} className="flex w-full max-w-xl flex-col p-0!">
      {children}
    </Modal>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:p-5 ${className}`}
    >
      {children}
    </div>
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
    <div className="mb-3.5 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-[15px] font-semibold leading-snug text-[var(--text-primary)]">{title}</h2>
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

export function MetricTile({
  label,
  value,
  hint,
  accent = false,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: boolean;
  tone?: "default" | "brand" | "gold" | "emerald" | "rose";
}) {
  const effectiveTone = tone ?? (accent ? "brand" : "default");
  const valueClass: Record<string, string> = {
    default: "text-[var(--text-primary)]",
    brand: "text-[var(--brand-ink)]",
    gold: "text-[var(--gold)]",
    emerald: "text-[var(--ok-text)]",
    rose: "text-[var(--danger-text)]",
  };
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
      <div className="text-xs font-medium text-[var(--text-muted)]">{label}</div>
      <div
        className={`mt-1 text-lg font-semibold leading-tight tabular-nums min-[360px]:text-[21px] ${valueClass[effectiveTone]}`}
      >
        {value}
      </div>
      {hint && <div className="mt-1 truncate text-xs text-[var(--text-muted)] tabular-nums">{hint}</div>}
    </div>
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
      className={`grid ${cols} overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${className}`}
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
            <div className="mt-1 truncate text-xs text-[var(--text-muted)] tabular-nums">{item.hint}</div>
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
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={`h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-track)] ${className}`}
    >
      <div
        className={`h-full rounded-full transition-[width] duration-300 ease-out ${fillClass[tone]}`}
        style={{ width: `${pct}%` }}
      />
    </div>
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

/**
 * Native <dialog>-backed modal with top-layer rendering, Esc & light-dismiss support
 * (closedby="any" + Safari fallback), pure CSS scroll containment, and automatic focus restoration.
 */
export function Modal({
  label,
  labelledBy,
  busy = false,
  onClose,
  children,
  className = "w-full max-w-md",
}: {
  label?: string;
  labelledBy?: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (!dialog.open) {
      dialog.showModal();
    }

    const handleClose = () => {
      if (!dialog.open) onCloseRef.current();
    };
    dialog.addEventListener("close", handleClose);

    // Light-dismiss fallback for WebKit/Safari where <dialog closedby="any"> is not yet supported.
    const needsFallback = !("closedBy" in HTMLDialogElement.prototype);
    let pressedOutside = false;
    const isOutsidePanel = (e: PointerEvent) => {
      const box = panelRef.current?.getBoundingClientRect();
      if (!box) return false;
      return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
    };
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutsidePanel(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutsidePanel(e) && dialog.open && !dialog.hasAttribute("aria-busy")) {
        dialog.close();
      }
      pressedOutside = false;
    };

    if (needsFallback) {
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      if (needsFallback) {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      }
      if (dialog.open) {
        dialog.close();
      }
    };
  }, []);

  const dialogMaxWidth = className.match(/\bmax-w-[^\s]+/)?.[0] ?? "max-w-md";

  return (
    <dialog
      ref={dialogRef}
      aria-label={labelledBy ? undefined : label}
      aria-labelledby={labelledBy}
      aria-busy={busy || undefined}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      {...({ closedby: busy ? "none" : "any" } as Record<string, string>)}
      className={`ui-dialog w-[calc(100vw-2rem)] ${dialogMaxWidth}`}
    >
      <div
        ref={panelRef}
        className={`max-h-[86dvh] w-full overflow-y-auto overscroll-contain rounded-xl bg-[var(--bg-overlay)] p-5 text-[var(--text-primary)] shadow-[var(--shadow-modal)] ${className}`}
      >
        {children}
      </div>
    </dialog>
  );
}

export function ModalCloseButton({
  onClick,
  buttonRef,
}: {
  onClick: () => void;
  buttonRef?: React.RefObject<HTMLButtonElement | null>;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      aria-label="关闭"
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-transparent text-[var(--text-muted)] transition-[color,background-color,border-color] duration-150 hover:border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
    >
      <IconClose size={17} />
    </button>
  );
}
