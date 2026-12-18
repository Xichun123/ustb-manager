import { useCallback, useEffect, useRef, useState } from "react";
import { api, type QRChallenge, type SMSChallenge } from "../lib/transport";
import { Card, ErrorBanner } from "../components/UI";

type LoginTab = "qr" | "sms" | "cookie";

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
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center">
          <img
            src="/icon-192.png"
            alt="USTB Manager"
            className="mx-auto h-14 w-14 rounded-2xl object-cover shadow-md"
          />
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">USTB Manager</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {directClient
              ? "本机直连北京科技大学教务与校园网，凭据仅加密留存本地"
              : "北京科技大学教务与校园网助手 · 网页端"}
          </p>
        </div>

        <Card className="p-5">
          <div className="mb-5 grid grid-cols-3 rounded-xl bg-slate-100 p-1 text-xs font-medium dark:bg-slate-900">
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
                className={`rounded-lg py-2 transition ${
                  tab === k
                    ? "bg-white text-indigo-600 shadow-xs dark:bg-slate-800 dark:text-indigo-400"
                    : "text-slate-500 hover:text-slate-700 dark:text-slate-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {error && (
            <div className="mb-4">
              <ErrorBanner message={error} />
            </div>
          )}

          {tab === "qr" && (
            <div className="flex flex-col items-center py-2">
              <div className="flex h-52 w-52 items-center justify-center overflow-hidden rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-700">
                {qr?.qrImageBase64 ? (
                  <img
                    src={qr.qrImageBase64}
                    alt="微信登录二维码"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-slate-400">
                    {qrLoading ? "加载中…" : "暂无二维码"}
                  </span>
                )}
              </div>
              <p className="mt-4 text-sm font-medium text-slate-700 dark:text-slate-200">
                {qrStatusText}
              </p>
              <button
                type="button"
                onClick={loadQR}
                disabled={qrLoading}
                className="mt-3 rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                刷新二维码
              </button>
            </div>
          )}

          {tab === "sms" && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  绑定手机号
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="输入统一认证绑定手机号"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-transparent px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 dark:border-slate-700"
                />
              </div>

              {sms && (
                <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>拖动滑块对齐缺口后发送短信</span>
                    <button
                      type="button"
                      onClick={loadSMSPuzzle}
                      className="text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      换一张
                    </button>
                  </div>
                  <div className="relative overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-900">
                    <img
                      ref={bgImgRef}
                      src={sms.originalImageBase64}
                      alt="拼图背景"
                      className="block w-full select-none"
                    />
                    <img
                      src={sms.jigsawImageBase64}
                      alt="拼图滑块"
                      style={{ transform: `translateX(${sliderX}px)` }}
                      className="pointer-events-none absolute top-0 left-0 h-full select-none"
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={260}
                    value={sliderX}
                    onChange={(e) => setSliderX(Number(e.target.value))}
                    className="w-full accent-indigo-600"
                  />
                  <button
                    type="button"
                    onClick={handleSendSMS}
                    disabled={smsBusy}
                    className="w-full rounded-xl bg-slate-900 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
                  >
                    {smsSent ? "重新发送验证码" : "完成拼图并发送验证码"}
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  短信验证码
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={smsCode}
                  onChange={(e) => setSmsCode(e.target.value)}
                  placeholder="输入 6 位短信验证码"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-transparent px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 dark:border-slate-700"
                />
              </div>

              <button
                type="button"
                onClick={handleVerifySMS}
                disabled={smsBusy || !smsCode.trim()}
                className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                登录教务系统
              </button>
            </div>
          )}

          {tab === "cookie" && (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                适用于高级场景：从已登录的 <code className="font-mono">byyt.ustb.edu.cn</code>{" "}
                浏览器会话复制 Cookie 字符串并验证登录。
              </p>
              <textarea
                rows={4}
                value={cookieText}
                onChange={(e) => setCookieText(e.target.value)}
                placeholder="例如：SESSION=..."
                className="w-full rounded-xl border border-slate-200 bg-transparent p-3 font-mono text-xs outline-none focus:border-indigo-500 dark:border-slate-700"
              />
              <button
                type="button"
                onClick={handleImportCookie}
                disabled={cookieBusy}
                className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {cookieBusy ? "校验中…" : "验证并登录"}
              </button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
