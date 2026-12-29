import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "@mantine/core";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type SelectionContext,
  type SelectionCoursePage,
  type SelectionLogItem,
} from "../lib/transport";
import { useCompositionState, useDebouncedValue } from "../lib/useDebounce";
import {
  ANY_FREE_TIME,
  type FreeTimeFilter,
  type SelectionSortMode,
} from "../lib/selection";
import { Card, EmptyState, ErrorBanner, SkeletonList } from "../components/UI";
import { Button } from "../components/ui/button";
import { PaginationBar } from "../components/PaginationBar";
import { SelectionResults } from "./SelectionResults";
import { SelectionAnnouncements } from "./selection/SelectionAnnouncements";
import { SelectionFilters } from "./selection/SelectionFilters";
import {
  SelectionHeader,
  type CartSummary,
  type SelectionSubTab,
} from "./selection/SelectionHeader";
import { SelectionSelectedTab } from "./selection/SelectionSelectedTab";
import { SelectionCartTab } from "./selection/SelectionCartTab";
import { RecentOperation, SelectionLogsTab } from "./selection/SelectionLogsTab";
import { SelectionDialogs } from "./selection/SelectionDialogs";
import { useSelectionActions } from "./selection/useSelectionActions";
import { useSessionCourseHistory } from "./selection/useSelectionHistory";

export interface SelectionPageProps {
  onBack?: () => void;
  onSessionExpired: () => void;
  onOpenCartSchedule?: () => void;
}

export function SelectionPage({
  onBack: _onBack,
  onSessionExpired,
  onOpenCartSchedule,
}: SelectionPageProps) {
  const [ctx, setCtx] = useState<SelectionContext | null>(null);
  const [subTab, setSubTab] = useState<SelectionSubTab>("browse");
  const [methodCode, setMethodCode] = useState("");
  const logsTab = useRef<HTMLButtonElement>(null);

  const [cartSummary, setCartSummary] = useState<CartSummary | null>(null);
  const [cartSummaryFailed, setCartSummaryFailed] = useState(false);

  const [college, setCollege] = useState("");
  const [category, setCategory] = useState("");
  const [campus, setCampus] = useState("");
  const [keyword, setKeyword] = useState("");
  const { composing, compositionProps } = useCompositionState();
  const debouncedKeyword = useDebouncedValue(keyword, 280, composing);
  const queryKeyword = keyword.trim() === "" ? "" : debouncedKeyword.trim();

  const [time, setTime] = useState<FreeTimeFilter>(ANY_FREE_TIME);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [sort, setSort] = useState<SelectionSortMode>("default");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [contextAttempt, setContextAttempt] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState(1);

  const incomplete = time.freeWeekday > 0 && !time.freeEndPeriod;
  const history = useSessionCourseHistory(onSessionExpired);

  const [courses, setCourses] = useState<SelectionCoursePage | null>(null);
  const [selectedPage, setSelectedPage] = useState<SelectionCoursePage | null>(null);
  const [cartPage, setCartPage] = useState<SelectionCoursePage | null>(null);
  const [logs, setLogs] = useState<SelectionLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const triggerRefresh = useCallback(() => setRefresh((n) => n + 1), []);
  const handleManageSelected = useCallback(() => setSubTab("selected"), []);

  const actions = useSelectionActions({
    methodCode,
    cartPage,
    loading,
    error,
    onCartPageSync: setCartPage,
    onMutated: triggerRefresh,
    onSessionExpired,
  });

  const activeFilterCount =
    (college ? 1 : 0) +
    (category ? 1 : 0) +
    (campus ? 1 : 0) +
    (time.freeWeekday > 0 ? 1 : 0) +
    (sort !== "default" ? 1 : 0);

  function clearFilters() {
    setCollege("");
    setCategory("");
    setCampus("");
    setKeyword("");
    setTime(ANY_FREE_TIME);
    setOnlyAvailable(false);
    setSort("default");
    setPage(1);
  }

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setError(null);
    setLoading(true);
    void (async () => {
      try {
        const c = await api.getSelectionContext({ signal: controller.signal });
        if (!active) return;
        setCtx(c);
        if (c.methods.length > 0) setMethodCode(c.methods[0].code);
      } catch (e) {
        if (!active || isAbortError(e)) return;
        if (isSessionExpiredError(e)) {
          onSessionExpired();
          return;
        }
        setError(getErrorMessage(e));
        setLoading(false);
      }
    })();
    return () => {
      active = false;
      controller.abort();
    };
  }, [onSessionExpired, contextAttempt]);

  useEffect(() => {
    if (!ctx || !methodCode || subTab !== "browse") return;
    const controller = new AbortController();
    let active = true;
    setCartSummaryFailed(false);
    void api.queryCart(methodCode, { signal: controller.signal }).then(
      (data) => {
        if (!active) return;
        setCartSummary({ methodCode, total: data.total, totalCredits: data.totalCredits });
      },
      (err) => {
        if (!active || isAbortError(err)) return;
        if (isSessionExpiredError(err)) {
          onSessionExpired();
          return;
        }
        setCartSummary((prev) => (prev?.methodCode === methodCode ? null : prev));
        setCartSummaryFailed(true);
      }
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, [ctx, methodCode, subTab, refresh, onSessionExpired]);

  useEffect(() => {
    if (!ctx) return;
    if (subTab === "browse" && (!methodCode || incomplete)) {
      setLoading(false);
      setCourses(null);
      return;
    }
    const controller = new AbortController();
    let ignore = false;
    setLoading(true);
    setError(null);
    const load = async () => {
      if (subTab === "browse") {
        setCourses(null);
        const result = await api.queryAvailableCourses(
          {
            methodCode,
            college,
            category,
            campus,
            keyword: queryKeyword,
            facing: "0",
            page,
            pageSize: 100,
            ...(time.freeWeekday ? time : {}),
          },
          { signal: controller.signal }
        );
        if (!ignore) setCourses(result);
      } else if (subTab === "selected") {
        setSelectedPage(null);
        const result = await api.querySelectedCourses({ signal: controller.signal });
        if (!ignore) setSelectedPage(result);
      } else if (subTab === "cart") {
        setCartPage(null);
        setCartSummaryFailed(false);
        const result = await api.queryCart(methodCode, { signal: controller.signal });
        if (!ignore) {
          setCartPage(result);
          setCartSummary({ methodCode, total: result.total, totalCredits: result.totalCredits });
        }
      } else {
        const result = await api.querySelectionLogs({ signal: controller.signal });
        if (!ignore) setLogs(result);
      }
    };
    load()
      .catch((err) => {
        if (ignore || isAbortError(err)) return;
        if (subTab === "cart") {
          setCartSummary((prev) => (prev?.methodCode === methodCode ? null : prev));
          setCartSummaryFailed(true);
        }
        if (isSessionExpiredError(err)) {
          onSessionExpired();
          return;
        }
        setError(getErrorMessage(err));
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
      controller.abort();
    };
  }, [
    ctx,
    subTab,
    methodCode,
    college,
    category,
    campus,
    queryKeyword,
    time,
    incomplete,
    page,
    refresh,
    onSessionExpired,
  ]);

  const changeTime = (next: FreeTimeFilter) => {
    setTime(next);
    setPage(1);
    setError(null);
  };

  const totalPages =
    courses && courses.pageSize > 0 ? Math.max(1, Math.ceil(courses.total / courses.pageSize)) : 1;

  return (
    <div className="space-y-4 lg:space-y-5">
      <SelectionHeader
        ctx={ctx}
        subTab={subTab}
        methodCode={methodCode}
        cartSummary={cartSummary}
        cartSummaryFailed={cartSummaryFailed}
        selectedTotal={selectedPage?.total ?? 0}
        logsTabRef={logsTab}
        onSubTabChange={setSubTab}
        onMethodChange={(code) => {
          setMethodCode(code);
          setPage(1);
        }}
      />

      {ctx && ctx.announcements.length > 0 && (
        <SelectionAnnouncements announcements={ctx.announcements} />
      )}

      {error && (
        <ErrorBanner
          message={error}
          onRetry={() => (ctx ? setRefresh : setContextAttempt)((n) => n + 1)}
        />
      )}
      {actions.feedback && (
        <Alert
          role="status"
          variant="light"
          color={actions.feedback.ok ? "green" : "orange"}
          radius={16}
          className={
            actions.feedback.ok
              ? "border border-[var(--ok-border)] bg-[var(--ok-soft)] px-4 py-3 text-sm text-[var(--ok-text)]"
              : "border border-[var(--warn-border)] bg-[var(--warn-soft)] px-4 py-3 text-sm text-[var(--warn-text)]"
          }
          styles={{ message: { color: "inherit", fontWeight: 500 } }}
        >
          {actions.feedback.text}
        </Alert>
      )}

      {subTab === "browse" && (
        <>
          <div className="min-w-0 space-y-4">
            <SelectionFilters
              ctx={ctx}
              keyword={keyword}
              onKeywordChange={(v) => {
                setKeyword(v);
                setPage(1);
              }}
              compositionProps={compositionProps}
              college={college}
              onCollegeChange={(v) => {
                setCollege(v);
                setPage(1);
              }}
              category={category}
              onCategoryChange={(v) => {
                setCategory(v);
                setPage(1);
              }}
              campus={campus}
              onCampusChange={(v) => {
                setCampus(v);
                setPage(1);
              }}
              time={time}
              onTimeChange={changeTime}
              onlyAvailable={onlyAvailable}
              onOnlyAvailableChange={setOnlyAvailable}
              sort={sort}
              onSortChange={setSort}
              filtersOpen={filtersOpen}
              onFiltersOpenChange={setFiltersOpen}
              activeFilterCount={activeFilterCount}
              onClearFilters={clearFilters}
            />

            {incomplete ? (
              <EmptyState
                compact
                title="请先选好空闲时段的起止节次"
                detail="选好起始和结束节次后，自动查询空闲时段的课程。"
                action={
                  <Button variant="secondary" size="sm" onClick={() => setFiltersOpen(true)}>
                    打开筛选
                  </Button>
                }
              />
            ) : loading ? (
              <Card className="p-0!">
                <SkeletonList rows={5} label="正在查询可选课程…" />
              </Card>
            ) : error ? null : !courses || courses.items.length === 0 ? (
              <EmptyState title="暂无符合条件的可选课程" detail="尝试放宽关键词或筛选条件" />
            ) : (
              <div className="space-y-3.5">
                <SelectionResults
                  courses={courses}
                  searching={!!queryKeyword}
                  onlyAvailable={onlyAvailable}
                  sort={sort}
                  onResetAvailableOnly={() => setOnlyAvailable(false)}
                  history={history}
                  onManage={handleManageSelected}
                  onPreflight={actions.runPreflight}
                  onSelect={actions.runSelect}
                  onSessionExpired={onSessionExpired}
                />
                <PaginationBar
                  page={page}
                  totalPages={totalPages}
                  onPageChange={setPage}
                  label="可选课程翻页"
                  className="pt-1"
                />
              </div>
            )}
          </div>
          {methodCode && (
            <RecentOperation
              key={refresh}
              onSessionExpired={onSessionExpired}
              onOpen={() => {
                setSubTab("logs");
                logsTab.current?.focus();
              }}
            />
          )}
        </>
      )}

      {subTab === "selected" && (
        <SelectionSelectedTab
          loading={loading}
          selectedPage={selectedPage}
          onBrowse={() => setSubTab("browse")}
          onRequestDrop={actions.setPendingDrop}
        />
      )}

      {subTab === "cart" && (
        <SelectionCartTab
          loading={loading}
          error={error}
          cartBusy={actions.cartBusy}
          cartPage={cartPage}
          onBrowse={() => setSubTab("browse")}
          onOpenCartSchedule={onOpenCartSchedule}
          onSubmitCart={() => void actions.updateCart()}
          onRemoveFromCart={(course) => void actions.updateCart(course)}
        />
      )}

      {subTab === "logs" && <SelectionLogsTab loading={loading} logs={logs} />}

      <SelectionDialogs
        confirmation={actions.confirmation}
        cartBusy={actions.cartBusy}
        cartProgress={actions.cartProgress}
        pendingDrop={actions.pendingDrop}
        dropping={actions.dropping}
        onCancelDrop={() => {
          if (!actions.dropping) actions.setPendingDrop(null);
        }}
        onConfirmDrop={() => void actions.confirmDrop()}
      />
    </div>
  );
}
