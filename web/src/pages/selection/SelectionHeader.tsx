import type { RefObject } from "react";
import type { SelectionContext } from "../../lib/transport";
import { termLabel } from "../../lib/schedule";
import { IconBack } from "../../components/Icons";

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
  onBack,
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
  onBack: () => void;
  onSubTabChange: (tab: SelectionSubTab) => void;
  onMethodChange: (code: string) => void;
}) {
  const activeCart = cartSummary?.methodCode === methodCode ? cartSummary : null;

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            aria-label="返回"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] md:hidden"
          >
            <IconBack size={18} />
          </button>
          <div className="min-w-0">
            <h1>选课中心</h1>
            <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
              {ctx?.term.termCode
                ? `${termLabel(ctx.term.termCode)} · 提交前自动检查冲突`
                : "正在加载选课配置…"}
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="选课功能切换"
          className="line-tabs grid w-full grid-cols-4 sm:flex sm:w-auto"
        >
          {SUB_TABS.map(([k, label]) => (
            <button
              key={k}
              ref={k === "logs" ? logsTabRef : undefined}
              type="button"
              aria-pressed={subTab === k}
              onClick={() => onSubTabChange(k)}
              className="gap-1 whitespace-nowrap px-0 sm:px-3.5 lg:min-w-21 lg:gap-2"
            >
              <span>{label}</span>
              {k === "cart" && activeCart && activeCart.total > 0 ? (
                <>
                  <span className="hidden text-xs text-[var(--brand-ink)] tabular-nums sm:inline">
                    {activeCart.total} 门 · {activeCart.totalCredits.toFixed(1)} 学分
                  </span>
                  <span
                    aria-hidden="true"
                    className="text-xs leading-none text-[var(--brand-ink)] tabular-nums sm:hidden"
                  >
                    {activeCart.total}
                  </span>
                </>
              ) : k === "cart" && cartSummaryFailed && subTab === "browse" ? (
                <span className="hidden text-xs text-[var(--warn-text)] sm:inline">暂未同步</span>
              ) : (
                k === "selected" &&
                selectedTotal > 0 && (
                  <span
                    aria-hidden="true"
                    className="max-[370px]:hidden text-xs leading-none text-[var(--brand-ink)] tabular-nums"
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
          {ctx.methods.map((m) => (
            <button
              key={m.code}
              type="button"
              aria-pressed={methodCode === m.code}
              onClick={() => onMethodChange(m.code)}
              className={`min-h-9 rounded-md border px-3 text-xs font-medium transition-[background-color,color,border-color] duration-150 ${
                methodCode === m.code
                  ? "border-transparent bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                  : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              }`}
            >
              {m.name}
            </button>
          ))}
          {subTab === "cart" && (
            <span className="text-xs text-[var(--text-muted)]">购物车按当前选课方式分类展示</span>
          )}
        </div>
      )}
    </>
  );
}
