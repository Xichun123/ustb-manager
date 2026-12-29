import { useEffect, useMemo, useRef, useState } from "react";
import { RingProgress } from "@mantine/core";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type AcademicWarning,
  type CreditCategory,
  type GradeSummary,
  type ProgressModule,
  type ProgressSnapshot,
} from "../lib/transport";
import { termLabel } from "../lib/schedule";
import {
  computeProgressOverview,
  creditDeficit,
  filterUnmetCategories,
  filterUnmetModules,
  formatCreditNumber,
} from "../lib/academic";
import {
  Badge,
  Card,
  EmptyState,
  ErrorBanner,
  ProgressBar,
  SkeletonList,
} from "../components/UI";
import { Button } from "../components/ui/button";
import { ProgressCourses, type CourseGroup } from "./ProgressCourses";
import { WarningModal, getWarningStatusMeta } from "./WarningModal";
import { IconChevronRight } from "../components/Icons";
import { cn } from "../lib/utils";

type ProgressTab = "categories" | "modules";

function WarningTrigger({
  warning,
  onClick,
}: {
  warning: AcademicWarning | null;
  onClick: () => void;
}) {
  const meta = warning ? getWarningStatusMeta(warning) : null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="group inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pr-3 pl-3.5 text-xs font-medium text-[var(--text-secondary)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-[border-color,color,background-color] duration-150 ease-out hover:border-[var(--brand-soft-border)] hover:text-[var(--text-primary)] md:min-h-8.5 md:py-1 md:pr-2.5 md:pl-3"
    >
      <span>学业警示</span>
      <Badge tone={meta?.tone ?? "neutral"}>{meta?.label ?? "查询失败"}</Badge>
      <IconChevronRight
        size={13}
        className="text-[var(--text-muted)] transition-[transform,color] duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-[var(--brand-ink)]"
      />
    </button>
  );
}

function CategoryPendingTile({
  category,
  onOpen,
}: {
  category: CreditCategory;
  onOpen: (group: CourseGroup) => void;
}) {
  const required = category.requiredCredits ?? 0;
  const completed = category.completedCredits ?? 0;
  const hasProgress = required > 0;
  const deficit = creditDeficit(completed, required);
  const pct = hasProgress ? Math.min(100, Math.round((completed / required) * 100)) : 0;

  return (
    <button
      type="button"
      disabled={!category.code}
      aria-label={`查看${category.name}的学分归属`}
      onClick={() => onOpen({ kind: "category", id: category.code, name: category.name })}
      className="apple-surface group flex w-full min-w-0 flex-col gap-3 rounded-[20px] px-4 py-4 text-left transition-[border-color,background-color] duration-150 ease-out enabled:hover:border-[var(--brand-soft-border)] sm:px-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-[14px] font-semibold leading-snug text-[var(--text-primary)] wrap-anywhere group-hover:text-[var(--brand-ink)]">
              {category.name}
            </span>
            {category.nature && (
              <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted)]">
                {category.nature}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--brand-ink)] tabular-nums">
          {hasProgress ? (
            <span>
              {formatCreditNumber(completed)} / {formatCreditNumber(required)} 学分
            </span>
          ) : category.completedCredits != null ? (
            <span>{formatCreditNumber(completed)} 学分</span>
          ) : null}
          {category.code && (
            <IconChevronRight
              size={14}
              className="text-[var(--text-muted)] transition-[transform,color] duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-[var(--brand-ink)]"
            />
          )}
        </div>
      </div>

      {hasProgress && (
        <div className="space-y-1.5">
          <ProgressBar
            value={completed}
            max={required}
            tone="gold"
            size="xs"
            label={`${category.name}完成进度`}
          />
          <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
            <span className="font-medium text-[var(--warn-text)]">
              还差 {formatCreditNumber(deficit)} 学分
            </span>
            <span className="text-[var(--text-muted)]">{pct}%</span>
          </div>
        </div>
      )}
    </button>
  );
}

function CategoryMetRow({
  category,
  onOpen,
}: {
  category: CreditCategory;
  onOpen: (group: CourseGroup) => void;
}) {
  const required = category.requiredCredits ?? 0;
  const completed = category.completedCredits ?? 0;

  return (
    <button
      type="button"
      disabled={!category.code}
      aria-label={`查看${category.name}的学分归属`}
      onClick={() => onOpen({ kind: "category", id: category.code, name: category.name })}
      className="group flex min-h-12 w-full min-w-0 items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 ease-out enabled:hover:bg-[var(--bg-subtle)]/70 sm:px-5"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[14px] font-medium leading-snug text-[var(--text-primary)] wrap-anywhere group-hover:text-[var(--brand-ink)]">
          {category.name}
        </span>
        {category.nature && (
          <span className="shrink-0 text-[11px] text-[var(--text-muted)]">
            {category.nature}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--ok-text)] tabular-nums">
        <span>
          {formatCreditNumber(completed)} / {formatCreditNumber(required)} 学分
        </span>
        {category.code && (
          <IconChevronRight
            size={14}
            className="text-[var(--text-muted)] transition-[transform,color] duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-[var(--brand-ink)]"
          />
        )}
      </div>
    </button>
  );
}

function ModuleNode({
  mod,
  onOpen,
  depth = 0,
}: {
  mod: ProgressModule;
  onOpen: (group: CourseGroup) => void;
  depth?: number;
}) {
  const hasProgress = mod.requiredCredits != null && mod.requiredCredits > 0;
  const completed = mod.completedCredits ?? 0;
  const required = mod.requiredCredits ?? 0;
  const reached = Boolean(mod.passed);
  const deficit = reached ? 0 : creditDeficit(completed, required);
  const indentClass =
    depth === 0
      ? "px-4 sm:px-6"
      : depth === 1
        ? "pr-4 pl-7 sm:pr-6 sm:pl-11"
        : depth === 2
          ? "pr-4 pl-10 sm:pr-6 sm:pl-16"
          : "pr-4 pl-10 sm:pr-6 sm:pl-[5.5rem]";

  return (
    <li>
      <button
        type="button"
        disabled={!mod.id}
        aria-label={`${mod.name}明细`}
        onClick={() => onOpen({ kind: "module", id: mod.id, name: mod.name })}
        className={cn(
          "group flex min-h-11 w-full items-start justify-between gap-3 py-3.5 text-left transition-colors duration-150 ease-out enabled:hover:bg-[var(--bg-subtle)]/70 sm:items-center sm:gap-4 sm:py-4",
          indentClass
        )}
      >
        <div
          className={cn(
            "min-w-0 flex-1",
            depth > 0 && "border-l-2 border-[var(--border-subtle)] pl-2.5 sm:pl-3.5"
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-[var(--text-primary)] wrap-anywhere group-hover:text-[var(--brand-ink)]">
              {mod.name}
            </span>
            {mod.passed && <Badge tone="emerald">已达标</Badge>}
          </div>
          {mod.remark && (
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)] wrap-anywhere">
              {mod.remark}
            </p>
          )}
          {mod.requiredCredits != null && (
            <div className="mt-1.5 text-xs font-semibold text-[var(--brand-ink)] tabular-nums sm:hidden">
              {mod.completedCredits != null ? formatCreditNumber(mod.completedCredits) : "—"} /{" "}
              {formatCreditNumber(mod.requiredCredits)} 学分
            </div>
          )}
          {hasProgress && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 sm:mt-2.5">
              <ProgressBar
                value={completed}
                max={required}
                tone={reached ? "emerald" : "brand"}
                size="xs"
                className="max-w-[220px]"
                label={`${mod.name}完成进度`}
              />
              <span className="text-xs text-[var(--text-muted)] tabular-nums">
                {Math.min(100, Math.round((completed / required) * 100))}%
              </span>
              {deficit > 0 && (
                <span className="text-xs font-medium text-[var(--warn-text)] tabular-nums">
                  还差 {formatCreditNumber(deficit)} 学分
                </span>
              )}
            </div>
          )}
        </div>

        <div className="mt-0.5 flex shrink-0 items-center gap-2 text-right text-xs font-semibold text-[var(--brand-ink)] tabular-nums sm:mt-0">
          {mod.requiredCredits != null && (
            <span className="hidden sm:inline">
              {mod.completedCredits != null ? formatCreditNumber(mod.completedCredits) : "—"} /{" "}
              {formatCreditNumber(mod.requiredCredits)} 学分
            </span>
          )}
          {mod.id && (
            <IconChevronRight
              size={15}
              className="text-[var(--text-muted)] transition-[transform,color] duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-[var(--brand-ink)]"
            />
          )}
        </div>
      </button>

      {!!mod.children?.length && (
        <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          {mod.children.map((child) => (
            <ModuleNode
              key={child.id || child.name}
              mod={child}
              onOpen={onOpen}
              depth={depth + 1}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function ProgressPage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [group, setGroup] = useState<CourseGroup | null>(null);
  const [warningOpen, setWarningOpen] = useState(false);
  const [progress, setProgress] = useState<ProgressSnapshot | null>(null);
  const [warning, setWarning] = useState<AcademicWarning | null>(null);
  const [gradeSummary, setGradeSummary] = useState<GradeSummary | null>(null);
  const [selectedTab, setSelectedTab] = useState<ProgressTab | null>(null);
  const [onlyUnmet, setOnlyUnmet] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requestSeq = useRef(0);

  useEffect(() => {
    const seq = ++requestSeq.current;
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError(null);

    const swallowSecondary = (err: unknown) => {
      if (isAbortError(err) || isSessionExpiredError(err)) throw err;
      return null;
    };

    void Promise.all([
      api.getProgress("", { signal }),
      api.getWarnings("", { signal }).catch(swallowSecondary),
      api.getGradeSummary({ signal }).catch(swallowSecondary),
    ])
      .then(([p, w, gs]) => {
        if (signal.aborted || seq !== requestSeq.current) return;
        setProgress(p);
        setWarning(w);
        setGradeSummary(gs);
      })
      .catch((cause) => {
        if (signal.aborted || seq !== requestSeq.current || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) {
          onSessionExpired();
          return;
        }
        setProgress(null);
        setWarning(null);
        setError(getErrorMessage(cause, "培养方案暂时无法加载"));
      })
      .finally(() => {
        if (!signal.aborted && seq === requestSeq.current) setLoading(false);
      });

    return () => controller.abort();
  }, [attempt, onSessionExpired]);

  const reload = () => setAttempt((n) => n + 1);
  const overview = useMemo(
    () => computeProgressOverview(progress, gradeSummary),
    [progress, gradeSummary]
  );

  const allCategories = progress?.categories ?? [];
  const allModules = progress?.modules ?? [];
  const hasCategoriesSection = Boolean(progress?.categoriesUnavailable || allCategories.length > 0);
  const activeTab: ProgressTab =
    selectedTab ?? (hasCategoriesSection ? "categories" : "modules");

  const visibleModules = useMemo(
    () => (onlyUnmet ? filterUnmetModules(allModules) : allModules),
    [allModules, onlyUnmet]
  );

  const visibleCategories = useMemo(
    () => (onlyUnmet ? filterUnmetCategories(allCategories) : allCategories),
    [allCategories, onlyUnmet]
  );

  const { pendingCategories, metCategories, otherCategories } = useMemo(() => {
    const pending: CreditCategory[] = [];
    const met: CreditCategory[] = [];
    const other: CreditCategory[] = [];
    for (const c of visibleCategories) {
      if (c.requiredCredits == null || c.requiredCredits <= 0) {
        other.push(c);
      } else if ((c.completedCredits ?? 0) >= c.requiredCredits) {
        met.push(c);
      } else {
        pending.push(c);
      }
    }
    return { pendingCategories: pending, metCategories: met, otherCategories: other };
  }, [visibleCategories]);

  const ringPercent =
    overview.completed != null && overview.required != null && overview.required > 0
      ? Math.min(100, Math.max(0, (overview.completed / overview.required) * 100))
      : null;

  const warningMeta = warning ? getWarningStatusMeta(warning) : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1>培养方案</h1>
        {!loading && !error && (
          <WarningTrigger warning={warning} onClick={() => setWarningOpen(true)} />
        )}
      </header>

      {error && <ErrorBanner message={error} onRetry={reload} />}

      {loading ? (
        <Card className="p-0!">
          <SkeletonList rows={5} label="正在加载培养方案…" />
        </Card>
      ) : error ? null : (
        <>
          {progress && (
            <Card className="space-y-4">
              <div className="flex flex-col gap-5 md:flex-row md:items-center md:gap-8">
                <div className="flex items-center gap-4 md:max-w-[40%]">
                  {ringPercent != null && (
                    <RingProgress
                      size={88}
                      thickness={8}
                      roundCaps
                      rootColor="var(--bg-track)"
                      sections={[
                        {
                          value: ringPercent,
                          color: ringPercent >= 100 ? "green" : "appleBlue",
                        },
                      ]}
                      label={
                        <span className="block text-center text-[14px] font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
                          {overview.hasPlanTotals
                            ? `${ringPercent.toFixed(1)}%`
                            : `${Math.round(ringPercent)}%`}
                        </span>
                      }
                      className="shrink-0"
                      aria-label={overview.progressLabel}
                    />
                  )}
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                      {overview.progressLabel}
                    </h2>
                    {!overview.hasPlanTotals && (
                      <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                        教务暂未提供毕业总学分，按已达标类别统计。
                      </p>
                    )}
                  </div>
                </div>

                <dl className="grid flex-1 grid-cols-2 gap-4 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-4 md:border-t-0 md:border-l md:pt-0 md:pl-7">
                  {overview.metrics.map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-xs font-medium text-[var(--text-muted)]">{label}</dt>
                      <dd className="mt-1 text-[22px] font-bold leading-tight tracking-tight text-[var(--text-primary)] tabular-nums">
                        {value ?? "—"}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>

              {warning && warningMeta?.published && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3.5 text-xs text-[var(--text-secondary)] tabular-nums">
                  <span>
                    {warning.term ? `学业警示统计（${termLabel(warning.term)}）` : "学业警示统计"}
                  </span>
                  <span>
                    通过 {warning.earnedCourses.length} 门 · 未通过 {warning.unearnedCourses.length}{" "}
                    门{warning.countedCredits != null && ` · 计入学分 ${warning.countedCredits}`}
                  </span>
                </div>
              )}
            </Card>
          )}

          {!warning && <ErrorBanner message="学业警示暂时无法加载" onRetry={reload} />}

          {/* Unified view switcher & unmet filter */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="apple-pills" role="group" aria-label="培养方案视图切换">
              {hasCategoriesSection && (
                <button
                  type="button"
                  aria-pressed={activeTab === "categories"}
                  onClick={() => setSelectedTab("categories")}
                >
                  <span>学分归属</span>
                  {allCategories.length > 0 && (
                    <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                      {allCategories.length}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                aria-pressed={activeTab === "modules"}
                onClick={() => setSelectedTab("modules")}
              >
                <span>课程模块</span>
                {allModules.length > 0 && (
                  <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                    {allModules.length}
                  </span>
                )}
              </button>
            </div>

            {((activeTab === "categories" && allCategories.length > 0) ||
              (activeTab === "modules" && allModules.length > 0)) && (
              <Button
                variant={onlyUnmet ? "secondary" : "outline"}
                size="sm"
                aria-pressed={onlyUnmet}
                onClick={() => setOnlyUnmet((v) => !v)}
              >
                仅看未达标
              </Button>
            )}
          </div>

          {activeTab === "categories" ? (
            progress?.categoriesUnavailable ? (
              <ErrorBanner message="学分类别暂时无法加载" onRetry={reload} />
            ) : !allCategories.length ? (
              <Card>
                <EmptyState compact title="暂无学分归属明细" />
              </Card>
            ) : !visibleCategories.length ? (
              <Card>
                <EmptyState
                  compact
                  title="所有学分类别均已达标"
                  action={
                    <Button variant="outline" size="sm" onClick={() => setOnlyUnmet(false)}>
                      显示全部类别
                    </Button>
                  }
                />
              </Card>
            ) : (
              <div className="space-y-5">
                {pendingCategories.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between px-1 text-xs font-semibold text-[var(--text-secondary)]">
                      <span className="flex items-center gap-2">
                        <span
                          className="size-2 rounded-full bg-[var(--warn-text)]"
                          aria-hidden="true"
                        />
                        <span>待补学分</span>
                      </span>
                      <span className="font-medium text-[var(--text-muted)] tabular-nums">
                        {pendingCategories.length} 项
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {pendingCategories.map((category) => (
                        <CategoryPendingTile
                          key={category.code + (category.nature ?? "")}
                          category={category}
                          onOpen={setGroup}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {metCategories.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between px-1 text-xs font-semibold text-[var(--text-secondary)]">
                      <span className="flex items-center gap-2">
                        <span
                          className="size-2 rounded-full bg-[var(--ok-text)]"
                          aria-hidden="true"
                        />
                        <span>已达标</span>
                      </span>
                      <span className="font-medium text-[var(--text-muted)] tabular-nums">
                        {metCategories.length} 项
                      </span>
                    </div>
                    <Card className="overflow-hidden p-0!">
                      <div className="divide-y divide-[var(--border-subtle)]">
                        {metCategories.map((category) => (
                          <CategoryMetRow
                            key={category.code + (category.nature ?? "")}
                            category={category}
                            onOpen={setGroup}
                          />
                        ))}
                      </div>
                    </Card>
                  </section>
                )}

                {otherCategories.length > 0 && (
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between px-1 text-xs font-semibold text-[var(--text-secondary)]">
                      <span>其他类别</span>
                      <span className="font-medium text-[var(--text-muted)] tabular-nums">
                        {otherCategories.length} 项
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {otherCategories.map((category) => (
                        <CategoryPendingTile
                          key={category.code + (category.nature ?? "")}
                          category={category}
                          onOpen={setGroup}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )
          ) : (
            <Card className="overflow-hidden p-0!">
              {!allModules.length ? (
                <div className="p-5">
                  <EmptyState compact title="暂无培养方案模块明细" />
                </div>
              ) : !visibleModules.length ? (
                <div className="p-5">
                  <EmptyState
                    compact
                    title="所有课程模块均已达标"
                    action={
                      <Button variant="outline" size="sm" onClick={() => setOnlyUnmet(false)}>
                        显示全部模块
                      </Button>
                    }
                  />
                </div>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {visibleModules.map((mod) => (
                    <ModuleNode key={mod.id || mod.name} mod={mod} onOpen={setGroup} />
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}

      {group && (
        <ProgressCourses
          key={`${group.kind}-${group.id}`}
          group={group}
          onClose={() => setGroup(null)}
          onSessionExpired={onSessionExpired}
        />
      )}

      {warningOpen && (
        <WarningModal
          initialWarning={warning}
          onClose={() => setWarningOpen(false)}
          onSessionExpired={onSessionExpired}
        />
      )}
    </div>
  );
}
