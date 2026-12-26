import { Button } from "./ui/button";
import { cn } from "../lib/utils";

export interface PaginationBarProps {
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  label?: string;
  disabled?: boolean;
  scrollToTop?: boolean;
  formatStatus?: (page: number, totalPages: number) => string;
  className?: string;
}

function scrollContainerToTop() {
  if (typeof document === "undefined") return;
  const container = document.querySelector("[data-scroll-container]");
  if (!container) return;
  const prefersReduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  container.scrollTo({ top: 0, behavior: prefersReduced ? "auto" : "smooth" });
}

export function PaginationBar({
  page,
  totalPages,
  onPageChange,
  label = "分页导航",
  disabled = false,
  scrollToTop = true,
  formatStatus,
  className,
}: PaginationBarProps) {
  if (totalPages <= 1 && page <= 1) return null;

  const go = (next: number) => {
    const clamped = Math.max(1, Math.min(totalPages, next));
    if (clamped === page) return;
    onPageChange(clamped);
    if (scrollToTop) scrollContainerToTop();
  };

  return (
    <nav
      aria-label={label}
      className={cn(
        "flex flex-wrap items-center justify-center gap-3 text-xs font-medium text-[var(--text-secondary)]",
        className
      )}
    >
      <Button
        variant="outline"
        size="sm"
        disabled={disabled || page <= 1}
        onClick={() => go(page - 1)}
      >
        上一页
      </Button>
      <span className="whitespace-nowrap tabular-nums">
        {formatStatus ? formatStatus(page, totalPages) : `${page} / ${totalPages}`}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled || page >= totalPages}
        onClick={() => go(page + 1)}
      >
        下一页
      </Button>
    </nav>
  );
}
