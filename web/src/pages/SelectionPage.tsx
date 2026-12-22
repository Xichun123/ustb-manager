import { useEffect, useState } from "react";
import {
  api,
  type SelectionContext,
  type SelectionCoursePage,
  type SelectionLogItem,
} from "../lib/transport";
import { Badge, Card, EmptyState, ErrorBanner, Modal, ModalCloseButton, useMedia } from "../components/UI";
import { IconBack, IconFilter, IconSearch } from "../components/Icons";
import { SelectionResults } from "./SelectionResults";
import type { Course } from "../lib/selection";

const DAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const ANY_TIME = { freeWeekday: 0, freeStartPeriod: 0, freeEndPeriod: 0 };

type SubTab = "browse" | "selected" | "cart" | "logs";

function formatSelectionTerm(termCode?: string): string {
  if (!termCode) return "";
  const match = /^(\d{4}-\d{4})-?([123])$/.exec(termCode.trim());
  if (!match) return termCode;
  const suffix = ["秋季", "春季", "夏季学期"][Number(match[2]) - 1];
  return `${match[1]} 学年${suffix}`;
}

function logBadgeTone(action?: string): "emerald" | "rose" | "amber" | "neutral" {
  const text = action ?? "";
  if (text.includes("成功") || text.includes("选入")) return "emerald";
  if (text.includes("失败") || text.includes("冲突") || text.includes("禁止")) return "rose";
  if (text.includes("退")) return "amber";
  return "neutral";
}

function SelectionSummary({
  methodCode,
  onOpen,
}: {
  methodCode: string;
  onOpen: (page: "cart" | "logs") => void;
}) {
  const [cart, setCart] = useState<SelectionCoursePage | null>(null);
  const [logs, setLogs] = useState<SelectionLogItem[] | null>(null);
  const [cartFailed, setCartFailed] = useState(false);
  const [logFailed, setLogFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void api
      .queryCart(methodCode)
      .then((data) => {
        if (active) setCart(data);
      })
      .catch(() => {
        if (active) setCartFailed(true);
      });
    void api
      .querySelectionLogs()
      .then((data) => {
        if (active) setLogs(data);
      })
      .catch(() => {
        if (active) setLogFailed(true);
      });
    return () => {
      active = false;
    };
  }, [methodCode]);

  return (
    <aside aria-label="选课概览" className="sticky top-4 min-w-0 space-y-4 text-sm">
      <Card>
        <h2 className="font-semibold">选课购物车</h2>
        <p className="mt-2 text-xs text-[var(--text-secondary)]">
          {cartFailed
            ? "暂时无法获取购物车"
            : cart
              ? `当前分类 · ${cart.total} 门 · ${cart.totalCredits.toFixed(1)} 学分`
              : "正在加载…"}
        </p>
        <ul className="divide-y divide-[var(--border-subtle)]">
          {cart?.items.slice(0, 4).map((item) => (
            <li key={item.actionId} className="py-3">
              <p className="font-medium">{item.courseName}</p>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                {[item.teacher, item.scheduleTime].filter(Boolean).join(" · ")}
              </p>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="mt-4 min-h-10 w-full rounded-lg bg-[var(--brand-soft)] text-[var(--brand-ink)]"
          onClick={() => onOpen("cart")}
        >
          查看购物车
        </button>
      </Card>
      <Card>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">最近操作</h2>
          <button
            type="button"
            onClick={() => onOpen("logs")}
            className="min-h-8 text-xs text-[var(--brand-ink)]"
          >
            全部日志
          </button>
        </div>
        {logFailed || !logs?.length ? (
          <p className="mt-3 text-xs text-[var(--text-muted)]">
            {logFailed ? "暂时无法获取操作记录" : logs ? "暂无操作记录" : "正在加载…"}
          </p>
        ) : (
          logs.slice(0, 3).map((entry, i) => (
            <div key={i} className="mt-3 text-[13px]">
              {entry.courseName || entry.courseCode}
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {[entry.time, entry.action].filter(Boolean).join(" · ")}
              </p>
            </div>
          ))
        )}
      </Card>
    </aside>
  );
}

export function SelectionPage({
  onBack,
  onSessionExpired,
}: {
  onBack: () => void;
  onSessionExpired: () => void;
}) {
  const wide = useMedia("(min-width: 80rem)");
  const [ctx, setCtx] = useState<SelectionContext | null>(null);
  const [subTab, setSubTab] = useState<SubTab>("browse");
  const [methodCode, setMethodCode] = useState("");
  const [college, setCollege] = useState("");
  const [category, setCategory] = useState("");
  const [campus, setCampus] = useState("");
  const [keyword, setKeyword] = useState("");
  const [time, setTime] = useState(ANY_TIME);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState(1);
  const incomplete = time.freeWeekday > 0 && !time.freeEndPeriod;
  const periods = ctx?.periodNumbers ?? [];

  const [courses, setCourses] = useState<SelectionCoursePage | null>(null);
  const [selectedPage, setSelectedPage] = useState<SelectionCoursePage | null>(null);
  const [cartPage, setCartPage] = useState<SelectionCoursePage | null>(null);
  const [logs, setLogs] = useState<SelectionLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingDrop, setPendingDrop] = useState<Course | null>(null);
  const [dropping, setDropping] = useState(false);
  const [cartBusy, setCartBusy] = useState("");
  const [confirmation, setConfirmation] = useState<{
    title: string;
    detail: string;
    finish: (confirmed: boolean) => void;
  } | null>(null);

  function ask(title: string, detail: string) {
    return new Promise<boolean>((resolve) => {
      setConfirmation({
        title,
        detail,
        finish(confirmed) {
          setConfirmation(null);
          resolve(confirmed);
        },
      });
    });
  }

  async function updateCart(remove?: Course) {
    if (!cartPage?.items.length || !methodCode || cartBusy || loading || error) return;
    const items = cartPage.items;
    if (!remove && !(await ask("确认提交购物车", items.map((c) => c.courseName).join("、")))) return;
    setFeedback(null);
    setCartBusy(remove ? "正在移除课程…" : "正在核对购物车…");
    try {
      if (!remove) {
        if (items.length !== cartPage.total || items.some((c) => !c.actionId)) {
          throw new Error("课程信息不完整，未提交。请刷新购物车。");
        }
        const current = await api.queryCart(methodCode);
        const ids = new Set(current.items.map((c) => c.actionId));
        if (
          current.total !== items.length ||
          ids.size !== items.length ||
          items.some((c) => !ids.has(c.actionId))
        ) {
          setCartPage(current);
          throw new Error("购物车已变化，请核对课程后重新确认。");
        }
        for (const [i, course] of items.entries()) {
          setCartBusy(`正在预检（${i + 1}/${items.length}） · ${course.courseName}`);
          const check = await api.preflightCourse(methodCode, course.actionId);
          if (!check.allowed || check.code !== "1") {
            throw new Error(`${course.courseName} · ${check.message || "预检未通过"}，购物车未提交。`);
          }
        }
      }
      setCartBusy(remove ? "正在移除课程…" : "正在提交购物车…");
      const result = remove
        ? await api.removeFromCart(methodCode, [remove.actionId])
        : await api.submitCart(methodCode);
      setFeedback({ ok: result.success, text: result.message });
      setRefresh((n) => n + 1);
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setCartBusy("");
    }
  }

  const activeFilterCount =
    (college ? 1 : 0) + (category ? 1 : 0) + (campus ? 1 : 0) + (time.freeWeekday > 0 ? 1 : 0);

  useEffect(() => {
    void (async () => {
      try {
        const c = await api.getSelectionContext();
        setCtx(c);
        if (c.methods.length > 0) setMethodCode(c.methods[0].code);
      } catch (e: unknown) {
        const err = e as { isSessionExpired?: boolean; message?: string };
        if (err?.isSessionExpired) return onSessionExpired();
        setError(err?.message ?? String(e));
        setLoading(false);
      }
    })();
  }, [onSessionExpired]);

  useEffect(() => {
    if (!ctx) return;
    if (subTab === "browse" && (!methodCode || incomplete)) {
      setLoading(false);
      setCourses(null);
      return;
    }
    let ignore = false;
    setLoading(true);
    setError(null);
    const load = async () => {
      if (subTab === "browse") {
        setCourses(null);
        const result = await api.queryAvailableCourses({
          methodCode,
          college,
          category,
          campus,
          keyword: keyword.trim(),
          facing: "0",
          page,
          pageSize: 100,
          ...(time.freeWeekday ? time : {}),
        });
        if (!ignore) setCourses(result);
      } else if (subTab === "selected") {
        setSelectedPage(null);
        const result = await api.querySelectedCourses();
        if (!ignore) setSelectedPage(result);
      } else if (subTab === "cart") {
        setCartPage(null);
        const result = await api.queryCart(methodCode);
        if (!ignore) setCartPage(result);
      } else {
        const result = await api.querySelectionLogs();
        if (!ignore) setLogs(result);
      }
    };
    load()
      .catch((err) => {
        if (ignore) return;
        if (err?.isSessionExpired) return onSessionExpired();
        setError(err?.message ?? String(err));
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [
    ctx,
    subTab,
    methodCode,
    college,
    category,
    campus,
    keyword,
    time,
    incomplete,
    page,
    refresh,
    onSessionExpired,
  ]);

  const changeTime = (next: typeof ANY_TIME) => {
    setTime(next);
    setPage(1);
    setError(null);
  };

  const runPreflight = (actionId: string) => {
    setFeedback(null);
    return api.preflightCourse(methodCode, actionId);
  };

  const runSelect = async ({ actionId, courseName, previousPassed }: Course, mode: "select" | "cart") => {
    const confirmText = previousPassed
      ? `你已修读并通过「${courseName}」，确认${mode === "select" ? "再次选课" : "加入购物车"}吗？`
      : `确认${mode === "select" ? "直接选课" : "加入购物车"}「${courseName}」？`;
    if (!(await ask(mode === "select" ? "确认选课" : "加入购物车", confirmText))) return;
    setFeedback(null);
    const res =
      mode === "select"
        ? await api.selectCourse(methodCode, actionId)
        : await api.addToCart(methodCode, actionId);
    if (!res.success) {
      if (res.preflight?.allowed === false) return res.preflight;
      throw new Error(res.message || "操作未成功");
    }
    setFeedback({ ok: true, text: `「${courseName}」${res.message}` });
    setRefresh((n) => n + 1);
    return res.preflight;
  };

  const confirmDrop = async () => {
    if (!pendingDrop || dropping) return;
    setDropping(true);
    setFeedback(null);
    try {
      const res = await api.dropCourse(methodCode, pendingDrop.actionId);
      setFeedback({ ok: res.success, text: res.message });
      if (res.success) setRefresh((n) => n + 1);
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setDropping(false);
      setPendingDrop(null);
    }
  };

  return (
    <div className="space-y-3.5 lg:space-y-4">
      {/* Header + 4-way Sub-Tabs (full-width on mobile, compact single row on desktop) */}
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
            <h1 className="text-xl font-semibold leading-snug text-[var(--text-primary)]">选课中心</h1>
            <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
              {ctx?.term.termCode
                ? `${formatSelectionTerm(ctx.term.termCode)} · 提交前自动检查冲突`
                : "正在加载选课配置…"}
            </p>
          </div>
        </div>

        <div role="group" aria-label="选课功能切换" className="line-tabs grid w-full grid-cols-4 sm:w-auto">
          {(
            [
              ["browse", "可选课程"],
              ["selected", "已选课程"],
              ["cart", "购物车"],
              ["logs", "操作日志"],
            ] as const
          ).map(([k, label]) => {
            const count =
              k === "selected" && selectedPage
                ? selectedPage.total
                : k === "cart" && cartPage
                  ? cartPage.total
                  : null;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={subTab === k}
                onClick={() => setSubTab(k)}
                className={`flex min-h-8.5 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-0 text-[13px] transition-[background-color,color] duration-150 sm:px-3.5 ${
                  subTab === k
                    ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{label}</span>
                {count != null && count > 0 && (
                  <span
                    aria-hidden="true"
                    className="max-[370px]:hidden text-[11px] leading-none text-[var(--brand-ink)] tabular-nums"
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {error && <ErrorBanner message={error} onRetry={ctx ? () => setRefresh((n) => n + 1) : undefined} />}
      {feedback && (
        <div
          role="status"
          className={`rounded-xl border px-3.5 py-2.5 text-sm ${
            feedback.ok
              ? "border-[var(--ok-border)] bg-[var(--ok-soft)] text-[var(--ok-text)]"
              : "border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn-text)]"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Dynamic Selection Method Tabs (modest radius, no pill UI) */}
      {ctx && ctx.methods.length > 0 && (subTab === "browse" || subTab === "cart") && (
        <div className="flex flex-wrap items-center gap-2">
          {ctx.methods.map((m) => (
            <button
              key={m.code}
              type="button"
              onClick={() => {
                setMethodCode(m.code);
                setPage(1);
              }}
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
            <span className="text-xs text-[var(--text-muted)]">购物车按上方选课方式分类展示</span>
          )}
        </div>
      )}

      {subTab === "browse" && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="min-w-0 space-y-4">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:p-3.5">
              {/* Top row: Search + Mobile Filter Trigger (sm: 3-col selects eliminate 50% orphan void; lg: single 4-col row) */}
              <div className="flex items-center gap-2 sm:grid sm:grid-cols-3 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
                <div className="relative min-w-0 flex-1 sm:col-span-3 lg:col-span-1">
                  <IconSearch
                    size={15}
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <input
                    name="selectionKeyword"
                    aria-label="搜索课程"
                    type="search"
                    value={keyword}
                    onChange={(e) => {
                      setKeyword(e.target.value);
                      setPage(1);
                    }}
                    placeholder="课程名 / 代码 / 教师"
                    className="ui-input w-full pr-3 pl-9"
                  />
                </div>

                <button
                  type="button"
                  aria-expanded={mobileFiltersOpen}
                  onClick={() => setMobileFiltersOpen((v) => !v)}
                  className="inline-flex min-h-9.5 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 text-xs font-medium text-[var(--text-primary)] sm:hidden"
                >
                  <IconFilter size={14} />
                  <span>筛选</span>
                  {activeFilterCount > 0 && (
                    <span className="rounded-full bg-[var(--brand)] px-1.5 py-0.5 text-[11px] leading-none text-white tabular-nums">
                      {activeFilterCount}
                    </span>
                  )}
                </button>

                <select
                  name="selectionCollege"
                  aria-label="筛选学院"
                  value={college}
                  onChange={(e) => {
                    setCollege(e.target.value);
                    setPage(1);
                  }}
                  className="ui-select hidden min-w-0 sm:block"
                >
                  <option value="">全部学院</option>
                  {ctx?.colleges.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <select
                  name="selectionCategory"
                  aria-label="筛选课程类别"
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    setPage(1);
                  }}
                  className="ui-select hidden min-w-0 sm:block"
                >
                  <option value="">全部课程类别</option>
                  {ctx?.categories.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>

                <select
                  name="selectionCampus"
                  aria-label="筛选校区"
                  value={campus}
                  onChange={(e) => {
                    setCampus(e.target.value);
                    setPage(1);
                  }}
                  className="ui-select hidden min-w-0 sm:block"
                >
                  <option value="">全部校区</option>
                  {ctx?.campuses.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Mobile Expanded Select Panel */}
              {mobileFiltersOpen && (
                <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-[var(--border-subtle)] pt-2.5 sm:hidden">
                  <select
                    name="selectionCollegeMobile"
                    aria-label="筛选学院"
                    value={college}
                    onChange={(e) => {
                      setCollege(e.target.value);
                      setPage(1);
                    }}
                    className="ui-select w-full"
                  >
                    <option value="">全部学院</option>
                    {ctx?.colleges.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      name="selectionCategoryMobile"
                      aria-label="筛选课程类别"
                      value={category}
                      onChange={(e) => {
                        setCategory(e.target.value);
                        setPage(1);
                      }}
                      className="ui-select w-full min-w-0"
                    >
                      <option value="">全部课程类别</option>
                      {ctx?.categories.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      name="selectionCampusMobile"
                      aria-label="筛选校区"
                      value={campus}
                      onChange={(e) => {
                        setCampus(e.target.value);
                        setPage(1);
                      }}
                      className="ui-select w-full min-w-0"
                    >
                      <option value="">全部校区</option>
                      {ctx?.campuses.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Compact Idle Time Row (inline on sm+, collapsible with mobileFiltersOpen on <sm) */}
              {periods.length > 0 && (
                <fieldset
                  className={`mt-2.5 min-w-0 border-t border-[var(--border-subtle)] pt-2.5 ${
                    mobileFiltersOpen ? "block" : "hidden sm:block"
                  }`}
                >
                  <legend className="sr-only">按空闲时间筛选</legend>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="hidden text-xs font-medium text-[var(--text-muted)] sm:inline">
                      空闲时段
                    </span>
                    <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-[var(--text-secondary)] sm:flex-none">
                      <span className="sr-only">空闲星期</span>
                      <select
                        name="freeWeekday"
                        aria-label="空闲星期"
                        className="ui-select min-h-8.5! w-full py-1! sm:w-28"
                        value={time.freeWeekday}
                        onChange={(e) =>
                          changeTime(+e.target.value ? { ...time, freeWeekday: +e.target.value } : ANY_TIME)
                        }
                      >
                        <option value={0}>不限星期</option>
                        {DAYS.map((day, i) => (
                          <option key={day} value={i + 1}>
                            {day}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-[var(--text-secondary)] sm:flex-none">
                      <span className="sr-only">起始节次</span>
                      <select
                        name="freeStartPeriod"
                        aria-label="起始节次"
                        className="ui-select min-h-8.5! w-full py-1! sm:w-28"
                        value={time.freeStartPeriod}
                        disabled={!time.freeWeekday}
                        onChange={(e) => {
                          const start = Number(e.target.value);
                          changeTime({
                            ...time,
                            freeStartPeriod: start,
                            freeEndPeriod: start && time.freeEndPeriod >= start ? time.freeEndPeriod : 0,
                          });
                        }}
                      >
                        <option value={0}>起始节次</option>
                        {periods.map((p) => (
                          <option key={p} value={p}>
                            第 {p} 节
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex min-w-0 flex-1 items-center gap-1.5 text-xs text-[var(--text-secondary)] sm:flex-none">
                      <span className="sr-only">结束节次</span>
                      <select
                        name="freeEndPeriod"
                        aria-label="结束节次"
                        className="ui-select min-h-8.5! w-full py-1! sm:w-28"
                        value={time.freeEndPeriod}
                        disabled={!time.freeStartPeriod}
                        onChange={(e) => changeTime({ ...time, freeEndPeriod: Number(e.target.value) })}
                      >
                        <option value={0}>结束节次</option>
                        {periods
                          .filter((p) => p >= time.freeStartPeriod)
                          .map((p) => (
                            <option key={p} value={p}>
                              第 {p} 节
                            </option>
                          ))}
                      </select>
                    </label>
                    {time.freeWeekday > 0 && (
                      <button
                        type="button"
                        onClick={() => changeTime(ANY_TIME)}
                        className="min-h-8.5 rounded-lg px-2.5 text-xs font-medium text-[var(--brand-ink)] hover:bg-[var(--brand-soft)]"
                      >
                        清除时间
                      </button>
                    )}
                  </div>
                </fieldset>
              )}
            </div>

            {incomplete ? (
              <p role="status" className="py-8 text-center text-sm text-[var(--text-muted)]">
                选好起始和结束节次后，自动查询空闲时段的课程。
              </p>
            ) : loading ? (
              <Card className="py-12 text-center text-sm text-[var(--text-muted)]">正在查询可选课程…</Card>
            ) : error ? null : !courses || courses.items.length === 0 ? (
              <EmptyState title="暂无符合条件的可选课程" detail="尝试放宽关键词或筛选条件" />
            ) : (
              <div className="space-y-3">
                <SelectionResults
                  courses={courses}
                  searching={!!keyword.trim()}
                  onManage={() => setSubTab("selected")}
                  onPreflight={runPreflight}
                  onSelect={runSelect}
                  onSessionExpired={onSessionExpired}
                />
                {courses.total > courses.pageSize && (
                  <nav
                    aria-label="可选课程翻页"
                    className="flex items-center justify-center gap-4 pt-1 text-xs font-medium"
                  >
                    <button
                      type="button"
                      disabled={page === 1}
                      onClick={() => setPage(page - 1)}
                      className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-[var(--text-primary)] disabled:opacity-40"
                    >
                      上一页
                    </button>
                    <span className="tabular-nums text-[var(--text-secondary)]">
                      {page} / {Math.ceil(courses.total / courses.pageSize)}
                    </span>
                    <button
                      type="button"
                      disabled={page * courses.pageSize >= courses.total}
                      onClick={() => setPage(page + 1)}
                      className="min-h-9 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-[var(--text-primary)] disabled:opacity-40"
                    >
                      下一页
                    </button>
                  </nav>
                )}
              </div>
            )}
          </div>
          {wide && methodCode && (
            <SelectionSummary key={`${methodCode}-${refresh}`} methodCode={methodCode} onOpen={setSubTab} />
          )}
        </div>
      )}

      {subTab === "selected" && (
        <Card className="overflow-hidden p-0!">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] sm:px-5">
            <span>
              {selectedPage
                ? `已选 ${selectedPage.total} 门 · 共 ${selectedPage.totalCredits.toFixed(1)} 学分`
                : "本学期已选课程"}
            </span>
          </div>
          {loading ? (
            <div className="py-12 text-center text-sm text-[var(--text-muted)]">加载中…</div>
          ) : !selectedPage || selectedPage.items.length === 0 ? (
            <div className="p-5">
              <EmptyState
                compact
                title="暂无已选课程"
                action={
                  <button
                    type="button"
                    onClick={() => setSubTab("browse")}
                    className="min-h-9 rounded-xl bg-[var(--brand)] px-4 text-xs font-medium text-white"
                  >
                    去浏览可选课程
                  </button>
                }
              />
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {selectedPage.items.map((c) => (
                <div
                  key={c.actionId + c.courseCode}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)]">{c.courseName}</span>
                      {c.lotteryStatus && <Badge tone="brand">{c.lotteryStatus}</Badge>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                      <span>{c.credits.toFixed(1)} 学分</span>
                      {c.teacher && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{c.teacher}</span>
                        </>
                      )}
                      {c.scheduleTime && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{c.scheduleTime}</span>
                        </>
                      )}
                      {c.scheduleLocation && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{c.scheduleLocation}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingDrop(c)}
                    className="min-h-9 shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 text-xs font-medium text-[var(--danger-text)] transition-[filter] duration-150 hover:brightness-95"
                  >
                    退课
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {subTab === "cart" && (
        <Card className="overflow-hidden p-0!">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] sm:px-5">
            <span>{cartPage ? `当前分类购物车共 ${cartPage.items.length} 门` : "选课购物车"}</span>
            {cartPage && cartPage.items.length > 0 && (
              <button
                type="button"
                disabled={loading || !!error || !!cartBusy}
                onClick={() => void updateCart()}
                className="min-h-8 rounded-lg bg-[var(--brand)] px-3 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
              >
                提交购物车
              </button>
            )}
          </div>
          {loading ? (
            <div className="py-12 text-center text-sm text-[var(--text-muted)]">加载中…</div>
          ) : !cartPage || cartPage.items.length === 0 ? (
            <div className="p-5">
              <EmptyState
                compact
                title="购物车为空"
                detail="可将意向课程先加入购物车，在课表页叠加核对周次后再统一提交"
                action={
                  <button
                    type="button"
                    onClick={() => setSubTab("browse")}
                    className="min-h-9 rounded-xl bg-[var(--brand)] px-4 text-xs font-medium text-white hover:bg-[var(--brand-hover)]"
                  >
                    去浏览可选课程
                  </button>
                }
              />
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {cartPage.items.map((c) => (
                <div
                  key={c.actionId + c.courseCode}
                  className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)]">{c.courseName}</div>
                    <div className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                      {[c.credits ? `${c.credits.toFixed(1)} 学分` : "", c.teacher, c.scheduleTime]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!!cartBusy}
                    onClick={() => void updateCart(c)}
                    className="min-h-9 shrink-0 rounded-lg border border-[var(--border-strong)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                  >
                    移除
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {subTab === "logs" && (
        <Card className="overflow-hidden p-0!">
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] sm:px-5">
            选课操作记录{logs.length > 0 ? ` · 共 ${logs.length} 条` : ""}
          </div>
          {loading ? (
            <div className="py-12 text-center text-sm text-[var(--text-muted)]">加载中…</div>
          ) : logs.length === 0 ? (
            <div className="p-5">
              <EmptyState compact title="暂无操作记录" />
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {logs.map((l, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Badge tone={logBadgeTone(l.action)}>{l.action || "记录"}</Badge>
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {l.courseName || l.courseCode}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs text-[var(--text-muted)] tabular-nums">{l.time}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {confirmation && (
        <Modal
          label={confirmation.title}
          onClose={() => confirmation.finish(false)}
          className="w-full max-w-md space-y-4"
        >
          <h2 className="text-lg font-semibold">{confirmation.title}</h2>
          <p className="text-sm leading-relaxed">{confirmation.detail}</p>
          <p className="text-xs text-[var(--text-muted)]">提交前将检查时间冲突，提交失败后不会自动重试。</p>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              className="min-h-11 rounded-lg bg-[var(--bg-subtle)]"
              onClick={() => confirmation.finish(false)}
            >
              取消
            </button>
            <button
              type="button"
              className="min-h-11 rounded-lg bg-[var(--brand)] text-white"
              onClick={() => confirmation.finish(true)}
            >
              确认并预检
            </button>
          </div>
        </Modal>
      )}

      {cartBusy && (
        <Modal busy label="购物车处理进度" onClose={() => {}} className="w-full max-w-md space-y-4">
          <h2 className="font-semibold">购物车</h2>
          <p role="status" className="text-sm text-[var(--brand-ink)]">
            {cartBusy}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">请勿重复提交。操作失败后不会自动重试。</p>
        </Modal>
      )}

      {pendingDrop && (
        <Modal
          label="确认退课"
          busy={dropping}
          onClose={() => {
            if (!dropping) setPendingDrop(null);
          }}
          className="w-full max-w-md space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">确认退选课程</h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                退课操作将直接提交至教务系统且不会自动重试。
              </p>
            </div>
            <ModalCloseButton
              onClick={() => {
                if (!dropping) setPendingDrop(null);
              }}
            />
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3.5 py-3 text-sm font-semibold text-[var(--text-primary)]">
            {pendingDrop.courseName}
            <p className="mt-2 text-xs font-normal text-[var(--text-secondary)]">
              {[
                pendingDrop.courseCode,
                pendingDrop.scheduleTime,
                pendingDrop.scheduleLocation,
                `${pendingDrop.credits.toFixed(1)} 学分`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={dropping}
              onClick={() => setPendingDrop(null)}
              className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={dropping}
              onClick={() => void confirmDrop()}
              className="min-h-11 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white transition-[filter] duration-150 hover:brightness-95 disabled:opacity-50"
            >
              {dropping ? "正在退课…" : "确认退课"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
