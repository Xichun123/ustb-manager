import type { RefObject } from "react";
import type { SelectionContext } from "../../lib/transport";
import { termLabel } from "../../lib/schedule";
import { cn } from "../../lib/utils";

export type SelectionSubTab = "browse" | "selected" | "cart" | "logs";

export interface CartSummary {
  methodCode: string;
  total: number;
  totalCredits: number;
}

const SUB_TABS: readonly [SelectionSubTab, string][] = [
  ["browse", "可选课程"],
  ["selected", "已选课程"],
  ["cart", "购物车"],
  ["logs", "操作日志"],
];

export function SelectionHeader({
  ctx,
  subTab,
  methodCode,
  cartSummary,
  cartSummaryFailed,
  selectedTotal,
  logsTabRef,
  onSubTabChange,
  onMethodChange,
}: {
  ctx: SelectionContext | null;
  subTab: SelectionSubTab;
  methodCode: string;
  cartSummary: CartSummary | null;
  cartSummaryFailed: boolean;
  selectedTotal: number;
  logsTabRef: RefObject<HTMLButtonElement | null>;
  onBack?: () => void;
  onSubTabChange: (tab: SelectionSubTab) => void;
  onMethodChange: (code: string) => void;
}) {
  const activeCart = cartSummary?.methodCode === methodCode ? cartSummary : null;

  return (
    <div className="space-y-3.5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1>选课中心</h1>
          <p className="mt-1 truncate text-xs text-[var(--text-muted)]">
            {ctx?.term.termCode ? termLabel(ctx.term.termCode) : "正在加载选课配置…"}
          </p>
        </div>

        <div
          role="group"
          aria-label="选课功能切换"
          className="apple-pills grid w-full grid-cols-4 sm:inline-flex sm:w-auto"
        >
          {SUB_TABS.map(([k, label]) => (
            <button
              key={k}
              ref={k === "logs" ? logsTabRef : undefined}
              type="button"
              aria-pressed={subTab === k}
              onClick={() => onSubTabChange(k)}
              className="min-w-0 gap-1 px-1 text-[12px] sm:gap-1.5 sm:px-3.5 sm:text-xs"
            >
              <span className="truncate">{label}</span>
              {k === "cart" && activeCart && activeCart.total > 0 ? (
                <>
                  <span className="hidden text-[11px] font-semibold text-[var(--brand-ink)] tabular-nums sm:inline">
                    {activeCart.total} 门 · {activeCart.totalCredits.toFixed(1)} 学分
                  </span>
                  <span
                    aria-hidden="true"
                    className="shrink-0 text-[11px] font-semibold leading-none text-[var(--brand-ink)] tabular-nums sm:hidden"
                  >
                    {activeCart.total}
                  </span>
                </>
              ) : k === "cart" && cartSummaryFailed && subTab === "browse" ? (
                <span className="hidden text-[11px] text-[var(--warn-text)] sm:inline">暂未同步</span>
              ) : (
                k === "selected" &&
                selectedTotal > 0 && (
                  <span
                    aria-hidden="true"
                    className="shrink-0 text-[11px] font-semibold leading-none text-[var(--brand-ink)] tabular-nums"
                  >
                    {selectedTotal}
                  </span>
                )
              )}
            </button>
          ))}
        </div>
      </header>

      {ctx && ctx.methods.length > 0 && (subTab === "browse" || subTab === "cart") && (
        <div className="flex flex-wrap items-center gap-2">
          {ctx.methods.map((m) => {
            const active = methodCode === m.code;
            return (
              <button
                key={m.code}
                type="button"
                aria-pressed={active}
                onClick={() => onMethodChange(m.code)}
                className={cn(
                  "min-h-11 rounded-full px-3.5 text-xs font-medium transition-colors duration-150 ease-out sm:min-h-8.5",
                  active
                    ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                )}
              >
                {m.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
