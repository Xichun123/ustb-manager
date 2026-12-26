import { useCallback, useEffect, useRef, useState } from "react";
import { api, getErrorMessage, isAbortError, type QRChallenge } from "../../lib/transport";

// WeChat QR sign-in: fetches a challenge while `active`, then polls until confirmed or expired.
export function useQRLogin(active: boolean, onSuccess: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<QRChallenge | null>(null);
  const [statusText, setStatusText] = useState("正在获取登录二维码…");
  const [loading, setLoading] = useState(false);
  const [expired, setExpired] = useState(false);
  const requestRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current++;
      abortRef.current?.abort();
    };
  }, []);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setExpired(false);
    const request = ++requestRef.current;
    setLoading(true);
    setStatusText("正在连接北科大统一身份认证…");
    try {
      const ch = await api.startQRLogin({ signal: controller.signal });
      if (!mountedRef.current || request !== requestRef.current) return;
      setQr(ch);
      setStatusText("请使用微信扫一扫登录");
    } catch (e) {
      if (!mountedRef.current || request !== requestRef.current || isAbortError(e)) return;
      setError(getErrorMessage(e, "二维码加载失败"));
      setStatusText("二维码加载失败");
    } finally {
      if (mountedRef.current && request === requestRef.current) setLoading(false);
    }
  }, []);

  // Abandons an in-flight challenge request when the user leaves the QR tab.
  const cancel = useCallback(() => {
    requestRef.current++;
    abortRef.current?.abort();
    setLoading(false);
  }, []);

  useEffect(() => {
    if (active && !qr && !error) {
      void load();
    }
  }, [active, qr, error, load]);

  useEffect(() => {
    if (!active || !qr?.challengeId || loading || expired) return;
    let polling = true;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pollController: AbortController | null = null;

    const schedule = (delay: number) => {
      if (!polling) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void tick();
      }, delay);
    };

    const tick = async () => {
      if (!polling || inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      pollController = controller;
      try {
        const res = await api.pollQRLogin(qr.challengeId, { signal: controller.signal });
        if (!polling) return;
        setStatusText(res.message);
        if (res.status === "confirmed") {
          polling = false;
          onSuccess();
          return;
        }
        if (res.status === "expired") {
          polling = false;
          setExpired(true);
          return;
        }
      } catch (e) {
        if (!polling || isAbortError(e)) return;
        polling = false;
        setError(getErrorMessage(e, "登录未能完成，请刷新二维码重试"));
        setStatusText("登录未能完成，请刷新二维码重试");
        return;
      } finally {
        if (pollController === controller) {
          pollController = null;
        }
        inFlight = false;
      }
      if (polling) schedule(1800);
    };

    const onVisible = () => {
      if (!document.hidden && polling && !inFlight) {
        schedule(150);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    schedule(1200);

    return () => {
      polling = false;
      pollController?.abort();
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, qr, loading, expired, onSuccess]);

  return { qr, error, statusText, loading, expired, load, cancel };
}
