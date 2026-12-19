import { useEffect, useState } from "react";
import {
  api,
  type PreflightResult,
  type SelectionContext,
  type SelectionCoursePage,
  type SelectionLogItem,
} from "../lib/transport";
import { Badge, Card, EmptyState, ErrorBanner, SectionTitle } from "../components/UI";
import { IconBack } from "../components/Icons";

const DAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const ANY_TIME = { freeWeekday: 0, freeStartPeriod: 0, freeEndPeriod: 0 };
const timeSelect = "mt-1 block w-full min-w-0 rounded-xl border border-slate-200 bg-white px-2 py-2 text-sm text-slate-800 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

type SubTab = "browse" | "selected" | "cart" | "logs";

export function SelectionPage({
  onBack,
  onSessionExpired,
}: {
  onBack: () => void;
  onSessionExpired: () => void;
}) {
  const [ctx, setCtx] = useState<SelectionContext | null>(null);
  const [subTab, setSubTab] = useState<SubTab>("browse");
  const [methodCode, setMethodCode] = useState("");
  const [college, setCollege] = useState("");
  const [category, setCategory] = useState("");
  const [campus, setCampus] = useState("");
  const [keyword, setKeyword] = useState("");
  const [time, setTime] = useState(ANY_TIME);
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
  const [preflightInfo, setPreflightInfo] = useState<Record<string, PreflightResult>>({});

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
          methodCode, college, category, campus, keyword: keyword.trim(), facing: "0",
          page, pageSize: 50, ...(time.freeWeekday ? time : {}),
        });
        if (!ignore) setCourses(result);
      } else if (subTab === "selected") {
        const result = await api.querySelectedCourses();
        if (!ignore) setSelectedPage(result);
      } else if (subTab === "cart") {
        const result = await api.queryCart(methodCode);
        if (!ignore) setCartPage(result);
      } else {
        const result = await api.querySelectionLogs();
        if (!ignore) setLogs(result);
      }
    };
    load().catch((err) => {
      if (ignore) return;
      if (err?.isSessionExpired) return onSessionExpired();
      setError(err?.message ?? String(err));
    }).finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [ctx, subTab, methodCode, college, category, campus, keyword, time, incomplete, page, refresh, onSessionExpired]);

  const changeTime = (next: typeof ANY_TIME) => {
    setTime(next);
    setPage(1);
    setError(null);
  };

  const runPreflight = async (actionId: string) => {
    setFeedback(null);
    try {
      const pf = await api.preflightCourse(methodCode, actionId);
      setPreflightInfo((prev) => ({ ...prev, [actionId]: pf }));
      setFeedback({ ok: pf.allowed, text: `预检结果（${pf.code || "未知"}）：${pf.message}` });
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  const runSelect = async (actionId: string, courseName: string, mode: "select" | "cart") => {
    if (!window.confirm(`确认${mode === "select" ? "直接选课" : "加入购物车"}「${courseName}」？系统将先执行冲突预检。`)) {
      return;
    }
    setFeedback(null);
    try {
      const res =
        mode === "select"
          ? await api.selectCourse(methodCode, actionId)
          : await api.addToCart(methodCode, actionId);
      if (res.preflight) {
        setPreflightInfo((prev) => ({ ...prev, [actionId]: res.preflight! }));
      }
      setFeedback({ ok: res.success, text: res.message });
      if (res.success) setRefresh((n) => n + 1);
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  const runDrop = async (actionId: string, courseName: string) => {
    if (!window.confirm(`确认退选「${courseName}」吗？退课操作不会自动重试。`)) return;
    setFeedback(null);
    try {
      const res = await api.dropCourse(methodCode, actionId);
      setFeedback({ ok: res.success, text: res.message });
      if (res.success) setSelectedPage(await api.querySelectedCourses());
    } catch (e) {
      setFeedback({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
          >
            <IconBack size={18} />
          </button>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">选课中心</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {ctx?.term.termCode ? `当前选课学期 ${ctx.term.termCode} · 写操作强制冲突预检` : "正在加载选课配置…"}
            </p>
          </div>
        </div>

        <div className="flex rounded-xl bg-slate-100 p-1 text-xs font-medium dark:bg-slate-900">
          {(
            [
              ["browse", "可选课程"],
              ["selected", "已选课程"],
              ["cart", "购物车"],
              ["logs", "操作日志"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSubTab(k)}
              className={`rounded-lg px-3 py-1.5 ${
                subTab === k
                  ? "bg-white text-indigo-600 shadow-xs dark:bg-slate-800 dark:text-indigo-400"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={ctx ? () => setRefresh((n) => n + 1) : undefined} />}
      {feedback && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-sm ${
            feedback.ok
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {ctx && ctx.methods.length > 0 && (subTab === "browse" || subTab === "cart") && (
        <div className="flex flex-wrap gap-2">
          {ctx.methods.map((m) => (
            <button
              key={m.code}
              type="button"
              onClick={() => { setMethodCode(m.code); setPage(1); }}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition ${
                methodCode === m.code
                  ? "border-indigo-500 bg-indigo-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}

      {subTab === "browse" && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 [&>select]:min-w-0" onChange={() => setPage(1)}>
            <input
              name="selectionKeyword"
              aria-label="搜索课程"
              type="search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="课程名 / 代码 / 教师"
              className="col-span-2 rounded-xl placeholder:text-slate-500 dark:placeholder:text-slate-400 border border-slate-200 bg-white px-3.5 py-2 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 sm:col-span-1"
            />
            <select
              name="selectionCollege"
              aria-label="筛选学院"
              value={college}
              onChange={(e) => setCollege(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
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
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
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
              onChange={(e) => setCampus(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="">全部校区</option>
              {ctx?.campuses.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {periods.length > 0 && (
            <fieldset className="min-w-0 text-xs text-slate-600 dark:text-slate-300">
              <legend className="sr-only">按空闲时间筛选</legend>
              <div className="grid grid-cols-3 items-end gap-2 sm:flex sm:gap-3">
                <label className="min-w-0 sm:w-36">
                  空闲星期
                  <select name="freeWeekday" className={timeSelect} value={time.freeWeekday}
                    onChange={(e) => changeTime(+e.target.value ? { ...time, freeWeekday: +e.target.value } : ANY_TIME)}>
                    <option value={0}>不限</option>
                    {DAYS.map((day, i) => <option key={day} value={i + 1}>{day}</option>)}
                  </select>
                </label>
                <label className="min-w-0 sm:w-32">
                  起始节次
                  <select name="freeStartPeriod" className={timeSelect} value={time.freeStartPeriod} disabled={!time.freeWeekday}
                    onChange={(e) => {
                      const start = Number(e.target.value);
                      changeTime({ ...time, freeStartPeriod: start, freeEndPeriod: start && time.freeEndPeriod >= start ? time.freeEndPeriod : 0 });
                    }}>
                    <option value={0}>请选择</option>
                    {periods.map((p) => <option key={p} value={p}>第 {p} 节</option>)}
                  </select>
                </label>
                <label className="min-w-0 sm:w-32">
                  结束节次
                  <select name="freeEndPeriod" className={timeSelect} value={time.freeEndPeriod} disabled={!time.freeStartPeriod}
                    onChange={(e) => changeTime({ ...time, freeEndPeriod: Number(e.target.value) })}>
                    <option value={0}>请选择</option>
                    {periods.filter((p) => p >= time.freeStartPeriod).map((p) => <option key={p} value={p}>第 {p} 节</option>)}
                  </select>
                </label>
                {time.freeWeekday > 0 && (
                  <button type="button" onClick={() => changeTime(ANY_TIME)}
                    className="col-span-3 min-h-11 justify-self-end px-1 py-2 text-indigo-700 dark:text-indigo-300">清除时间</button>
                )}
              </div>
            </fieldset>
          )}

          {incomplete ? (
            <p role="status" className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">选好起始和结束节次后，自动查询空闲时段的课程。</p>
          ) : loading ? (
            <Card className="py-12 text-center text-xs text-slate-400">正在查询可选课程…</Card>
          ) : error ? null : !courses || courses.items.length === 0 ? (
            <EmptyState title="暂无符合条件的可选课程" />
          ) : (
            <div className="space-y-2.5">
              {courses.items.map((c) => {
                const pf = preflightInfo[c.actionId];
                return (
                  <Card key={c.actionId + c.courseCode}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold">{c.courseName}</span>
                          <Badge tone="indigo">{c.credits.toFixed(1)} 学分</Badge>
                          {c.courseCategory && <Badge>{c.courseCategory}</Badge>}
                          {c.isSelected && <Badge tone="emerald">已选</Badge>}
                        </div>
                        <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                          {[c.teacher, c.scheduleTime, c.scheduleLocation, c.campus]
                            .filter(Boolean)
                            .join(" · ")}
                        </div>
                        {c.capacity != null && (
                          <div className="mt-1 text-xs text-slate-400 tabular-nums">
                            人数 {c.selectedCount ?? 0} / {c.capacity}
                          </div>
                        )}
                        {pf && (
                          <div className="mt-1.5 text-xs">
                            <Badge
                              tone={
                                pf.status === "clear"
                                  ? "emerald"
                                  : pf.status === "conflict"
                                    ? "amber"
                                    : "rose"
                              }
                            >
                              预检：{pf.message}
                            </Badge>
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2 text-xs max-sm:w-full max-sm:[&>button]:min-h-11 max-sm:[&>button]:flex-1">
                        {c.isSelected ? (
                          <button
                            type="button"
                            onClick={() => setSubTab("selected")}
                            className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 font-medium text-emerald-700 hover:bg-emerald-100/70 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                          >
                            已选 · 去管理
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => runPreflight(c.actionId)}
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 hover:bg-slate-50 dark:border-slate-700"
                            >
                              冲突预检
                            </button>
                            <button
                              type="button"
                              onClick={() => runSelect(c.actionId, c.courseName, "cart")}
                              className="rounded-lg border border-indigo-200 px-2.5 py-1.5 text-indigo-600 hover:bg-indigo-50 dark:border-indigo-900 dark:text-indigo-400"
                            >
                              加购物车
                            </button>
                            <button
                              type="button"
                              onClick={() => runSelect(c.actionId, c.courseName, "select")}
                              className="rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-500"
                            >
                              选课
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
              {courses.total > courses.pageSize && (
                <nav aria-label="可选课程翻页" className="flex items-center justify-center gap-4 text-sm">
                  <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)} className="p-2 disabled:opacity-40">上一页</button>
                  <span>{page} / {Math.ceil(courses.total / courses.pageSize)}</span>
                  <button type="button" disabled={page * courses.pageSize >= courses.total} onClick={() => setPage(page + 1)} className="p-2 disabled:opacity-40">下一页</button>
                </nav>
              )}
            </div>
          )}
        </>
      )}

      {subTab === "selected" && (
        <Card>
          <SectionTitle
            title="已选课程"
            subtitle={
              selectedPage
                ? `共 ${selectedPage.total} 门 · ${selectedPage.totalCredits.toFixed(1)} 学分`
                : undefined
            }
          />
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">加载中…</div>
          ) : !selectedPage || selectedPage.items.length === 0 ? (
            <EmptyState title="暂无已选课程" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {selectedPage.items.map((c) => (
                <div
                  key={c.actionId + c.courseCode}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{c.courseName}</span>
                      <Badge>{c.credits.toFixed(1)} 学分</Badge>
                      {c.lotteryStatus && <Badge tone="indigo">{c.lotteryStatus}</Badge>}
                    </div>
                    <div className="mt-1 text-xs text-slate-400">
                      {[c.teacher, c.scheduleTime, c.scheduleLocation].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => runDrop(c.actionId, c.courseName)}
                    className="shrink-0 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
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
        <Card>
          <SectionTitle
            title="选课购物车"
            action={
              cartPage && cartPage.items.length > 0 ? (
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm("确认提交购物车中的全部课程吗？")) return;
                    const res = await api.submitCart(methodCode);
                    setFeedback({ ok: res.success, text: res.message });
                    setCartPage(await api.queryCart(methodCode));
                  }}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white"
                >
                  提交购物车
                </button>
              ) : undefined
            }
          />
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">加载中…</div>
          ) : !cartPage || cartPage.items.length === 0 ? (
            <EmptyState title="购物车为空" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {cartPage.items.map((c) => (
                <div
                  key={c.actionId + c.courseCode}
                  className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div>
                    <div className="text-sm font-medium">{c.courseName}</div>
                    <div className="text-xs text-slate-400">
                      {[c.teacher, c.scheduleTime].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await api.removeFromCart(methodCode, [c.actionId]);
                      setFeedback({ ok: res.success, text: res.message });
                      setCartPage(await api.queryCart(methodCode));
                    }}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-500 dark:border-slate-700"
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
        <Card>
          <SectionTitle title="选课操作日志" />
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-400">加载中…</div>
          ) : logs.length === 0 ? (
            <EmptyState title="暂无操作记录" />
          ) : (
            <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {logs.map((l, idx) => (
                <div key={idx} className="flex items-center justify-between py-2.5">
                  <div>
                    <span className="font-medium">{l.courseName || l.courseCode}</span>
                    <span className="ml-2 text-slate-400">{l.action}</span>
                  </div>
                  <span className="tabular-nums text-slate-400">{l.time}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
