import { useCallback, useEffect, useRef, useState } from "react";
import { api, type WifiDashboard, type WifiLoginChallenge, type WifiPortalStatus } from "../lib/transport";
import {
  Badge,
  Card,
  EmptyState,
  ErrorBanner,
  MetricStrip,
  Modal,
  ModalCloseButton,
  ProgressBar,
  SectionTitle,
} from "../components/UI";
import { IconEye, IconEyeOff, IconRefresh } from "../components/Icons";

function formatFlow(mb?: number | null): string {
  const val = typeof mb === "number" && Number.isFinite(mb) ? mb : 0;
  if (val >= 1024) return `${(val / 1024).toFixed(2)} GB`;
  return `${val.toFixed(2)} MB`;
}

function formatMoney(v?: number | null): string {
  const val = typeof v === "number" && Number.isFinite(v) ? v : 0;
  return val.toFixed(2);
}

function formatMinutes(mins?: number | null): string {
  const val = typeof mins === "number" && Number.isFinite(mins) ? mins : 0;
  if (val >= 60) {
    const h = Math.floor(val / 60);
    const m = val % 60;
    return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
  }
  return `${val} 分钟`;
}

function formatMAC(raw?: string, sep = ":"): string {
  if (!raw) return "—";
  const cleaned = raw.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (cleaned.length === 12) {
    return cleaned.match(/.{1,2}/g)?.join(sep) ?? raw;
  }
  return raw.toUpperCase();
}

function formatVendor(vendor?: string): string {
  if (!vendor) return "";
  return vendor.replace(/\bMacOS\b/g, "macOS");
}

export function WifiPage({ defaultAccount = "" }: { defaultAccount?: string }) {
  const [portal, setPortal] = useState<WifiPortalStatus | null>(null);
  const [portalLoading, setPortalLoading] = useState(true);
  const [dash, setDash] = useState<WifiDashboard | null>(null);
  const [challenge, setChallenge] = useState<WifiLoginChallenge | null>(null);
  const [preferMode, setPreferMode] = useState<"direct" | "webvpn">("direct");
  const preferModeRef = useRef<"direct" | "webvpn">("direct");
  const [account, setAccount] = useState(defaultAccount);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [captcha, setCaptcha] = useState("");
  const [remember, setRemember] = useState(false);
  const [wifiSaved, setWifiSaved] = useState(false);
  const [savedAccount, setSavedAccount] = useState("");
  const [runtimeMode, setRuntimeMode] = useState<"client-direct" | "web-server" | "">("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingUnbind, setPendingUnbind] = useState<{ mac: string; name?: string } | null>(null);
  const [unbinding, setUnbinding] = useState(false);

  const loadPortal = useCallback(async () => {
    setPortalLoading(true);
    try {
      const st = await api.getWifiPortalStatus();
      setPortal(st);
      if (st.account) {
        setAccount((prev) => prev || st.account || "");
      }
    } catch {
      setPortal(null);
    } finally {
      setPortalLoading(false);
    }
  }, []);

  const loadCaptcha = useCallback(async (mode: "direct" | "webvpn", preserveError = false) => {
    if (!preserveError) setError(null);
    setBusy(true);
    try {
      const ch = await api.startWifiLogin(mode);
      setChallenge(ch);
      setCaptcha("");
    } catch (e) {
      setChallenge(null);
      if (!preserveError) {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setBusy(false);
    }
  }, []);

  const loadDashboard = useCallback(
    async (modeOverride?: "direct" | "webvpn") => {
      setLoading(true);
      setError(null);
      try {
        const data = await api.getWifiDashboard(new Date().getFullYear());
        setDash(data);
      } catch (e: unknown) {
        const err = e as { isSessionExpired?: boolean; message?: string };
        setDash(null);
        const showErr = !err?.isSessionExpired;
        if (showErr) {
          setError(err?.message ?? String(e));
        }
        await loadCaptcha(modeOverride ?? preferModeRef.current, showErr);
      } finally {
        setLoading(false);
      }
    },
    [loadCaptcha]
  );

  useEffect(() => {
    let active = true;
    void loadPortal();
    void (async () => {
      let initialMode: "direct" | "webvpn" = preferModeRef.current;
      try {
        const st = await api.getAuthStatus();
        if (!active) return;
        const mode = st.mode === "client-direct" ? "client-direct" : "web-server";
        setRuntimeMode(mode);
        const saved = Boolean(st.wifiSaved);
        setWifiSaved(saved);
        setSavedAccount(saved ? st.wifiSavedAccount || "" : "");
        setRemember(saved || mode === "client-direct");
        if (saved && st.wifiSavedAccount) {
          setAccount(st.wifiSavedAccount);
        }
        if (st.wifiMode === "direct" || st.wifiMode === "webvpn") {
          initialMode = st.wifiMode;
          preferModeRef.current = st.wifiMode;
          setPreferMode(st.wifiMode);
        }
      } catch {
        // Ignore auth status probe failure; loadDashboard handles session state.
      }
      if (active) {
        await loadDashboard(initialMode);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadPortal, loadDashboard]);

  const usingSavedPassword =
    wifiSaved && savedAccount !== "" && account.trim() === savedAccount && password === "";

  const handleLogin = async () => {
    if (!challenge) return;
    if (!account.trim() || (!password && !usingSavedPassword)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const auth = await api.verifyWifiLogin(
        challenge.token,
        account.trim(),
        password,
        captcha.trim(),
        remember
      );
      setPassword("");
      const saved = Boolean(auth.wifiSaved);
      setWifiSaved(saved);
      setSavedAccount(saved ? auth.wifiSavedAccount || "" : "");
      setRemember(saved);
      await loadDashboard();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      await loadCaptcha(preferMode, true);
    } finally {
      setBusy(false);
    }
  };

  const handleForgetSaved = async () => {
    setError(null);
    setNotice(null);
    try {
      await api.forgetWifiCredentials();
      setWifiSaved(false);
      setSavedAccount("");
      setRemember(false);
      setNotice("已清除记住的校园网密码");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const confirmUnbind = async () => {
    if (!pendingUnbind || unbinding) return;
    const { mac } = pendingUnbind;
    setUnbinding(true);
    setError(null);
    setNotice(null);
    try {
      await api.unbindWifiMAC(mac);
      setNotice(`已解绑设备 ${mac}`);
      await loadDashboard();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUnbinding(false);
      setPendingUnbind(null);
    }
  };

  const handleLogout = async () => {
    setNotice(null);
    await api.logoutWifi();
    setDash(null);
    await loadCaptcha(preferMode);
  };

  const usedMb = dash?.account?.usedFlowMb ?? 0;
  const availMb = dash?.account?.availableFlowMb;
  const totalQuotaMb = availMb != null ? usedMb + availMb : null;

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* Page Header */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold leading-snug text-[var(--text-primary)]">校园网</h1>
            {dash && <Badge tone="brand">{dash.mode === "webvpn" ? "校外 WebVPN" : "校内直连"}</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            支持校内直连与校外通道，查看余额、流量、设备与账单
          </p>
        </div>
        {dash && (
          <div className="flex shrink-0 items-center gap-2">
            {wifiSaved && (
              <button
                type="button"
                onClick={handleForgetSaved}
                className="min-h-8.5 shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                忘记密码
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-8.5 shrink-0 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              退出校园网
            </button>
          </div>
        )}
      </header>

      <div className={!dash && portal?.reachable && portal.authenticated ? "wifi-login" : "space-y-4"}>
        {/* Live Local Gateway Status: Full metrics when self-service is logged out; compact strip when dash is active (zero duplicate balance/flow!) */}
        {portal?.reachable && portal.authenticated && (
          <Card className="space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">本机校园网实时状态</h2>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone="emerald">校内网关已认证</Badge>
                  {portal.account && (
                    <span className="font-mono text-[var(--text-secondary)] tabular-nums">
                      {portal.account}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={portalLoading}
                onClick={() => void loadPortal()}
                className="inline-flex min-h-8.5 shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                <IconRefresh size={13} className={portalLoading ? "motion-safe:animate-spin" : ""} />
                <span>{portalLoading ? "刷新中" : "刷新网关"}</span>
              </button>
            </div>

            {!dash && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3.5 py-2.5">
                  <div className="text-xs text-[var(--text-muted)]">当前余额</div>
                  <div className="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums text-[var(--brand-ink)]">
                    ¥ {formatMoney(portal.balanceYuan)}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3.5 py-2.5">
                  <div className="text-xs text-[var(--text-muted)]">IPv4 已用流量</div>
                  <div className="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatFlow(portal.flowV4Mb)}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3.5 py-2.5">
                  <div className="text-xs text-[var(--text-muted)]">IPv6 流量</div>
                  <div className="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatFlow(portal.flowV6Mb)}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3.5 py-2.5">
                  <div className="text-xs text-[var(--text-muted)]">累计时长</div>
                  <div className="mt-1 whitespace-nowrap text-base font-semibold tabular-nums text-[var(--text-primary)] sm:text-lg">
                    {formatMinutes(portal.timeMinutes)}
                  </div>
                </div>
              </div>
            )}

            {/* Clean wrapped IP + duration metadata footer */}
            <div className="flex flex-col gap-1 border-t border-[var(--border-subtle)] pt-2.5 text-xs text-[var(--text-secondary)] sm:flex-row sm:flex-wrap sm:gap-x-5 sm:gap-y-1">
              {dash && (
                <span className="tabular-nums">
                  累计时长：
                  <strong className="font-medium text-[var(--text-primary)]">
                    {formatMinutes(portal.timeMinutes)}
                  </strong>
                </span>
              )}
              {dash && (
                <span className="tabular-nums">
                  IPv6 流量：
                  <strong className="font-medium text-[var(--text-primary)]">
                    {formatFlow(portal.flowV6Mb)}
                  </strong>
                </span>
              )}
              {portal.ipv4 && (
                <span className="font-mono break-all">
                  <span className="font-sans text-[var(--text-muted)]">校内 IPv4：</span>
                  {portal.ipv4}
                </span>
              )}
              {portal.ipv6 && (
                <span className="font-mono break-all">
                  <span className="font-sans text-[var(--text-muted)]">校内 IPv6：</span>
                  {portal.ipv6}
                </span>
              )}
            </div>
          </Card>
        )}

        {error && <ErrorBanner message={error} />}
        {notice && (
          <div
            role="status"
            className="rounded-xl border border-[var(--ok-border)] bg-[var(--ok-soft)] px-3.5 py-2.5 text-sm text-[var(--ok-text)]"
          >
            {notice}
          </div>
        )}

        {loading ? (
          <Card className="py-12 text-center text-sm text-[var(--text-muted)]">正在同步校园网状态…</Card>
        ) : !dash ? (
          <Card className="mx-auto w-full max-w-lg">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void handleLogin();
              }}
            >
              <div className="space-y-3">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">登录校园网自助服务</h2>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    登录后可管理在线和已绑定设备，查看月度账单与充值记录
                  </p>
                </div>

                <div role="group" aria-label="校园网连接通道" className="line-tabs grid grid-cols-2">
                  {(["direct", "webvpn"] as const).map((m) => (
                    <button
                      key={m}
                      aria-pressed={preferMode === m}
                      type="button"
                      onClick={() => {
                        preferModeRef.current = m;
                        setPreferMode(m);
                        void loadCaptcha(m);
                      }}
                      className={`min-h-8.5 rounded-lg transition-colors duration-150 ${
                        preferMode === m
                          ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {m === "direct" ? "校内直连" : "校外 WebVPN"}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  {preferMode === "direct"
                    ? "连接校园网 Wi-Fi 或有线网时使用，速度最快"
                    : "在校外网络环境时通过 HTTPS 安全通道访问自助服务"}
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="wifi-account"
                    className="block text-xs font-medium text-[var(--text-secondary)]"
                  >
                    上网账号
                  </label>
                  <input
                    id="wifi-account"
                    type="text"
                    name="wifiAccount"
                    aria-label="上网账号"
                    autoComplete="username"
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="none"
                    enterKeyHint="next"
                    required
                    value={account}
                    onChange={(e) => setAccount(e.target.value)}
                    placeholder="学号"
                    className="ui-input mt-1.5 w-full px-3.5 py-2 tabular-nums"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="wifi-password"
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      校园网密码
                    </label>
                    {wifiSaved && account.trim() === savedAccount && (
                      <div className="flex items-center gap-2 text-xs">
                        <Badge tone="emerald">已加密记住</Badge>
                        <button
                          type="button"
                          onClick={handleForgetSaved}
                          className="font-medium text-[var(--text-muted)] hover:text-[var(--danger-text)]"
                        >
                          清除
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="relative mt-1.5">
                    <input
                      id="wifi-password"
                      type={showPassword ? "text" : "password"}
                      name="wifiPassword"
                      aria-label="校园网密码"
                      autoComplete="current-password"
                      enterKeyHint={challenge?.captchaRequired ? "next" : "done"}
                      required={!usingSavedPassword}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        usingSavedPassword ? "已记住密码（留空直接登录，或输入新密码覆盖）" : "校园网密码"
                      }
                      className="ui-input w-full py-2 pr-10 pl-3.5"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "隐藏密码" : "显示密码"}
                      className="absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      {showPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                    </button>
                  </div>
                </div>

                {challenge?.captchaRequired && (
                  <div>
                    <label
                      htmlFor="wifi-captcha"
                      className="block text-xs font-medium text-[var(--text-secondary)]"
                    >
                      图形验证码
                    </label>
                    <div className="mt-1.5 flex items-center gap-2.5">
                      <input
                        id="wifi-captcha"
                        type="text"
                        name="wifiCaptcha"
                        aria-label="图形验证码"
                        autoComplete="off"
                        spellCheck={false}
                        autoCapitalize="none"
                        enterKeyHint="done"
                        required
                        value={captcha}
                        onChange={(e) => setCaptcha(e.target.value)}
                        placeholder="图形验证码"
                        className="ui-input flex-1 px-3.5 py-2"
                      />
                      <button
                        type="button"
                        onClick={() => loadCaptcha(preferMode)}
                        className="flex h-10 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-strong)] bg-white"
                        title="点击刷新验证码"
                      >
                        {challenge.captchaBase64 ? (
                          <img
                            src={challenge.captchaBase64}
                            alt="验证码"
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <span className="text-xs text-slate-500">刷新</span>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <label
                  htmlFor="wifi-remember"
                  className="flex cursor-pointer items-center gap-2.5 pt-0.5 text-xs text-[var(--text-secondary)] select-none"
                >
                  <input
                    id="wifi-remember"
                    type="checkbox"
                    name="wifiRemember"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--brand)]"
                  />
                  <span>
                    {runtimeMode === "web-server"
                      ? "记住密码（加密保存至当前会话，免重复输入）"
                      : "记住密码（本机加密保存，会话过期后自动重连）"}
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={
                  busy ||
                  !challenge ||
                  !account.trim() ||
                  (!password && !usingSavedPassword) ||
                  (challenge.captchaRequired && !captcha.trim())
                }
                className="min-h-11 w-full rounded-xl bg-[var(--brand)] text-sm font-medium text-white transition-[background-color,opacity] duration-150 hover:bg-[var(--brand-hover)] disabled:cursor-not-allowed disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-muted)]"
              >
                {busy ? "处理中…" : usingSavedPassword ? "使用已记住密码登录" : "登录校园网自助服务"}
              </button>
            </form>
          </Card>
        ) : (
          <div className="space-y-4 lg:space-y-5">
            {/* Unified Self-Service Account Summary + Visual Flow Progress */}
            <div className="space-y-3">
              <MetricStrip
                items={[
                  {
                    label: "账户余额",
                    value: `¥ ${formatMoney(dash.account?.balanceYuan)}`,
                    tone: "brand",
                  },
                  { label: "本月已用流量", value: formatFlow(usedMb) },
                  {
                    label: "剩余可用流量",
                    value: availMb != null ? formatFlow(availMb) : "见套餐说明",
                  },
                  {
                    label: "账户状态",
                    value: dash.account?.statusText || "正常",
                    hint: dash.account?.packageName,
                    tone: "emerald",
                  },
                ]}
              />

              {totalQuotaMb != null && totalQuotaMb > 0 && (
                <Card className="px-4! py-3!">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                    <span className="font-medium text-[var(--text-secondary)]">本月流量使用进度</span>
                    <span className="text-[var(--text-primary)]">
                      已用 {formatFlow(usedMb)} / 总配额 {formatFlow(totalQuotaMb)}（
                      {Math.round((usedMb / totalQuotaMb) * 100)}%）
                    </span>
                  </div>
                  <ProgressBar
                    value={usedMb}
                    max={totalQuotaMb}
                    tone={usedMb / totalQuotaMb >= 0.85 ? "amber" : "brand"}
                    className="mt-2 h-2!"
                    label="本月流量使用进度"
                  />
                </Card>
              )}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="overflow-hidden p-0!">
                <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
                  <SectionTitle title="在线设备" subtitle={`当前在线 ${dash.onlineDevices.length} 台`} />
                </div>
                {dash.onlineDevices.length === 0 ? (
                  <div className="p-4">
                    <EmptyState compact title="暂无在线设备" />
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {dash.onlineDevices.map((d) => (
                      <div
                        key={d.ip + d.mac}
                        className="flex items-center justify-between gap-3 px-4 py-3 text-xs sm:px-5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 dark:bg-emerald-400"
                            />
                            <span className="font-mono text-sm font-semibold text-[var(--text-primary)]">
                              {d.ip}
                            </span>
                          </div>
                          <div className="mt-1 font-mono text-[var(--text-secondary)]">
                            {formatMAC(d.mac, ":")}
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="font-semibold text-[var(--text-primary)]">
                            {formatFlow(d.usedMb)}
                          </div>
                          <div className="mt-0.5 text-[var(--text-muted)]">{d.loginTime}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="overflow-hidden p-0!">
                <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
                  <SectionTitle title="已绑定 MAC 设备" subtitle={`共 ${dash.boundDevices.length} 台`} />
                </div>
                {dash.boundDevices.length === 0 ? (
                  <div className="p-4">
                    <EmptyState compact title="暂无绑定设备" />
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {dash.boundDevices.map((d) => (
                      <div
                        key={d.mac}
                        className="flex items-center justify-between gap-3 px-4 py-3 text-xs sm:px-5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {d.name || "已绑定设备"}
                          </div>
                          <div className="mt-0.5 font-mono text-[var(--text-secondary)]">{d.mac}</div>
                          {d.vendor && (
                            <div className="mt-0.5 truncate text-[var(--text-muted)]">
                              {formatVendor(d.vendor)}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setPendingUnbind({ mac: d.mac, name: d.name })}
                          className="min-h-8.5 shrink-0 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 font-medium text-[var(--danger-text)] transition-[filter] duration-150 hover:brightness-95"
                        >
                          解绑
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="overflow-hidden p-0!">
                <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
                  <SectionTitle title="月度账单" subtitle="只读账单明细" />
                </div>
                {dash.monthlyBills.length === 0 ? (
                  <div className="p-4">
                    <EmptyState compact title="暂无月度账单" />
                  </div>
                ) : (
                  <>
                    <div className="divide-y divide-[var(--border-subtle)] text-xs md:hidden">
                      {dash.monthlyBills.map((b, i) => (
                        <div
                          key={`${b.month}-${i}`}
                          className="flex items-center justify-between gap-3 px-4 py-3 tabular-nums"
                        >
                          <span className="font-semibold text-[var(--text-primary)]">{b.month}</span>
                          <span className="text-[var(--text-secondary)]">{formatFlow(b.usedMb)}</span>
                          <span className="font-semibold text-[var(--text-primary)]">
                            ¥ {formatMoney(b.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full border-collapse text-left text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 font-medium text-[var(--text-muted)]">
                            <th className="px-5 py-2.5 font-medium">计费月份</th>
                            <th className="px-4 py-2.5 text-right font-medium">使用流量</th>
                            <th className="px-5 py-2.5 text-right font-medium">费用金额</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {dash.monthlyBills.map((b, i) => (
                            <tr key={`${b.month}-${i}`} className="hover:bg-[var(--bg-subtle)]/50">
                              <td className="px-5 py-3 font-semibold text-[var(--text-primary)]">
                                {b.month}
                              </td>
                              <td className="px-4 py-3 text-right text-[var(--text-secondary)]">
                                {formatFlow(b.usedMb)}
                              </td>
                              <td className="px-5 py-3 text-right font-semibold text-[var(--text-primary)]">
                                ¥ {formatMoney(b.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </Card>

              <Card className="overflow-hidden p-0!">
                <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
                  <SectionTitle title="近一年充值记录" subtitle="只读充值历史" />
                </div>
                {dash.payments.length === 0 ? (
                  <div className="p-4">
                    <EmptyState compact title="暂无充值记录" />
                  </div>
                ) : (
                  <>
                    <div className="divide-y divide-[var(--border-subtle)] text-xs md:hidden">
                      {dash.payments.map((p, i) => (
                        <div
                          key={`${p.date}-${i}`}
                          className="flex items-center justify-between gap-3 px-4 py-3 tabular-nums"
                        >
                          <span className="text-[var(--text-secondary)]">{p.date}</span>
                          <span className="font-medium text-[var(--text-primary)]">{p.method || "充值"}</span>
                          <span className="font-semibold text-[var(--ok-text)]">
                            +¥ {formatMoney(p.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="hidden overflow-x-auto md:block">
                      <table className="w-full border-collapse text-left text-xs tabular-nums">
                        <thead>
                          <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 font-medium text-[var(--text-muted)]">
                            <th className="px-5 py-2.5 font-medium">充值时间</th>
                            <th className="px-4 py-2.5 font-medium">渠道</th>
                            <th className="px-5 py-2.5 text-right font-medium">充值金额</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          {dash.payments.map((p, i) => (
                            <tr key={`${p.date}-${i}`} className="hover:bg-[var(--bg-subtle)]/50">
                              <td className="px-5 py-3 text-[var(--text-secondary)]">{p.date}</td>
                              <td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                                {p.method || "充值"}
                              </td>
                              <td className="px-5 py-3 text-right font-semibold text-[var(--ok-text)]">
                                +¥ {formatMoney(p.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </Card>
            </div>
          </div>
        )}
      </div>

      {/* Device Unbind Confirmation Drawer / Modal (Stitch 06.02) */}
      {pendingUnbind && (
        <Modal
          label="确认解绑设备"
          busy={unbinding}
          onClose={() => {
            if (!unbinding) setPendingUnbind(null);
          }}
          className="w-full max-w-md space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">确认解绑设备</h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                解绑后该设备需重新认证方可接入校园网，此操作不会自动重试。
              </p>
            </div>
            <ModalCloseButton
              onClick={() => {
                if (!unbinding) setPendingUnbind(null);
              }}
            />
          </div>
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3.5 py-3 text-xs">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              {pendingUnbind.name || "已绑定设备"}
            </div>
            <div className="mt-1 font-mono text-[var(--text-secondary)]">{pendingUnbind.mac}</div>
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={unbinding}
              onClick={() => setPendingUnbind(null)}
              className="min-h-10 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              取消
            </button>
            <button
              type="button"
              disabled={unbinding}
              onClick={() => void confirmUnbind()}
              className="min-h-11 rounded-lg bg-rose-700 px-4 text-sm font-semibold text-white transition-[filter] duration-150 hover:brightness-95 disabled:opacity-50"
            >
              {unbinding ? "正在解绑…" : "确认解绑"}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
