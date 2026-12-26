import { useEffect, useRef, useState } from "react";
import {
  api,
  isAbortError,
  isSessionExpiredError,
  type ScheduleResult,
} from "../../lib/transport";

// Compare only matching terms and weeks, with independent errors and offline status.
// A failed second query must leave the cart available.
export function usePersonalOverlay(
  cart: ScheduleResult | null,
  year: string,
  semester: string,
  onSessionExpired: () => void
) {
  const [result, setResult] = useState<{
    cart: ScheduleResult;
    data?: ScheduleResult;
    error?: string;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  const reqSeq = useRef(0);

  useEffect(() => {
    setResult(null);
    if (!cart || cart.term !== `${year}-${semester}`) return;
    const seq = ++reqSeq.current;
    const controller = new AbortController();
    api
      .getSchedule(year, semester, cart.week ?? 0, "personal", { signal: controller.signal })
      .then((data) => {
        if (seq === reqSeq.current) setResult({ cart, data });
      })
      .catch((err) => {
        if (seq !== reqSeq.current || isAbortError(err)) return;
        if (isSessionExpiredError(err)) return onSessionExpired();
        setResult({ cart, error: "已选课暂时无法加载，当前只显示购物车排课。" });
      });
    return () => {
      reqSeq.current++;
      controller.abort();
    };
  }, [cart, year, semester, onSessionExpired, retry]);

  const current = result?.cart === cart ? result : null;
  return {
    data: current?.data ?? null,
    error: current?.error,
    retry: () => setRetry((n) => n + 1),
  };
}
