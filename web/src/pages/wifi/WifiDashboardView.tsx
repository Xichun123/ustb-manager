import { useState } from "react";
import { NativeSelect, Table, Tabs } from "@mantine/core";
import { Laptop, Receipt } from "lucide-react";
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
import { Button } from "../../components/ui/button";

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
  const [activeTab, setActiveTab] = useState<string | null>("devices");
  const quota = computeQuotaProgress(
    dash.account?.usedFlowMb,
    dash.account?.availableFlowMb
  );
  const billYears = getRecentBillYears();
  const statusNormal = isAccountStatusNormal(dash.account);

  return (
    <div className="space-y-5">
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
          <div className="border-t border-[var(--border-subtle)] px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <span className="font-medium text-[var(--text-secondary)]">本月流量使用进度</span>
              <span className="font-medium text-[var(--text-primary)]">
                已用 {formatFlow(quota.usedMb)} / 总配额 {formatFlow(quota.totalMb)}（
                {quota.percent}%）
              </span>
            </div>
            <div className="mt-2.5">
              <ProgressBar
                value={quota.usedMb}
                max={quota.totalMb}
                tone={quota.isTight ? "amber" : "brand"}
                size="md"
                label="本月流量使用进度"
              />
            </div>
          </div>
        )}
      </Card>

      <Tabs
        value={activeTab}
        onChange={setActiveTab}
        variant="pills"
        radius={999}
        keepMounted={false}
      >
        <Tabs.List className="mb-4 inline-flex rounded-full bg-[rgba(118,118,128,0.11)] p-[3px] dark:bg-[rgba(118,118,128,0.22)]">
          <Tabs.Tab
            value="devices"
            leftSection={<Laptop size={14} />}
            className="rounded-full px-4 py-1.5 text-[13px] font-medium text-[var(--text-secondary)] transition-all data-[active]:bg-[var(--bg-segment-active)] data-[active]:font-semibold data-[active]:text-[var(--text-primary)] data-[active]:shadow-xs"
          >
            设备管理
          </Tabs.Tab>
          <Tabs.Tab
            value="billing"
            leftSection={<Receipt size={14} />}
            className="rounded-full px-4 py-1.5 text-[13px] font-medium text-[var(--text-secondary)] transition-all data-[active]:bg-[var(--bg-segment-active)] data-[active]:font-semibold data-[active]:text-[var(--text-primary)] data-[active]:shadow-xs"
          >
            账单与充值
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="devices">
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Card className="overflow-hidden p-0!">
              <div className="border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
                <SectionTitle
                  title="在线设备"
                  subtitle={`当前在线 ${dash.onlineDevices.length} 台`}
                />
              </div>
              {dash.onlineDevices.length === 0 ? (
                <div className="p-5">
                  <EmptyState compact title="暂无在线设备" />
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {dash.onlineDevices.map((d) => {
                    const formattedMac = formatMAC(d.mac, ":");
                    return (
                      <div
                        key={`${d.ip}-${d.mac}`}
                        className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs sm:px-6"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className="size-2 shrink-0 rounded-full bg-[#30d158]"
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
              <div className="border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
                <SectionTitle
                  title="已绑定 MAC 设备"
                  subtitle={`共 ${dash.boundDevices.length} 台`}
                />
              </div>
              {dash.boundDevices.length === 0 ? (
                <div className="p-5">
                  <EmptyState compact title="暂无绑定设备" />
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {dash.boundDevices.map((d) => (
                    <div
                      key={d.mac}
                      className="flex items-center justify-between gap-3 px-5 py-3.5 text-xs sm:px-6"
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
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onRequestUnbind({ mac: d.mac, name: d.name })}
                        className="border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-text)] hover:brightness-95"
                      >
                        解绑
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="billing">
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Card className="overflow-hidden p-0!">
              <div className="border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
                <SectionTitle
                  title="月度账单"
                  action={
                    <NativeSelect
                      name="wifiBillYear"
                      aria-label="选择账单年份"
                      size="xs"
                      radius="lg"
                      value={String(billYear)}
                      disabled={refreshing}
                      onChange={(e) => onBillYearChange(Number(e.currentTarget.value))}
                      data={billYears.map((y) => ({ value: String(y), label: `${y} 年` }))}
                      className="w-28"
                    />
                  }
                />
              </div>
              {dash.monthlyBills.length === 0 ? (
                <div className="p-5">
                  <EmptyState compact title={`${billYear} 年暂无月度账单`} />
                </div>
              ) : (
                <Table
                  tabularNums
                  className="wifi-history w-full text-left text-xs"
                >
                  <Table.Thead>
                    <Table.Tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 font-medium text-[var(--text-muted)]">
                      <Table.Th className="px-5 py-2.5 font-medium">计费月份</Table.Th>
                      <Table.Th className="px-4 py-2.5 text-right font-medium">使用流量</Table.Th>
                      <Table.Th className="px-5 py-2.5 text-right font-medium">费用金额</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody className="divide-y divide-[var(--border-subtle)]">
                    {dash.monthlyBills.map((b, i) => (
                      <Table.Tr key={`${b.month}-${i}`} className="hover:bg-[var(--bg-subtle)]/50">
                        <Table.Td className="px-5 py-3 font-semibold text-[var(--text-primary)]">
                          {b.month}
                        </Table.Td>
                        <Table.Td className="px-4 py-3 text-right text-[var(--text-secondary)]">
                          {formatFlow(b.usedMb)}
                        </Table.Td>
                        <Table.Td className="px-5 py-3 text-right font-semibold text-[var(--text-primary)]">
                          ¥ {formatMoney(b.amount)}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              )}
            </Card>

            <Card className="overflow-hidden p-0!">
              <div className="border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
                <SectionTitle title="近一年充值记录" />
              </div>
              {dash.payments.length === 0 ? (
                <div className="p-5">
                  <EmptyState compact title="暂无充值记录" />
                </div>
              ) : (
                <Table
                  tabularNums
                  className="wifi-history w-full text-left text-xs"
                >
                  <Table.Thead>
                    <Table.Tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 font-medium text-[var(--text-muted)]">
                      <Table.Th className="px-5 py-2.5 font-medium">充值时间</Table.Th>
                      <Table.Th className="px-4 py-2.5 font-medium">渠道</Table.Th>
                      <Table.Th className="px-5 py-2.5 text-right font-medium">充值金额</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody className="divide-y divide-[var(--border-subtle)]">
                    {dash.payments.map((p, i) => (
                      <Table.Tr key={`${p.date}-${i}`} className="hover:bg-[var(--bg-subtle)]/50">
                        <Table.Td className="px-5 py-3 text-[var(--text-secondary)]">{p.date}</Table.Td>
                        <Table.Td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                          {p.method || "充值"}
                        </Table.Td>
                        <Table.Td className="px-5 py-3 text-right font-semibold text-[var(--ok-text)]">
                          +¥ {formatMoney(p.amount)}
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              )}
            </Card>
          </div>
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
