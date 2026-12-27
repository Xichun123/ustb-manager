import { useCallback, useEffect, useRef, useState } from "react";
import { api, getErrorMessage, isAbortError, type SMSChallenge } from "../../lib/transport";

const SMS_COOLDOWN_MS = 60_000;
const FALLBACK_MAX_SLIDER_X = 260;

// SMS sign-in: slider puzzle challenge, code delivery with resend cooldown, then verification.
export function useSMSLogin(active: boolean, onSuccess: () => void) {
  const [error, setError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<SMSChallenge | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sliderX, setSliderX] = useState(0);
  const [maxSliderX, setMaxSliderX] = useState(FALLBACK_MAX_SLIDER_X);
  const [puzzleAspect, setPuzzleAspect] = useState(2);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cooldownEnd, setCooldownEnd] = useState(0);
  const [cooldownSec, setCooldownSec] = useState(0);
  const requestRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const puzzleBoxRef = useRef<HTMLDivElement | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const jigsawImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current++;
      abortRef.current?.abort();
    };
  }, []);

  // Keep SMS resend countdown accurate across tab switches and background resume.
  useEffect(() => {
    if (cooldownEnd <= 0) {
      setCooldownSec(0);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const sync = () => {
      const remaining = Math.ceil((cooldownEnd - Date.now()) / 1000);
      if (remaining <= 0) {
        setCooldownSec(0);
        setCooldownEnd(0);
        return;
      }
      setCooldownSec(remaining);
      timer = setTimeout(sync, 500);
    };
    sync();
    const onVisible = () => {
      if (!document.hidden) sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [cooldownEnd]);

  const syncSliderBounds = useCallback(() => {
    const bgEl = bgImgRef.current;
    if (bgEl && bgEl.naturalWidth > 0 && bgEl.naturalHeight > 0) {
      const ratio = bgEl.naturalWidth / bgEl.naturalHeight;
      if (Number.isFinite(ratio) && ratio > 0) {
        setPuzzleAspect(Math.min(4, Math.max(1, ratio)));
      }
    }
    const boxWidth = bgEl?.clientWidth || puzzleBoxRef.current?.clientWidth || 0;
    if (boxWidth <= 0) return;

    const jigsawEl = jigsawImgRef.current;
    let jigsawWidth = jigsawEl?.clientWidth || 0;
    if (
      jigsawWidth <= 0 &&
      jigsawEl &&
      jigsawEl.naturalWidth > 0 &&
      bgEl &&
      bgEl.naturalWidth > 0
    ) {
      jigsawWidth = (jigsawEl.naturalWidth / bgEl.naturalWidth) * boxWidth;
    }
    if (jigsawWidth <= 0) {
      jigsawWidth = Math.round(boxWidth * 0.18);
    }

    const nextMax = Math.max(0, Math.round(boxWidth - jigsawWidth));
    if (nextMax > 0) {
      setMaxSliderX(nextMax);
      setSliderX((prev) => Math.min(prev, nextMax));
    }
  }, []);

  useEffect(() => {
    const node = puzzleBoxRef.current;
    if (!node || !challenge) return;
    syncSliderBounds();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => syncSliderBounds());
    observer.observe(node);
    return () => observer.disconnect();
  }, [active, challenge, syncSliderBounds]);

  const loadPuzzle = useCallback(async (opts?: { preserveError?: boolean }) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const request = ++requestRef.current;
    if (!opts?.preserveError) {
      setError(null);
    }
    setSliderX(0);
    setBusy(true);
    try {
      const ch = await api.startSMSLogin({ signal: controller.signal });
      if (!mountedRef.current || request !== requestRef.current) return;
      setChallenge(ch);
    } catch (e) {
      if (!mountedRef.current || request !== requestRef.current || isAbortError(e)) return;
      const message = getErrorMessage(e, "拼图加载失败");
      setError((prev) => (opts?.preserveError && prev ? `${prev}，换图失败，请重试` : message));
    } finally {
      if (mountedRef.current && request === requestRef.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (active && !challenge && !error) {
      void loadPuzzle();
    }
  }, [active, challenge, error, loadPuzzle]);

  const sendCode = async () => {
    if (!challenge || busy || cooldownSec > 0) return;
    if (!phone.trim()) {
      setError("请输入手机号");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const img = bgImgRef.current;
      const scale =
        img && img.clientWidth > 0 && img.naturalWidth > 0 ? img.naturalWidth / img.clientWidth : 1;
      const xCoord = Math.round(sliderX * scale);
      await api.sendSMSCode(challenge.challengeId, phone.trim(), xCoord, 5);
      if (!mountedRef.current) return;
      setSent(true);
      setCooldownEnd(Date.now() + SMS_COOLDOWN_MS);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(getErrorMessage(e, "发送短信验证码失败，请重试"));
      await loadPuzzle({ preserveError: true });
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const verify = async () => {
    if (!challenge || busy || !code.trim()) return;
    setError(null);
    setBusy(true);
    try {
      await api.verifySMSLogin(challenge.challengeId, phone.trim(), code.trim());
      if (mountedRef.current) onSuccess();
    } catch (e) {
      if (mountedRef.current) setError(getErrorMessage(e, "短信登录失败，请重试"));
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  return {
    error,
    challenge,
    phone,
    setPhone,
    code,
    setCode,
    sliderX,
    setSliderX,
    maxSliderX,
    puzzleAspect,
    sent,
    busy,
    cooldownSec,
    puzzleBoxRef,
    bgImgRef,
    jigsawImgRef,
    syncSliderBounds,
    loadPuzzle,
    sendCode,
    verify,
  };
}

export type SMSLoginState = ReturnType<typeof useSMSLogin>;
