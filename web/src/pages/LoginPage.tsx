import { useCallback, useEffect, useRef, useState } from "react";
import { api, type QRChallenge, type SMSChallenge } from "../lib/transport";
import { ErrorBanner } from "../components/UI";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "../components/ui/button";

type LoginTab = "qr" | "sms" | "cookie";

export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const [tab, setTab] = useState<LoginTab>("qr");

  // QR state
  const [qrError, setQRError] = useState<string | null>(null);
  const [qr, setQr] = useState<QRChallenge | null>(null);
  const [qrStatusText, setQrStatusText] = useState("正在获取登录二维码…");
  const [qrLoading, setQrLoading] = useState(false);
  const qrRequest = useRef(0);

  // SMS state
  const [smsError, setSMSError] = useState<string | null>(null);
  const [sms, setSms] = useState<SMSChallenge | null>(null);
  const [phone, setPhone] = useState("");
  const [smsCode, setSmsCode] = useState("");
  const [sliderX, setSliderX] = useState(0);
  const [smsSent, setSmsSent] = useState(false);
  const [smsBusy, setSmsBusy] = useState(false);
  const bgImgRef = useRef<HTMLImageElement | null>(null);

  // Cookie state
  const [cookieError, setCookieError] = useState<string | null>(null);
  const [cookieText, setCookieText] = useState("");
  const [cookieBusy, setCookieBusy] = useState(false);

  const loadQR = useCallback(async () => {
    setQRError(null);
    const request = ++qrRequest.current;
    setQrLoading(true);
    setQrStatusText("正在连接北科大统一身份认证…");
    try {
      const ch = await api.startQRLogin();
      if (request !== qrRequest.current) return;
      setQr(ch);
      setQrStatusText("请使用微信扫一扫登录");
    } catch (e) {
      if (request !== qrRequest.current) return;
      setQRError(e instanceof Error ? e.message : String(e));
      setQrStatusText("二维码加载失败");
    } finally {
      if (request === qrRequest.current) setQrLoading(false);
    }
  }, []);

  const loadSMSPuzzle = useCallback(async (opts?: { preserveError?: boolean }) => {
    if (!opts?.preserveError) {
      setSMSError(null);
    }
    setSliderX(0);
    setSmsBusy(true);
    try {
      const ch = await api.startSMSLogin();
      setSms(ch);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setSMSError((prev) => (opts?.preserveError && prev ? `${prev}，换图失败，请重试` : message));
    } finally {
      setSmsBusy(false);
    }
  }, []);

  useEffect(() => {
    if (tab === "qr" && !qr) {
      void loadQR();
    }
    if (tab === "sms" && !sms) {
      void loadSMSPuzzle();
    }
  }, [tab, qr, sms, loadQR, loadSMSPuzzle]);

  useEffect(() => {
    if (tab !== "qr" || !qr?.challengeId || qrLoading) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (!active) return;
      try {
        const res = await api.pollQRLogin(qr.challengeId);
        if (!active) return;
        setQrStatusText(res.message);
        if (res.status === "confirmed") {
          active = false;
          onSuccess();
          return;
        }
        if (res.status === "expired") {
          active = false;
          return;
        }
      } catch (e) {
        if (!active) return;
        active = false;
        setQRError(e instanceof Error ? e.message : String(e));
        setQrStatusText("登录未能完成，请刷新二维码重试");
        return;
      }
      timer = setTimeout(tick, 1800);
    };

    timer = setTimeout(tick, 1200);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [tab, qr, qrLoading, onSuccess]);

  const handleSendSMS = async () => {
    if (!sms) return;
    if (!phone.trim()) {
      setSMSError("请输入手机号");
      return;
    }
    setSMSError(null);
    setSmsBusy(true);
    try {
      const img = bgImgRef.current;
      const scale =
        img && img.clientWidth > 0 && img.naturalWidth > 0 ? img.naturalWidth / img.clientWidth : 1;
      const xCoord = Math.round(sliderX * scale);
      await api.sendSMSCode(sms.challengeId, phone.trim(), xCoord, 5);
      setSmsSent(true);
    } catch (e) {
      setSMSError(e instanceof Error ? e.message : String(e));
      await loadSMSPuzzle({ preserveError: true });
    } finally {
      setSmsBusy(false);
    }
  };

  const handleVerifySMS = async () => {
    if (!sms) return;
    setSMSError(null);
    setSmsBusy(true);
    try {
      await api.verifySMSLogin(sms.challengeId, phone.trim(), smsCode.trim());
      onSuccess();
    } catch (e) {
      setSMSError(e instanceof Error ? e.message : String(e));
    } finally {
      setSmsBusy(false);
    }
  };

  const handleImportCookie = async () => {
    if (!cookieText.trim()) {
      setCookieError("请先粘贴教务系统 Cookie");
      return;
    }
    setCookieError(null);
    setCookieBusy(true);
    try {
      await api.importByytCookies(cookieText.trim());
      onSuccess();
    } catch (e) {
      setCookieError(e instanceof Error ? e.message : String(e));
    } finally {
      setCookieBusy(false);
    }
  };

  // A slow response belongs to the sign-in method that started it.
  const error = { qr: qrError, sms: smsError, cookie: cookieError }[tab];
  const directClient = api.isDirectClient();

  return (
    <main className="login-page safe-top safe-bottom relative isolate flex min-h-dvh bg-background">
      <img src="/campus-autumn.webp" alt="" className="login-campus absolute inset-0 -z-10 w-full object-cover" />
      <section className="login-panel w-full max-w-[27rem] rounded-3xl border bg-card p-5 sm:p-8">
        <header className="flex items-center gap-3">
          <img src="/icon-192.png" alt="" className="size-12 rounded-xl shadow-sm" />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">北科教务</h1>
            <p className="mt-0.5 text-xs text-muted-foreground">北京科技大学教务与校园网助手</p>
          </div>
        </header>
        <div role="group" aria-label="选择登录方式" className="line-tabs mt-6 grid grid-cols-3">
          {([
            ["qr", "微信扫码"],
            ["sms", "短信登录"],
            ["cookie", "导入凭证"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-current={tab === key ? "true" : undefined}
              onClick={() => {
                if (key === tab) return;
                if (key !== "qr") {
                  qrRequest.current++;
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
              <div className="grid size-52 place-items-center rounded-2xl border bg-white p-3 shadow-xs">
                {qr?.qrImageBase64 ? (
                  <img
                    src={qr.qrImageBase64}
                    alt="微信登录二维码"
                    className="size-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-slate-500">{qrLoading ? "加载中…" : "暂无二维码"}</span>
                )}
              </div>

              <p role="status" className="mt-4 text-center text-sm font-medium">
                {qrStatusText}
              </p>
              <Button variant="ghost" size="sm" onClick={loadQR} disabled={qrLoading} className="mt-2">
                <RefreshCw size={15} className={qrLoading ? "motion-safe:animate-spin" : ""} />
                刷新二维码
              </Button>
            </div>
          )}

          {tab === "sms" && (
            <div className="space-y-3.5">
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
                  <div className="relative h-32 w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                    <img
                      ref={bgImgRef}
                      src={sms.originalImageBase64}
                      alt="拼图背景"
                      className="block h-full w-full object-fill select-none"
                    />
                    <img
                      src={sms.jigsawImageBase64}
                      alt="拼图滑块"
                      style={{ transform: `translateX(${sliderX}px)` }}
                      className="pointer-events-none absolute top-0 left-0 h-full w-auto select-none"
                    />
                  </div>
                  <input
                    type="range"
                    aria-label="拼图滑块位置"
                    min={0}
                    max={260}
                    value={sliderX}
                    onChange={(e) => setSliderX(Number(e.target.value))}
                    className="h-8 w-full cursor-pointer accent-[var(--brand)]"
                  />
                  <Button
                    variant="secondary"
                    onClick={handleSendSMS}
                    disabled={smsBusy}
                    className="w-full"
                  >
                    {smsSent ? "重新发送验证码" : "完成拼图并发送验证码"}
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
                  value={smsCode}
                  onChange={(e) => setSmsCode(e.target.value)}
                  placeholder="输入 6 位短信验证码"
                  className="ui-input mt-1.5 w-full px-3.5 py-2 tabular-nums"
                />
              </div>

              <Button
                size="lg"
                onClick={handleVerifySMS}
                disabled={smsBusy || !smsCode.trim()}
                className="w-full"
              >
                登录教务系统
              </Button>
            </div>
          )}

          {tab === "cookie" && (
            <div className="space-y-3.5">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/80 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                从已登录的{" "}
                <code className="font-mono font-medium text-[var(--text-primary)]">byyt.ustb.edu.cn</code>{" "}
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
                  placeholder="SESSION=…"
                  className="ui-input mt-1.5 w-full resize-none p-3 font-mono text-xs leading-relaxed"
                />
              </div>
              <Button
                size="lg"
                onClick={handleImportCookie}
                disabled={cookieBusy || !cookieText.trim()}
                className="w-full"
              >
                {cookieBusy ? "校验中…" : "验证并登录"}
              </Button>
            </div>
          )}
        </div>
        <div className="mt-4 flex items-center justify-center gap-2 border-t pt-4 text-xs text-muted-foreground">
          <ShieldCheck size={16} className="shrink-0 text-[var(--ok-text)]" />
          {directClient ? "由本机直连学校，登录凭据加密保存在此设备" : "网页服务加密保存登录状态"}
        </div>
      </section>
    </main>
  );
}
