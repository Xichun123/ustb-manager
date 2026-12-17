import { useCallback, useEffect, useState } from "react";
import {
  api,
  type WifiDashboard,
  type WifiLoginChallenge,
  type WifiPortalStatus,
} from "../lib/transport";
import { Badge, Card, EmptyState, ErrorBanner, MetricTile, SectionTitle } from "../components/UI";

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
    return m > 0 ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
  }
  return `${val} 分钟`;
}

export function WifiPage({ defaultAccount = "" }: { defaultAccount?: string }) {
  const [portal, setPortal] = useState<WifiPortalStatus | null>(null);
  const [portalLoading, setPortalLoading] = useState(true);
  const [dash, setDash] = useState<WifiDashboard | null>(null);
  const [challenge, setChallenge] = useState<WifiLoginChallenge | null>(null);
  const [preferMode, setPreferMode] = useState<"direct" | "webvpn">("direct");
  const [account, setAccount] = useState(defaultAccount);
  const [password, setPassword] = useState("");
  const [captcha, setCaptcha] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const loadCaptcha = useCallback(async (mode: "direct" | "webvpn") => {
    setError(null);
    setBusy(true);
    try {
      const ch = await api.startWifiLogin(mode);
      setChallenge(ch);
      setCaptcha("");
    } catch (e) {
      setChallenge(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getWifiDashboard(new Date().getFullYear());
      setDash(data);
    } catch (e: unknown) {
      const err = e as { isSessionExpired?: boolean; message?: string };
      setDash(null);
      if (!err?.isSessionExpired) {
        setError(err?.message ?? String(e));
      }
      await loadCaptcha(preferMode);
    } finally {
      setLoading(false);
    }
  }, [loadCaptcha, preferMode]);

  useEffect(() => {
    void loadPortal();
    void loadDashboard();
  }, [loadPortal, loadDashboard]);

  const handleLogin = async () => {
    if (!challenge) return;
    setBusy(true);
    setError(null);
    try {
      await api.verifyWifiLogin(challenge.token, account.trim(), password, captcha.trim());
      setPassword("");
      await loadDashboard();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      await loadCaptcha(preferMode);
    } finally {
      setBusy(false);
    }
  };

  const handleUnbind = async (mac: string) => {
    if (!window.confirm(`确认解绑设备 ${mac} 吗？`)) return;
    setError(null);
    setNotice(null);
    try {
      await api.unbindWifiMAC(mac);
      setNotice(`已解绑设备 ${mac}`);
      await loadDashboard();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleLogout = async () => {
    await api.logoutWifi();
    setDash(null);
    await loadCaptcha(preferMode);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">校园网</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            支持校内直连与校外 HTTPS 安全通道查询余额、流量、设备与账单
          </p>
        </div>
        {dash && (
          <div className="flex items-center gap-2">
            <Badge tone="indigo">{dash.mode === "webvpn" ? "校外 WebVPN" : "校内直连"}</Badge>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              退出校园网
            </button>
          </div>
        )}
      </div>

      {portal?.reachable && portal.authenticated && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold">本机校园网实时状态</h2>
              <Badge tone="emerald">校内网关已认证</Badge>
              {portal.account && (
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {portal.account}
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={portalLoading}
              onClick={() => void loadPortal()}
              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
            >
              {portalLoading ? "刷新中…" : "刷新网关"}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <MetricTile
              label="当前余额"
              value={`¥ ${formatMoney(portal.balanceYuan)}`}
              accent
            />
            <MetricTile
              label="IPv4 已用流量"
              value={formatFlow(portal.flowV4Mb)}
              hint={`${portal.flowV4Mb.toFixed(2)} MB`}
            />
            <MetricTile
              label="IPv6 流量"
              value={formatFlow(portal.flowV6Mb)}
              hint={`${portal.flowV6Mb.toFixed(2)} MB`}
            />
            <MetricTile
              label="累计时长"
              value={formatMinutes(portal.timeMinutes)}
              hint={portal.ipv4 ? `IPv4: ${portal.ipv4}` : undefined}
            />
          </div>
          {(portal.ipv4 || portal.ipv6) && (
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              {portal.ipv4 && <span>校内 IPv4：{portal.ipv4}</span>}
              {portal.ipv6 && <span className="break-all">校内 IPv6：{portal.ipv6}</span>}
            </div>
          )}
        </Card>
      )}

      {error && <ErrorBanner message={error} />}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {loading ? (
        <Card className="py-12 text-center text-xs text-slate-400">正在同步校园网状态…</Card>
      ) : !dash ? (
        <Card className="mx-auto max-w-md space-y-4 p-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">登录校园网自助服务</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                登录后可管理在线/绑定设备并查看月度账单
              </p>
            </div>
            <div className="flex shrink-0 rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-900">
              {(["direct", "webvpn"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setPreferMode(m);
                    void loadCaptcha(m);
                  }}
                  className={`rounded-md px-2.5 py-1 ${
                    preferMode === m
                      ? "bg-white font-medium text-indigo-600 shadow-xs dark:bg-slate-800 dark:text-indigo-400"
                      : "text-slate-500"
                  }`}
                >
                  {m === "direct" ? "校内直连" : "校外通道"}
                </button>
              ))}
            </div>
          </div>

          <input
            type="text"
            name="wifiAccount"
            aria-label="上网账号"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            placeholder="学号"
            className="w-full rounded-xl border border-slate-200 bg-transparent px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 dark:border-slate-700"
          />
          <input
            type="password"
            name="wifiPassword"
            aria-label="校园网密码"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="校园网密码"
            className="w-full rounded-xl border border-slate-200 bg-transparent px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 dark:border-slate-700"
          />
          {challenge?.captchaRequired && (
            <div className="flex items-center gap-2.5">
              <input
                type="text"
                name="wifiCaptcha"
                aria-label="图形验证码"
                value={captcha}
                onChange={(e) => setCaptcha(e.target.value)}
                placeholder="图形验证码"
                className="flex-1 rounded-xl border border-slate-200 bg-transparent px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 dark:border-slate-700"
              />
              <button
                type="button"
                onClick={() => loadCaptcha(preferMode)}
                className="flex h-10 w-28 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700"
                title="点击刷新验证码"
              >
                {challenge.captchaBase64 ? (
                  <img src={challenge.captchaBase64} alt="验证码" className="h-full w-full object-contain" />
                ) : (
                  <span className="text-xs text-slate-400">刷新</span>
                )}
              </button>
            </div>
          )}
          <button
            type="button"
            disabled={busy || !challenge || !account.trim() || !password}
            onClick={handleLogin}
            className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {busy ? "处理中…" : "登录校园网自助服务"}
          </button>
        </Card>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <MetricTile
              label="账户余额"
              value={`¥ ${formatMoney(dash.account?.balanceYuan)}`}
              accent
            />
            <MetricTile label="本月已用流量" value={formatFlow(dash.account?.usedFlowMb)} />
            <MetricTile
              label="剩余可用流量"
              value={
                dash.account?.availableFlowMb != null
                  ? formatFlow(dash.account.availableFlowMb)
                  : "不限量 / 见套餐"
              }
            />
            <MetricTile
              label="账户状态"
              value={dash.account?.statusText || "正常"}
              hint={dash.account?.packageName}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <SectionTitle title="在线设备" subtitle={`当前在线 ${dash.onlineDevices.length} 台`} />
              {dash.onlineDevices.length === 0 ? (
                <EmptyState title="暂无在线设备" />
              ) : (
                <div className="space-y-2.5">
                  {dash.onlineDevices.map((d) => (
                    <div
                      key={d.ip + d.mac}
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs dark:bg-slate-900"
                    >
                      <div>
                        <div className="font-mono font-medium text-slate-800 dark:text-slate-100">
                          {d.ip}
                        </div>
                        <div className="mt-0.5 font-mono text-slate-400">{d.mac}</div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-medium">{formatFlow(d.usedMb)}</div>
                        <div className="text-slate-400">{d.loginTime}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <SectionTitle title="已绑定 MAC 设备" subtitle={`共 ${dash.boundDevices.length} 台`} />
              {dash.boundDevices.length === 0 ? (
                <EmptyState title="暂无绑定设备" />
              ) : (
                <div className="space-y-2.5">
                  {dash.boundDevices.map((d) => (
                    <div
                      key={d.mac}
                      className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs dark:bg-slate-900"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{d.name || "已绑定设备"}</div>
                        <div className="mt-0.5 font-mono text-slate-400">{d.mac}</div>
                        {d.vendor && (
                          <div className="mt-0.5 truncate text-[11px] text-slate-400">{d.vendor}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnbind(d.mac)}
                        className="shrink-0 rounded-lg border border-rose-200 px-2.5 py-1 font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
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
            <Card>
              <SectionTitle title="月度账单" />
              {dash.monthlyBills.length === 0 ? (
                <EmptyState title="暂无月度账单" />
              ) : (
                <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                  {dash.monthlyBills.map((b, i) => (
                    <div key={`${b.month}-${i}`} className="flex justify-between py-2.5 tabular-nums">
                      <span className="font-medium">{b.month}</span>
                      <span className="text-slate-400">{formatFlow(b.usedMb)}</span>
                      <span className="font-semibold">¥ {formatMoney(b.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card>
              <SectionTitle title="近一年充值记录" />
              {dash.payments.length === 0 ? (
                <EmptyState title="暂无充值记录" />
              ) : (
                <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                  {dash.payments.map((p, i) => (
                    <div key={`${p.date}-${i}`} className="flex justify-between py-2.5 tabular-nums">
                      <span className="text-slate-500">{p.date}</span>
                      <span>{p.method || "充值"}</span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        +¥ {formatMoney(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
