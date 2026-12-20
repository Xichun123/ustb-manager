import { useCallback, useEffect, useRef, useState } from "react";
import { api, type QRChallenge, type SMSChallenge } from "../lib/transport";
import { ErrorBanner } from "../components/UI";
import { IconCheck, IconRefresh, IconShield } from "../components/Icons";

type LoginTab = "qr" | "sms" | "cookie";

const HIGHLIGHTS = [
  "直连北京科技大学统一身份认证与本研一体教务",
  "课表、成绩、培养方案与校园网一站查看",
  "选课提交前自动检查时间冲突，异常时绝不自动重复提交",
];

export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const [tab, setTab] = useState<LoginTab>("qr");
  const [error, setError] = useState<string | null>(null);

  // QR state
  const [qr, setQr] = useState<QRChallenge | null>(null);
  const [qrStatusText, setQrStatusText] = useState("正在获取登录二维码…");
  const [qrLoading, setQrLoading] = useState(false);
  const pollActiveRef = useRef(false);

  // SMS state
  const [sms, setSms] = useState<SMSChallenge | null>(null);
  const [phone, setPhone] = useState("");
  const [smsCode, setSmsCode] = useState("");
  const [sliderX, setSliderX] = useState(0);
  const [smsSent, setSmsSent] = useState(false);
  const [smsBusy, setSmsBusy] = useState(false);
  const bgImgRef = useRef<HTMLImageElement | null>(null);

  // Cookie state
  const [cookieText, setCookieText] = useState("");
  const [cookieBusy, setCookieBusy] = useState(false);

  const loadQR = useCallback(async () => {
    setError(null);
    setQrLoading(true);
    setQrStatusText("正在连接北科大统一身份认证…");
    try {
      const ch = await api.startQRLogin();
      setQr(ch);
      setQrStatusText("请使用微信扫一扫登录");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setQrStatusText("二维码加载失败");
    } finally {
      setQrLoading(false);
    }
  }, []);

  const loadSMSPuzzle = useCallback(async () => {
    setError(null);
    setSliderX(0);
    setSmsBusy(true);
    try {
      const ch = await api.startSMSLogin();
      setSms(ch);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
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
    if (tab !== "qr" || !qr?.challengeId) return;
    pollActiveRef.current = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (!pollActiveRef.current) return;
      try {
        const res = await api.pollQRLogin(qr.challengeId);
        if (!pollActiveRef.current) return;
        setQrStatusText(res.message);
        if (res.status === "confirmed") {
          pollActiveRef.current = false;
          onSuccess();
          return;
        }
        if (res.status === "expired") {
          pollActiveRef.current = false;
          return;
        }
      } catch (e) {
        if (!pollActiveRef.current) return;
        pollActiveRef.current = false;
        setError(e instanceof Error ? e.message : String(e));
        setQrStatusText("登录未能完成，请刷新二维码重试");
        return;
      }
      timer = setTimeout(tick, 1800);
    };

    timer = setTimeout(tick, 1200);
    return () => {
      pollActiveRef.current = false;
      if (timer) clearTimeout(timer);
    };
  }, [tab, qr, onSuccess]);

  const handleSendSMS = async () => {
    if (!sms) return;
    if (!phone.trim()) {
      setError("请输入手机号");
      return;
    }
    setError(null);
    setSmsBusy(true);
    try {
      const img = bgImgRef.current;
      const scale =
        img && img.clientWidth > 0 && img.naturalWidth > 0
          ? img.naturalWidth / img.clientWidth
          : 1;
      const xCoord = Math.round(sliderX * scale);
      await api.sendSMSCode(sms.challengeId, phone.trim(), xCoord, 5);
      setSmsSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      await loadSMSPuzzle();
    } finally {
      setSmsBusy(false);
    }
  };

  const handleVerifySMS = async () => {
    if (!sms) return;
    setError(null);
    setSmsBusy(true);
    try {
      await api.verifySMSLogin(sms.challengeId, phone.trim(), smsCode.trim());
      onSuccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSmsBusy(false);
    }
  };

  const handleImportCookie = async () => {
    if (!cookieText.trim()) {
      setError("请先粘贴教务系统 Cookie");
      return;
    }
    setError(null);
    setCookieBusy(true);
    try {
      await api.importByytCookies(cookieText.trim());
      onSuccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setCookieBusy(false);
    }
  };

  const directClient = api.isDirectClient();

  return (
    <div className="safe-top safe-bottom flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] px-4 py-6 sm:px-6 sm:py-10">
      <div className="grid w-full max-w-[860px] overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-modal)] md:grid-cols-[1fr_1.15fr]">
        {/* Single Semantic USTB Steel Cobalt Brand Panel (compact masthead on mobile, architectural side panel on desktop) */}
        <section
          aria-label="应用介绍"
          className="relative flex flex-col justify-between overflow-hidden bg-[#0C2C5E] p-5 text-white sm:p-6 md:p-8"
        >
          {/* Subtle architectural blueprint lines */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.11]"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.4) 1px, transparent 1px)",
              backgroundSize: "36px 36px",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-20 -bottom-24 h-64 w-64 rounded-full bg-[#D99B16]/20 blur-3xl"
          />

          <div className="relative">
            <div className="flex items-center gap-3.5">
              <img
                src="/icon-192.png"
                alt=""
                className="h-11 w-11 shrink-0 rounded-2xl object-cover shadow-md ring-1 ring-white/20 md:h-12 md:w-12"
              />
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-white md:text-xl">
                  USTB Manager
                </h1>
                <p className="mt-0.5 text-xs text-blue-100/85">北京科技大学教务与校园网助手</p>
              </div>
            </div>

            <div className="hidden md:block">
              <div className="mt-8 h-px w-12 bg-[#F3C252]/80" />

              <p className="mt-5 text-[15px] leading-relaxed font-medium text-white/95">
                {directClient
                  ? "由本机直接连接学校系统，所有登录凭据仅加密留存在当前设备。"
                  : "轻量网页端入口，一站管理课表、成绩、选课、培养方案与校园网。"}
              </p>

              <ul className="mt-6 space-y-3 text-[13px] leading-relaxed text-blue-100/85">
                {HIGHLIGHTS.map((text) => (
                  <li key={text} className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full bg-[#F3C252]/20 text-[#F3C252]">
                      <IconCheck size={12} />
                    </span>
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="relative mt-8 hidden items-center gap-2 border-t border-white/15 pt-4 text-xs text-blue-100/75 md:flex">
            <IconShield size={15} className="shrink-0 text-[#F3C252]" />
            <span>{directClient ? "本机直连 · 离线课表自动缓存" : "加密会话保护 · 支持离线缓存"}</span>
          </div>
        </section>

        {/* Right Interactive Auth Panel */}
        <section className="flex flex-col justify-between p-5 sm:p-8">
          <div>
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)] md:text-lg">
                登录统一身份认证
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                推荐使用微信扫码，免输密码快速完成认证
              </p>
            </div>

            {/* Segmented Auth Mode Switch */}
            <div
              role="group"
              aria-label="选择登录方式"
              className="mt-5 grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1 text-xs font-medium"
            >
              {(
                [
                  ["qr", "微信扫码"],
                  ["sms", "短信登录"],
                  ["cookie", "导入凭证"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setError(null);
                    setTab(k);
                  }}
                  className={`min-h-9 whitespace-nowrap rounded-lg px-2 transition-[color,background-color,box-shadow] duration-150 ${
                    tab === k
                      ? "bg-[var(--bg-segment-active)] font-semibold text-[var(--brand-ink)] shadow-xs ring-1 ring-[var(--border-subtle)] dark:ring-[var(--border-strong)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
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

            {/* Consistent min-height across tabs prevents vertical jump */}
            <div className="mt-5 min-h-[300px]">
              {tab === "qr" && (
                <div className="flex flex-col items-center py-2">
                  <div className="relative flex h-52 w-52 items-center justify-center rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-slate-900/10">
                    {/* Subtle cobalt viewfinder corners */}
                    <span aria-hidden="true" className="pointer-events-none absolute top-2 left-2 h-3.5 w-3.5 rounded-tl-md border-t-2 border-l-2 border-[#0C2C5E]/55" />
                    <span aria-hidden="true" className="pointer-events-none absolute top-2 right-2 h-3.5 w-3.5 rounded-tr-md border-t-2 border-r-2 border-[#0C2C5E]/55" />
                    <span aria-hidden="true" className="pointer-events-none absolute bottom-2 left-2 h-3.5 w-3.5 rounded-bl-md border-b-2 border-l-2 border-[#0C2C5E]/55" />
                    <span aria-hidden="true" className="pointer-events-none absolute right-2 bottom-2 h-3.5 w-3.5 rounded-br-md border-r-2 border-b-2 border-[#0C2C5E]/55" />
                    {qr?.qrImageBase64 ? (
                      <img
                        src={qr.qrImageBase64}
                        alt="微信登录二维码"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-slate-500">
                        {qrLoading ? "加载中…" : "暂无二维码"}
                      </span>
                    )}
                  </div>

                  <p className="mt-4 text-center text-sm font-medium text-[var(--text-primary)]">
                    {qrStatusText}
                  </p>
                  <button
                    type="button"
                    onClick={loadQR}
                    disabled={qrLoading}
                    className="mt-3.5 inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-medium text-[var(--text-secondary)] transition-[background-color,color] duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
                  >
                    <IconRefresh size={14} className={qrLoading ? "motion-safe:animate-spin" : ""} />
                    刷新二维码
                  </button>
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

                  {sms && (
                    <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-3">
                      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                        <span>拖动滑块对齐缺口后发送短信</span>
                        <button
                          type="button"
                          onClick={loadSMSPuzzle}
                          className="font-medium text-[var(--brand-ink)] hover:underline"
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
                        className="h-2 w-full cursor-pointer accent-[var(--brand)]"
                      />
                      <button
                        type="button"
                        onClick={handleSendSMS}
                        disabled={smsBusy}
                        className="min-h-9 w-full rounded-lg border border-[var(--brand-soft-border)] bg-[var(--brand-soft)] px-3 text-xs font-semibold text-[var(--brand-ink)] transition-[background-color,color] duration-150 hover:bg-[var(--brand)] hover:text-white disabled:opacity-50"
                      >
                        {smsSent ? "重新发送验证码" : "完成拼图并发送验证码"}
                      </button>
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

                  <button
                    type="button"
                    onClick={handleVerifySMS}
                    disabled={smsBusy || !smsCode.trim()}
                    className="min-h-11 w-full rounded-xl bg-[var(--brand)] text-sm font-medium text-white transition-[background-color,opacity] duration-150 hover:bg-[var(--brand-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    登录教务系统
                  </button>
                </div>
              )}

              {tab === "cookie" && (
                <div className="space-y-3.5">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/80 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                    适用于高级场景：从已登录的{" "}
                    <code className="font-mono font-medium text-[var(--text-primary)]">
                      byyt.ustb.edu.cn
                    </code>{" "}
                    浏览器会话复制 Cookie 字符串并验证登录。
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
                      placeholder="例如：SESSION=..."
                      className="ui-input mt-1.5 w-full resize-none p-3 font-mono text-xs leading-relaxed"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleImportCookie}
                    disabled={cookieBusy || !cookieText.trim()}
                    className="min-h-11 w-full rounded-xl bg-[var(--brand)] text-sm font-medium text-white transition-[background-color,opacity] duration-150 hover:bg-[var(--brand-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-muted)]"
                  >
                    {cookieBusy ? "校验中…" : "验证并登录"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
