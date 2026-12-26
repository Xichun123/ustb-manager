import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, ShieldCheck, Wifi } from "lucide-react";
import {
  api,
  getErrorMessage,
  isAbortError,
  type QRChallenge,
  type SMSChallenge,
} from "../lib/transport";
import { ErrorBanner } from "../components/UI";
import { Button } from "../components/ui/button";

type LoginTab = "qr" | "sms" | "cookie";

const SMS_COOLDOWN_MS = 60_000;
const FALLBACK_MAX_SLIDER_X = 260;

export interface LoginPageProps {
  onSuccess: () => void;
  onOpenWifi?: () => void;
}

export function LoginPage({ onSuccess, onOpenWifi }: LoginPageProps) {
  const [tab, setTab] = useState<LoginTab>("qr");

  // QR state
  const [qrError, setQRError] = useState<string | null>(null);
  const [qr, setQr] = useState<QRChallenge | null>(null);
  const [qrStatusText, setQrStatusText] = useState("正在获取登录二维码…");
  const [qrLoading, setQrLoading] = useState(false);
  const [qrExpired, setQrExpired] = useState(false);
  const qrRequest = useRef(0);
  const qrAbortRef = useRef<AbortController | null>(null);

  // SMS state
  const [smsError, setSMSError] = useState<string | null>(null);
  const [sms, setSms] = useState<SMSChallenge | null>(null);
  const [phone, setPhone] = useState("");
  const [smsCode, setSmsCode] = useState("");
  const [sliderX, setSliderX] = useState(0);
  const [maxSliderX, setMaxSliderX] = useState(FALLBACK_MAX_SLIDER_X);
  const [smsSent, setSmsSent] = useState(false);
  const [smsBusy, setSmsBusy] = useState(false);
  const [smsCooldownEnd, setSmsCooldownEnd] = useState(0);
  const [smsCooldownSec, setSmsCooldownSec] = useState(0);
  const smsRequest = useRef(0);
  const smsAbortRef = useRef<AbortController | null>(null);
  const puzzleBoxRef = useRef<HTMLDivElement | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const jigsawImgRef = useRef<HTMLImageElement | null>(null);

  // Cookie state
  const [cookieError, setCookieError] = useState<string | null>(null);
  const [cookieText, setCookieText] = useState("");
  const [cookieBusy, setCookieBusy] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      qrRequest.current++;
      smsRequest.current++;
      qrAbortRef.current?.abort();
      smsAbortRef.current?.abort();
    };
  }, []);

  // Keep SMS resend countdown accurate across tab switches and background resume.
  useEffect(() => {
    if (smsCooldownEnd <= 0) {
      setSmsCooldownSec(0);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const sync = () => {
      const remaining = Math.ceil((smsCooldownEnd - Date.now()) / 1000);
      if (remaining <= 0) {
        setSmsCooldownSec(0);
        setSmsCooldownEnd(0);
        return;
      }
      setSmsCooldownSec(remaining);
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
  }, [smsCooldownEnd]);

  const syncSliderBounds = useCallback(() => {
    const bgEl = bgImgRef.current;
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
    if (!node || !sms) return;
    syncSliderBounds();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => syncSliderBounds());
    observer.observe(node);
    return () => observer.disconnect();
  }, [tab, sms, syncSliderBounds]);

  const loadQR = useCallback(async () => {
    qrAbortRef.current?.abort();
    const controller = new AbortController();
    qrAbortRef.current = controller;
    setQRError(null);
    setQrExpired(false);
    const request = ++qrRequest.current;
    setQrLoading(true);
    setQrStatusText("正在连接北科大统一身份认证…");
    try {
      const ch = await api.startQRLogin({ signal: controller.signal });
      if (!mountedRef.current || request !== qrRequest.current) return;
      setQr(ch);
      setQrStatusText("请使用微信扫一扫登录");
    } catch (e) {
      if (!mountedRef.current || request !== qrRequest.current || isAbortError(e)) return;
      setQRError(getErrorMessage(e, "二维码加载失败"));
      setQrStatusText("二维码加载失败");
    } finally {
      if (mountedRef.current && request === qrRequest.current) setQrLoading(false);
    }
  }, []);

  const loadSMSPuzzle = useCallback(async (opts?: { preserveError?: boolean }) => {
    smsAbortRef.current?.abort();
    const controller = new AbortController();
    smsAbortRef.current = controller;
    const request = ++smsRequest.current;
    if (!opts?.preserveError) {
      setSMSError(null);
    }
    setSliderX(0);
    setSmsBusy(true);
    try {
      const ch = await api.startSMSLogin({ signal: controller.signal });
      if (!mountedRef.current || request !== smsRequest.current) return;
      setSms(ch);
    } catch (e) {
      if (!mountedRef.current || request !== smsRequest.current || isAbortError(e)) return;
      const message = getErrorMessage(e, "拼图加载失败");
      setSMSError((prev) =>
        opts?.preserveError && prev ? `${prev}，换图失败，请重试` : message
      );
    } finally {
      if (mountedRef.current && request === smsRequest.current) setSmsBusy(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "qr" && !qr && !qrError) {
      void loadQR();
    }
    if (tab === "sms" && !sms && !smsError) {
      void loadSMSPuzzle();
    }
  }, [tab, qr, qrError, sms, smsError, loadQR, loadSMSPuzzle]);

  useEffect(() => {
    if (tab !== "qr" || !qr?.challengeId || qrLoading || qrExpired) return;
    let active = true;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pollController: AbortController | null = null;

    const schedule = (delay: number) => {
      if (!active) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void tick();
      }, delay);
    };

    const tick = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      pollController = controller;
      try {
        const res = await api.pollQRLogin(qr.challengeId, { signal: controller.signal });
        if (!active) return;
        setQrStatusText(res.message);
        if (res.status === "confirmed") {
          active = false;
          onSuccess();
          return;
        }
        if (res.status === "expired") {
          active = false;
          setQrExpired(true);
          return;
        }
      } catch (e) {
        if (!active || isAbortError(e)) return;
        active = false;
        setQRError(getErrorMessage(e, "登录未能完成，请刷新二维码重试"));
        setQrStatusText("登录未能完成，请刷新二维码重试");
        return;
      } finally {
        if (pollController === controller) {
          pollController = null;
        }
        inFlight = false;
      }
      if (active) schedule(1800);
    };

    const onVisible = () => {
      if (!document.hidden && active && !inFlight) {
        schedule(150);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    schedule(1200);

    return () => {
      active = false;
      pollController?.abort();
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [tab, qr, qrLoading, qrExpired, onSuccess]);

  const handleSendSMS = async () => {
    if (!sms || smsBusy || smsCooldownSec > 0) return;
    if (!phone.trim()) {
      setSMSError("请输入手机号");
      return;
    }
    setSMSError(null);
    setSmsBusy(true);
    try {
      const img = bgImgRef.current;
      const scale =
        img && img.clientWidth > 0 && img.naturalWidth > 0
          ? img.naturalWidth / img.clientWidth
          : 1;
      const xCoord = Math.round(sliderX * scale);
      await api.sendSMSCode(sms.challengeId, phone.trim(), xCoord, 5);
      if (!mountedRef.current) return;
      setSmsSent(true);
      setSmsCooldownEnd(Date.now() + SMS_COOLDOWN_MS);
    } catch (e) {
      if (!mountedRef.current) return;
      setSMSError(getErrorMessage(e, "发送短信验证码失败，请重试"));
      await loadSMSPuzzle({ preserveError: true });
    } finally {
      if (mountedRef.current) setSmsBusy(false);
    }
  };

  const handleVerifySMS = async () => {
    if (!sms || smsBusy || !smsCode.trim()) return;
    setSMSError(null);
    setSmsBusy(true);
    try {
      await api.verifySMSLogin(sms.challengeId, phone.trim(), smsCode.trim());
      if (mountedRef.current) onSuccess();
    } catch (e) {
      if (mountedRef.current) setSMSError(getErrorMessage(e, "短信登录失败，请重试"));
    } finally {
      if (mountedRef.current) setSmsBusy(false);
    }
  };

  const handleImportCookie = async () => {
    if (cookieBusy) return;
    if (!cookieText.trim()) {
      setCookieError("请先粘贴教务系统 Cookie");
      return;
    }
    setCookieError(null);
    setCookieBusy(true);
    try {
      await api.importByytCookies(cookieText.trim());
      if (mountedRef.current) onSuccess();
    } catch (e) {
      if (mountedRef.current) setCookieError(getErrorMessage(e, "Cookie 校验失败，请检查后重试"));
    } finally {
      if (mountedRef.current) setCookieBusy(false);
    }
  };

  // A slow response belongs to the sign-in method that started it.
  const error = { qr: qrError, sms: smsError, cookie: cookieError }[tab];
  const directClient = api.isDirectClient();

  return (
    <main className="login-page safe-top safe-bottom relative isolate flex min-h-dvh bg-background">
      <img
        src="/campus-autumn.webp"
        alt=""
        decoding="async"
        fetchPriority="high"
        className="login-campus absolute inset-0 -z-10 w-full object-cover"
      />
      <section className="login-panel w-full max-w-[27rem] rounded-3xl border bg-card p-5 sm:p-8">
        <header className="flex items-center gap-3">
          <img
            src="/icon-192.png"
            alt=""
            width={48}
            height={48}
            className="size-12 rounded-xl shadow-sm"
          />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">北科教务</h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              北京科技大学教务与校园网助手
            </p>
          </div>
        </header>
        <div role="group" aria-label="选择登录方式" className="line-tabs mt-6 grid grid-cols-3">
          {(
            [
              ["qr", "微信扫码"],
              ["sms", "短信登录"],
              ["cookie", "导入凭证"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-current={tab === key ? "true" : undefined}
              onClick={() => {
                if (key === tab) return;
                if (key !== "qr") {
                  qrRequest.current++;
                  qrAbortRef.current?.abort();
                  setQrLoading(false);
                }
                setTab(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {error && (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        )}

        <div className="mt-5 min-h-[300px]">
          {tab === "qr" && (
            <div className="flex flex-col items-center py-2">
              <div className="relative grid size-52 place-items-center overflow-hidden rounded-2xl border bg-white p-3 shadow-xs">
                {qr?.qrImageBase64 ? (
                  <img
                    src={qr.qrImageBase64}
                    alt="微信登录二维码"
                    className={`size-full object-contain transition-opacity duration-150 ${
                      qrExpired ? "opacity-25" : "opacity-100"
                    }`}
                  />
                ) : (
                  <span className="text-xs text-slate-500">
                    {qrLoading ? "加载中…" : "暂无二维码"}
                  </span>
                )}
                {qrExpired && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-white/85 px-4 text-center backdrop-blur-[2px] dark:bg-slate-900/88">
                    <p className="text-sm font-semibold text-foreground">二维码已过期</p>
                    <Button size="sm" onClick={() => void loadQR()} disabled={qrLoading}>
                      <RefreshCw
                        size={14}
                        className={qrLoading ? "motion-safe:animate-spin" : ""}
                      />
                      刷新二维码
                    </Button>
                  </div>
                )}
              </div>

              <p role="status" className="mt-4 text-center text-sm font-medium">
                {qrStatusText}
              </p>
              {!qrExpired && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void loadQR()}
                  disabled={qrLoading}
                  className="mt-2"
                >
                  <RefreshCw
                    size={15}
                    className={qrLoading ? "motion-safe:animate-spin" : ""}
                  />
                  刷新二维码
                </Button>
              )}
            </div>
          )}

          {tab === "sms" && (
            <form
              className="space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                void handleVerifySMS();
              }}
            >
              <div>
                <label
                  htmlFor="login-phone"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  绑定手机号
                </label>
                <input
                  id="login-phone"
                  type="tel"
                  autoComplete="tel"
                  enterKeyHint="next"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="输入统一认证绑定手机号"
                  className="ui-input mt-1.5 w-full px-3.5 py-2"
                />
              </div>

              {!sms && !smsBusy && (
                <button
                  type="button"
                  className="min-h-10 text-sm text-[var(--brand-ink)]"
                  onClick={() => void loadSMSPuzzle()}
                >
                  重新加载拼图
                </button>
              )}
              {sms && (
                <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-3">
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                    <span>拖动滑块对齐缺口后发送短信</span>
                    <button
                      type="button"
                      onClick={() => void loadSMSPuzzle()}
                      disabled={smsBusy}
                      className="min-h-9 shrink-0 font-medium text-[var(--brand-ink)] hover:underline"
                    >
                      换一张
                    </button>
                  </div>
                  <div
                    ref={puzzleBoxRef}
                    className="relative h-32 w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  >
                    <img
                      ref={bgImgRef}
                      src={sms.originalImageBase64}
                      alt="拼图背景"
                      onLoad={syncSliderBounds}
                      className="block h-full w-full object-fill select-none"
                    />
                    <img
                      ref={jigsawImgRef}
                      src={sms.jigsawImageBase64}
                      alt="拼图滑块"
                      onLoad={syncSliderBounds}
                      style={{ transform: `translateX(${sliderX}px)` }}
                      className="pointer-events-none absolute top-0 left-0 h-full w-auto select-none"
                    />
                  </div>
                  <input
                    type="range"
                    aria-label="拼图滑块位置"
                    min={0}
                    max={maxSliderX}
                    value={Math.min(sliderX, maxSliderX)}
                    onChange={(e) => setSliderX(Number(e.target.value))}
                    className="h-8 w-full cursor-pointer accent-[var(--brand)]"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void handleSendSMS()}
                    disabled={smsBusy || smsCooldownSec > 0}
                    className="w-full"
                  >
                    {smsCooldownSec > 0
                      ? `重新发送验证码（${smsCooldownSec}s）`
                      : smsSent
                        ? "重新发送验证码"
                        : "完成拼图并发送验证码"}
                  </Button>
                </div>
              )}

              <div>
                <label
                  htmlFor="login-sms-code"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  短信验证码
                </label>
                <input
                  id="login-sms-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  enterKeyHint="done"
                  value={smsCode}
                  onChange={(e) => setSmsCode(e.target.value)}
                  placeholder="输入 6 位短信验证码"
                  className="ui-input mt-1.5 w-full px-3.5 py-2 tabular-nums"
                />
              </div>

              <Button
                type="submit"
                size="lg"
                disabled={smsBusy || !smsCode.trim()}
                className="w-full"
              >
                登录教务系统
              </Button>
            </form>
          )}

          {tab === "cookie" && (
            <form
              className="space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                void handleImportCookie();
              }}
            >
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/80 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                从已登录的{" "}
                <code className="font-mono font-medium text-[var(--text-primary)]">
                  byyt.ustb.edu.cn
                </code>{" "}
                浏览器会话复制 Cookie，然后粘贴到下方。
              </div>
              <div>
                <label
                  htmlFor="login-cookie"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  教务会话 Cookie
                </label>
                <textarea
                  id="login-cookie"
                  rows={5}
                  value={cookieText}
                  onChange={(e) => setCookieText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault();
                      void handleImportCookie();
                    }
                  }}
                  placeholder="SESSION=…"
                  className="ui-input mt-1.5 w-full resize-none p-3 font-mono text-xs leading-relaxed"
                />
              </div>
              <Button
                type="submit"
                size="lg"
                disabled={cookieBusy || !cookieText.trim()}
                className="w-full"
              >
                {cookieBusy ? "校验中…" : "验证并登录"}
              </Button>
            </form>
          )}
        </div>

        <footer className="mt-4 space-y-2.5 border-t pt-4">
          <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck size={16} className="shrink-0 text-[var(--ok-text)]" />
            <span>
              {directClient
                ? "由本机直连学校，登录凭据加密保存在此设备"
                : "网页服务加密保存登录状态"}
            </span>
          </div>
          {onOpenWifi && (
            <div className="flex justify-center">
              <Button
                variant="ghost"
                size="sm"
                onClick={onOpenWifi}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--brand-ink)]"
              >
                <Wifi size={14} />
                仅查看校园网状态
              </Button>
            </div>
          )}
        </footer>
      </section>
    </main>
  );
}
