import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../../lib/transport";

// Sign-in by importing an existing BYYT browser session cookie.
export function useCookieLogin(onSuccess: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const submit = async () => {
    if (busy) return;
    if (!text.trim()) {
      setError("请先粘贴教务系统 Cookie");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.importByytCookies(text.trim());
      if (mountedRef.current) onSuccess();
    } catch (e) {
      if (mountedRef.current) setError(getErrorMessage(e, "Cookie 校验失败，请检查后重试"));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  return { error, text, setText, busy, submit };
}

export type CookieLoginState = ReturnType<typeof useCookieLogin>;
