import { useEffect, useMemo, useRef, useState } from "react";
import {
  api, getErrorMessage, isAbortError, isSessionExpiredError,
  type AcademicWarning, type GradeSummary, type ProgressModule, type ProgressSnapshot,
} from "../lib/transport";
import { termLabel } from "../lib/schedule";
import {
  computeProgressOverview, creditDeficit, filterUnmetCategories, filterUnmetModules, formatCreditNumber,
} from "../lib/academic";
import { Badge, Card, EmptyState, ErrorBanner, ProgressBar, SectionTitle, SkeletonList } from "../components/UI";
import { SubHeader } from "../components/SubHeader";
import { Button } from "../components/ui/button";
import { AnimatedCircularProgressBar } from "../components/magicui/animated-circular-progress-bar";
import { ProgressCourses, type CourseGroup } from "./ProgressCourses";
import { IconChevronRight } from "../components/Icons";

type CreditRowProps = {
  group: CourseGroup;
  open: (group: CourseGroup) => void;
  completed?: number;
  required?: number;
  passed?: boolean;
  nature?: string;
  remark?: string;
  depth?: number;
};

function CreditRow({ group, open, completed, required, passed, nature, remark, depth = 0 }: CreditRowProps) {
  const isModule = group.kind === "module";
  const label = isModule ? `${group.name}明细` : `查看${group.name}的学分归属`;
  const hasProgress = required != null && required > 0;
  const reached = isModule ? Boolean(passed) : hasProgress && (completed ?? 0) >= required;
  const deficit = reached ? 0 : creditDeficit(completed, required);

  return (
    <div
      className="group relative flex w-full items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-muted sm:px-5"
      style={depth > 0 ? { paddingLeft: `${Math.min(depth, 3) * 1.125 + 1}rem` } : undefined}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!group.id}
            aria-label={label}
            onClick={() => open(group)}
            className="min-w-0 text-left text-sm font-semibold break-words after:absolute after:inset-0 after:z-10 enabled:group-hover:text-secondary-foreground"
          >
            {group.name}
          </button>
          {nature && <span className="text-xs text-muted-foreground">{nature}</span>}
          {passed && <Badge tone="emerald">已达标</Badge>}
        </div>
        {remark && <p className="mt-0.5 text-xs text-muted-foreground">{remark}</p>}
        {hasProgress && (
          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <ProgressBar
              value={completed ?? 0}
              max={required}
              tone={reached ? "emerald" : isModule ? "brand" : "gold"}
              className="max-w-[220px]"
              label={`${group.name}完成进度`}
            />
            <span className="text-xs text-muted-foreground tabular-nums">
              {Math.min(100, Math.round(((completed ?? 0) / required) * 100))}%
            </span>
            {deficit > 0 && (
              <span className="text-xs font-medium text-[var(--warn-text)] tabular-nums">
                还差 {formatCreditNumber(deficit)} 学分
              </span>
            )}
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 text-right text-xs font-semibold text-secondary-foreground tabular-nums">
        {required != null && <span>{completed ?? "—"} / {required} 学分</span>}
        {group.id && <IconChevronRight size={16} className="text-muted-foreground transition-transform group-hover:translate-x-0.5" />}
      </div>
    </div>
  );
}

function ModuleNode({ mod, open, depth = 0 }: { mod: ProgressModule; open: (group: CourseGroup) => void; depth?: number }) {
  return (
    <li>
      <CreditRow
        group={{ kind: "module", id: mod.id, name: mod.name }}
        open={open}
        completed={mod.completedCredits}
        required={mod.requiredCredits}
        passed={mod.passed}
        remark={mod.remark}
        depth={depth}
      />
      {!!mod.children?.length && (
        <ul className="divide-y border-t">
          {mod.children.map((child) => (
            <ModuleNode key={child.id || child.name} mod={child} open={open} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function WarningSummary({ warning }: { warning: AcademicWarning }) {
  const published = warning.isPublished && (warning.status === "normal" || warning.status === "warning");
  const label = published
    ? warning.hasWarning ? "存在警示" : "学业正常"
    : warning.status === "unpublished" ? "教务暂未公布" : "暂无警示数据";
  const accentBorder = published
    ? warning.hasWarning ? "border-[var(--danger-border)]!" : "border-[var(--ok-border)]!"
    : "";

  return (
    <Card className={`p-4! ${accentBorder}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">学业警示状态</h2>
          {warning.term && <p className="mt-0.5 text-xs text-[var(--text-muted)]">统计学期：{termLabel(warning.term)}</p>}
        </div>
        <Badge tone={published ? (warning.hasWarning ? "rose" : "emerald") : "neutral"}>{label}</Badge>
      </div>
      {published && (
        <p className="mt-2.5 text-xs leading-relaxed text-[var(--text-secondary)] tabular-nums">
          统计通过课程 {warning.earnedCourses.length} 门，未通过课程 {warning.unearnedCourses.length} 门
          {warning.countedCredits != null && `，计入学分 ${warning.countedCredits}`}
        </p>
      )}
    </Card>
  );
}

export function ProgressPage({ onBack, onSessionExpired }: { onBack: () => void; onSessionExpired: () => void }) {
  const [group, setGroup] = useState<CourseGroup | null>(null);
  const [progress, setProgress] = useState<ProgressSnapshot | null>(null);
  const [warning, setWarning] = useState<AcademicWarning | null>(null);
  const [gradeSummary, setGradeSummary] = useState<GradeSummary | null>(null);
  const [onlyUnmetModules, setOnlyUnmetModules] = useState(false);
  const [onlyUnmetCategories, setOnlyUnmetCategories] = useState(false);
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
  const overview = useMemo(() => computeProgressOverview(progress, gradeSummary), [progress, gradeSummary]);
  const visibleModules = useMemo(
    () => (onlyUnmetModules ? filterUnmetModules(progress?.modules ?? []) : (progress?.modules ?? [])),
    [progress, onlyUnmetModules]
  );
  const visibleCategories = useMemo(
    () => (onlyUnmetCategories ? filterUnmetCategories(progress?.categories ?? []) : (progress?.categories ?? [])),
    [progress, onlyUnmetCategories]
  );

  return (
    <div className="space-y-4 lg:space-y-5">
      <SubHeader title="培养方案与学业警示" onBack={onBack} />
      {error && <ErrorBanner message={error} onRetry={reload} />}

      {loading ? (
        <Card className="p-0!"><SkeletonList rows={5} label="正在加载培养方案…" /></Card>
      ) : error ? null : (
        <>
          {progress && (
            <Card className="flex flex-col gap-5 lg:flex-row lg:items-center lg:gap-8">
              <div className="flex items-center gap-4 lg:max-w-[42%]">
                {overview.completed != null && overview.required != null && overview.required > 0 && (
                  <AnimatedCircularProgressBar
                    label={overview.progressLabel}
                    value={overview.completed}
                    max={overview.required}
                    precision={overview.hasPlanTotals ? 1 : 0}
                    className="size-20 sm:size-24"
                  />
                )}
                <div>
                  <h2 className="text-base font-semibold">{overview.progressLabel}</h2>
                  {!overview.hasPlanTotals && (
                    <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
                      教务暂未提供毕业总学分要求，按已达标的学分类别统计。
                    </p>
                  )}
                </div>
              </div>
              <dl className="grid flex-1 grid-cols-2 gap-4 border-t pt-4 sm:grid-cols-4 lg:border-t-0 lg:pt-0">
                {overview.metrics.map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="mt-1 text-xl font-semibold tabular-nums">{value ?? "—"}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}

          {warning ? <WarningSummary warning={warning} /> : <ErrorBanner message="学业警示暂时无法加载" onRetry={reload} />}

          <div className={group ? "notice-workspace" : ""}>
            <div className={`grid gap-4 ${group ? "min-w-0" : "lg:grid-cols-2 lg:items-stretch"}`}>
              <Card className="overflow-hidden p-0!">
                <div className="border-b px-4 py-3.5 sm:px-5">
                  <SectionTitle
                    title="课程模块进度"
                    subtitle="按课程模块查看修读明细"
                    action={!!progress?.modules?.length && (
                      <Button variant={onlyUnmetModules ? "secondary" : "ghost"} size="sm" aria-pressed={onlyUnmetModules} onClick={() => setOnlyUnmetModules((v) => !v)}>
                        仅看未达标
                      </Button>
                    )}
                  />
                </div>
                {!progress?.modules?.length ? (
                  <div className="p-4"><EmptyState compact title="暂无培养方案模块明细" /></div>
                ) : !visibleModules.length ? (
                  <div className="p-4">
                    <EmptyState compact title="所有课程模块均已达标" action={<Button variant="outline" size="sm" onClick={() => setOnlyUnmetModules(false)}>显示全部模块</Button>} />
                  </div>
                ) : (
                  <ul className="divide-y divide-[var(--border-subtle)]">
                    {visibleModules.map((m) => <ModuleNode key={m.id || m.name} mod={m} open={setGroup} />)}
                  </ul>
                )}
              </Card>

              {progress?.categoriesUnavailable ? (
                <ErrorBanner message="学分类别暂时无法加载" onRetry={reload} />
              ) : !!progress?.categories?.length && (
                <Card className="overflow-hidden p-0!">
                  <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
                    <SectionTitle
                      title="学分归属"
                      subtitle="按类别查看课程是否计入培养计划"
                      action={
                        <Button variant={onlyUnmetCategories ? "secondary" : "ghost"} size="sm" aria-pressed={onlyUnmetCategories} onClick={() => setOnlyUnmetCategories((v) => !v)}>
                          仅看未达标
                        </Button>
                      }
                    />
                  </div>
                  {!visibleCategories.length ? (
                    <div className="p-4">
                      <EmptyState compact title="所有学分类别均已达标" action={<Button variant="outline" size="sm" onClick={() => setOnlyUnmetCategories(false)}>显示全部类别</Button>} />
                    </div>
                  ) : (
                    <ul className="divide-y divide-[var(--border-subtle)]">
                      {visibleCategories.map((category) => (
                        <li key={category.code + (category.nature ?? "")}>
                          <CreditRow
                            group={{ kind: "category", id: category.code, name: category.name }}
                            open={setGroup}
                            completed={category.completedCredits}
                            required={category.requiredCredits}
                            nature={category.nature}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              )}
            </div>

            {group && (
              <ProgressCourses
                key={`${group.kind}-${group.id}`}
                group={group}
                onClose={() => setGroup(null)}
                onSessionExpired={onSessionExpired}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
