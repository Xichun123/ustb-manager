import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  getErrorMessage,
  isSessionExpiredError,
  type SelectionCoursePage,
} from "../../lib/transport";
import { resolveDropMethodCode, type Course } from "../../lib/selection";

export interface SelectionConfirmationItem {
  courseName: string;
  courseCode?: string;
  credits?: number;
  scheduleTime?: string;
  scheduleLocation?: string;
}

export interface SelectionConfirmation {
  title: string;
  detail: string;
  items?: SelectionConfirmationItem[];
  totalCredits?: number;
  finish: (confirmed: boolean) => void;
}

export interface SelectionFeedback {
  ok: boolean;
  text: string;
}

export interface CartBusyProgress {
  current: number;
  total: number;
}

export function useSelectionActions({
  methodCode,
  cartPage,
  loading,
  error,
  onCartPageSync,
  onMutated,
  onSessionExpired,
}: {
  methodCode: string;
  cartPage: SelectionCoursePage | null;
  loading: boolean;
  error: string | null;
  onCartPageSync: (page: SelectionCoursePage) => void;
  onMutated: () => void;
  onSessionExpired: () => void;
}) {
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [feedback, setFeedback] = useState<SelectionFeedback | null>(null);
  const [pendingDrop, setPendingDrop] = useState<Course | null>(null);
  const [dropping, setDropping] = useState(false);
  const [cartBusy, setCartBusy] = useState("");
  const [cartProgress, setCartProgress] = useState<CartBusyProgress | null>(null);
  const [confirmation, setConfirmation] = useState<SelectionConfirmation | null>(null);

  const ask = useCallback(
    (
      title: string,
      detail: string,
      extra?: Pick<SelectionConfirmation, "items" | "totalCredits">
    ) => {
      return new Promise<boolean>((resolve) => {
        setConfirmation({
          title,
          detail,
          ...extra,
          finish(confirmed) {
            setConfirmation(null);
            resolve(confirmed);
          },
        });
      });
    },
    []
  );

  const updateCart = async (remove?: Course) => {
    if (!cartPage?.items.length || !methodCode || cartBusy || loading || error) return;
    const items = cartPage.items;
    if (!remove) {
      const totalCredits =
        cartPage.totalCredits ??
        items.reduce((sum, item) => sum + (Number.isFinite(item.credits) ? item.credits : 0), 0);
      const confirmed = await ask(
        "确认提交购物车",
        `将对以下 ${items.length} 门课程逐一预检后统一提交：`,
        {
          items: items.map((c) => ({
            courseName: c.courseName,
            courseCode: c.courseCode,
            credits: c.credits,
            scheduleTime: c.scheduleTime,
            scheduleLocation: c.scheduleLocation,
          })),
          totalCredits,
        }
      );
      if (!confirmed) return;
    }
    if (!mountedRef.current) return;
    setFeedback(null);
    setCartProgress(null);
    setCartBusy(remove ? "正在移除课程…" : "正在核对购物车…");
    try {
      if (!remove) {
        if (items.length !== cartPage.total || items.some((c) => !c.actionId)) {
          throw new Error("课程信息不完整，未提交。请刷新购物车。");
        }
        const current = await api.queryCart(methodCode);
        if (!mountedRef.current) return;
        const ids = new Set(current.items.map((c) => c.actionId));
        if (
          current.total !== items.length ||
          ids.size !== items.length ||
          items.some((c) => !ids.has(c.actionId))
        ) {
          onCartPageSync(current);
          throw new Error("购物车已变化，请核对课程后重新确认。");
        }
        for (const [i, course] of items.entries()) {
          if (!mountedRef.current) return;
          setCartProgress({ current: i + 1, total: items.length });
          setCartBusy(`正在预检（${i + 1}/${items.length}） · ${course.courseName}`);
          const check = await api.preflightCourse(methodCode, course.actionId);
          if (!check.allowed || check.code !== "1") {
            throw new Error(
              `${course.courseName} · ${check.message || "预检未通过"}，购物车未提交。`
            );
          }
        }
      }
      if (!mountedRef.current) return;
      setCartBusy(remove ? "正在移除课程…" : "正在提交购物车…");
      const result = remove
        ? await api.removeFromCart(methodCode, [remove.actionId])
        : await api.submitCart(methodCode);
      if (!mountedRef.current) return;
      setFeedback({ ok: result.success, text: result.message });
      onMutated();
    } catch (e) {
      if (!mountedRef.current) return;
      if (isSessionExpiredError(e)) {
        onSessionExpired();
        return;
      }
      setFeedback({ ok: false, text: getErrorMessage(e) });
    } finally {
      if (mountedRef.current) {
        setCartBusy("");
        setCartProgress(null);
      }
    }
  };

  const runPreflight = useCallback(
    (actionId: string) => {
      setFeedback(null);
      return api.preflightCourse(methodCode, actionId);
    },
    [methodCode]
  );

  const runSelect = useCallback(
    async ({ actionId, courseName, previousPassed }: Course, mode: "select" | "cart") => {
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
      onMutated();
      return res.preflight;
    },
    [ask, methodCode, onMutated]
  );

  const confirmDrop = async () => {
    if (!pendingDrop || dropping) return;
    setDropping(true);
    setFeedback(null);
    try {
      const dropMethodCode = resolveDropMethodCode(pendingDrop, methodCode);
      const res = await api.dropCourse(dropMethodCode, pendingDrop.actionId);
      if (!mountedRef.current) return;
      setFeedback({ ok: res.success, text: res.message });
      if (res.success) onMutated();
    } catch (e) {
      if (!mountedRef.current) return;
      if (isSessionExpiredError(e)) {
        setPendingDrop(null);
        onSessionExpired();
        return;
      }
      setFeedback({ ok: false, text: getErrorMessage(e) });
    } finally {
      if (mountedRef.current) {
        setDropping(false);
        setPendingDrop(null);
      }
    }
  };

  return {
    feedback,
    confirmation,
    cartBusy,
    cartProgress,
    pendingDrop,
    dropping,
    setPendingDrop,
    updateCart,
    runPreflight,
    runSelect,
    confirmDrop,
  };
}
