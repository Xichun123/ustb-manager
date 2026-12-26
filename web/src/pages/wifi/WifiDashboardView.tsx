import type { WifiDashboard } from "../../lib/transport";
import {
  computeQuotaProgress,
  formatFlow,
  formatMAC,
  formatMoney,
  formatVendor,
  getRecentBillYears,
  isAccountStatusNormal,
} from "../../lib/wifi";
import {
  Card,
  CopyButton,
  EmptyState,
  MetricStrip,
  ProgressBar,
  SectionTitle,
} from "../../components/UI";
import { OfflineBanner } from "../../components/OfflineBanner";

export interface WifiDashboardViewProps {
  dash: WifiDashboard & { offline?: boolean };
  billYear: number;
  refreshing: boolean;
  onBillYearChange: (year: number) => void;
  onRefresh: () => void;
  onRequestUnbind: (device: { mac: string; name?: string }) => void;
}

export function WifiDashboardView({
  dash,
  billYear,
  refreshing,
  onBillYearChange,
  onRefresh,
  onRequestUnbind,
}: WifiDashboardViewProps) {
  const quota = computeQuotaProgress(
    dash.account?.usedFlowMb,
    dash.account?.availableFlowMb
  );
  const billYears = getRecentBillYears();
  const statusNormal = isAccountStatusNormal(dash.account);

  return (
    <div className="space-y-4 lg:space-y-5">
      {dash.offline && (
        <OfflineBanner
          message="当前显示离线缓存的校园网数据，余额与设备状态可能已变化。"
          loading={refreshing}
          onRetry={onRefresh}
        />
      )}

      <Card className="p-0!">
        <MetricStrip
          className="border-0 shadow-none"
          items={[
            {
              label: "账户余额",
              value: `¥ ${formatMoney(dash.account?.balanceYuan)}`,
              tone: "brand",
            },
            { label: "本月已用流量", value: formatFlow(quota.usedMb) },
            {
              label: "剩余可用流量",
              value: quota.availableMb != null ? formatFlow(quota.availableMb) : "见套餐说明",
            },
            {
              label: "账户状态",
              value: dash.account?.statusText || "暂未提供",
              hint: dash.account?.packageName,
              tone: statusNormal ? "emerald" : "default",
            },
          ]}
        />

        {quota.totalMb != null && quota.totalMb > 0 && quota.percent != null && (
          <div className="border-t px-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span className="font-medium text-[var(--text-secondary)]">本月流量使用进度</span>
              <span className="text-[var(--text-primary)]">
                已用 {formatFlow(quota.usedMb)} / 总配额 {formatFlow(quota.totalMb)}（
                {quota.percent}%）
              </span>
            </div>
            <ProgressBar
              value={quota.usedMb}
              max={quota.totalMb}
              tone={quota.isTight ? "amber" : "brand"}
              className="mt-2 h-2!"
              label="本月流量使用进度"
            />
          </div>
        )}
      </Card>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="overflow-hidden p-0!">
          <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
            <SectionTitle
              title="在线设备"
              subtitle={`当前在线 ${dash.onlineDevices.length} 台`}
            />
          </div>
          {dash.onlineDevices.length === 0 ? (
            <div className="p-4">
              <EmptyState compact title="暂无在线设备" />
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {dash.onlineDevices.map((d) => {
                const formattedMac = formatMAC(d.mac, ":");
                return (
                  <div
                    key={`${d.ip}-${d.mac}`}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 shrink-0 rounded-full bg-emerald-500 dark:bg-emerald-400"
                        />
                        <span className="font-mono text-sm font-semibold text-[var(--text-primary)]">
                          {d.ip}
                        </span>
                        {d.ip && (
                          <CopyButton
                            text={d.ip}
                            ariaLabel={`复制 IP ${d.ip}`}
                            variant="ghost"
                            size="icon"
                            className="size-7 text-[var(--text-muted)]"
                          />
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[var(--text-secondary)]">
                        <span>{formattedMac}</span>
                        {d.mac && (
                          <CopyButton
                            text={formattedMac}
                            ariaLabel={`复制 MAC ${formattedMac}`}
                            variant="ghost"
                            size="icon"
                            className="size-7 text-[var(--text-muted)]"
                          />
                        )}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="font-semibold text-[var(--text-primary)]">
                        {formatFlow(d.usedMb)}
                      </div>
                      <div className="mt-0.5 text-[var(--text-muted)]">{d.loginTime}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="overflow-hidden p-0!">
          <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
            <SectionTitle
              title="已绑定 MAC 设备"
              subtitle={`共 ${dash.boundDevices.length} 台`}
            />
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
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      {d.name || "已绑定设备"}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 font-mono text-[var(--text-secondary)]">
                      <span>{d.mac}</span>
                      {d.mac && (
                        <CopyButton
                          text={d.mac}
                          ariaLabel={`复制 MAC ${d.mac}`}
                          variant="ghost"
                          size="icon"
                          className="size-7 text-[var(--text-muted)]"
                        />
                      )}
                    </div>
                    {d.vendor && (
                      <div className="mt-0.5 text-[var(--text-muted)]">
                        {formatVendor(d.vendor)}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRequestUnbind({ mac: d.mac, name: d.name })}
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
            <SectionTitle
              title="月度账单"
              action={
                <select
                  name="wifiBillYear"
                  aria-label="选择账单年份"
                  value={billYear}
                  disabled={refreshing}
                  onChange={(e) => onBillYearChange(Number(e.target.value))}
                  className="ui-select min-h-8 py-1 text-xs tabular-nums"
                >
                  {billYears.map((y) => (
                    <option key={y} value={y}>
                      {y} 年
                    </option>
                  ))}
                </select>
              }
            />
          </div>
          {dash.monthlyBills.length === 0 ? (
            <div className="p-4">
              <EmptyState compact title={`${billYear} 年暂无月度账单`} />
            </div>
          ) : (
            <table className="wifi-history w-full border-collapse text-left text-xs tabular-nums">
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
          )}
        </Card>

        <Card className="overflow-hidden p-0!">
          <div className="border-b border-[var(--border-subtle)] px-4 py-3.5 sm:px-5">
            <SectionTitle title="近一年充值记录" />
          </div>
          {dash.payments.length === 0 ? (
            <div className="p-4">
              <EmptyState compact title="暂无充值记录" />
            </div>
          ) : (
            <table className="wifi-history w-full border-collapse text-left text-xs tabular-nums">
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
          )}
        </Card>
      </div>
    </div>
  );
}
