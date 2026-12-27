import { useMemo, useState } from "react";
import { NativeSelect, Table, Tabs } from "@mantine/core";
import { Laptop, Receipt, Smartphone, Tablet } from "lucide-react";
import type { WifiDashboard } from "../../lib/transport";
import {
  computeQuotaProgress,
  formatFlow,
  formatMoney,
  getRecentBillYears,
  isAccountStatusNormal,
  mergeWifiDevices,
  type WifiDeviceKind,
} from "../../lib/wifi";
import {
  Badge,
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

function DeviceGlyph({ kind }: { kind: WifiDeviceKind }) {
  if (kind === "mobile") return <Smartphone size={16} />;
  if (kind === "tablet") return <Tablet size={16} />;
  return <Laptop size={16} />;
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
  const devices = useMemo(
    () => mergeWifiDevices(dash.onlineDevices, dash.boundDevices),
    [dash.onlineDevices, dash.boundDevices]
  );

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
          <Card className="overflow-hidden p-0!">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
              <SectionTitle title="校园网设备" />
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rounded-full ${
                      dash.onlineDevices.length > 0 ? "bg-[#30d158]" : "bg-[var(--text-muted)]/40"
                    }`}
                  />
                  在线 {dash.onlineDevices.length} 台
                </span>
                <span aria-hidden="true" className="text-[var(--text-muted)]/60">
                  ·
                </span>
                <span>共 {dash.boundDevices.length} 台</span>
              </div>
            </div>

            {devices.length === 0 ? (
              <div className="p-6">
                <EmptyState compact title="暂无在线或已绑定设备" />
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {devices.map((d) => (
                  <div
                    key={d.key}
                    className="flex flex-col gap-3 px-5 py-3.5 text-xs transition-colors hover:bg-[var(--bg-subtle)]/40 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <div
                        aria-hidden="true"
                        className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${
                          d.online
                            ? "bg-[var(--ok-soft)] text-[var(--ok-text)]"
                            : "bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                        }`}
                      >
                        <DeviceGlyph kind={d.kind} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-[var(--text-primary)]">
                            {d.name}
                          </span>
                          {d.online ? (
                            <Badge tone="emerald">在线</Badge>
                          ) : (
                            <Badge tone="neutral">离线</Badge>
                          )}
                          {!d.bound && <Badge tone="neutral">未绑定</Badge>}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--text-secondary)]">
                          <span className="inline-flex items-center gap-1 font-mono">
                            <span>{d.mac}</span>
                            {d.mac && d.mac !== "—" && (
                              <CopyButton
                                text={d.mac}
                                ariaLabel={`复制 MAC ${d.mac}`}
                                variant="ghost"
                                size="icon"
                                className="!size-6 !min-h-6 !min-w-6 rounded-md text-[var(--text-muted)]"
                              />
                            )}
                          </span>
                          {d.meta && (
                            <>
                              <span aria-hidden="true" className="text-[var(--border-strong)]">
                                ·
                              </span>
                              <span className="text-[var(--text-muted)]">{d.meta}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 pl-[50px] sm:justify-end sm:pl-0">
                      <div className="min-w-0 tabular-nums sm:text-right">
                        {d.online ? (
                          <>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 sm:justify-end">
                              {d.ip && (
                                <span className="inline-flex items-center gap-1 font-mono text-[var(--text-secondary)]">
                                  <span>{d.ip}</span>
                                  <CopyButton
                                    text={d.ip}
                                    ariaLabel={`复制 IP ${d.ip}`}
                                    variant="ghost"
                                    size="icon"
                                    className="!size-6 !min-h-6 !min-w-6 rounded-md text-[var(--text-muted)]"
                                  />
                                </span>
                              )}
                              {d.usedMb != null && (
                                <span className="font-semibold text-[var(--text-primary)]">
                                  {formatFlow(d.usedMb)}
                                </span>
                              )}
                            </div>
                            {d.loginTime && (
                              <div className="mt-0.5 text-[var(--text-muted)]">
                                上线于 {d.loginTime}
                              </div>
                            )}
                          </>
                        ) : (
                          d.lastSeen && (
                            <div className="text-[var(--text-muted)]">{d.lastSeen}</div>
                          )
                        )}
                      </div>

                      {d.bound ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            onRequestUnbind({ mac: d.rawBoundMac ?? d.mac, name: d.name })
                          }
                          className="shrink-0 border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger-text)] hover:brightness-95"
                        >
                          解绑
                        </Button>
                      ) : (
                        <div className="hidden w-[54px] shrink-0 sm:block" aria-hidden="true" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </Tabs.Panel>

        <Tabs.Panel value="billing">
          <div className="space-y-5">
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
                      <Table.Th className="px-5 py-2.5 font-medium sm:px-6">计费月份</Table.Th>
                      <Table.Th className="px-4 py-2.5 text-right font-medium">使用流量</Table.Th>
                      <Table.Th className="px-5 py-2.5 text-right font-medium sm:px-6">费用金额</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody className="divide-y divide-[var(--border-subtle)]">
                    {dash.monthlyBills.map((b, i) => (
                      <Table.Tr key={`${b.month}-${i}`} className="hover:bg-[var(--bg-subtle)]/50">
                        <Table.Td className="px-5 py-3 font-semibold text-[var(--text-primary)] sm:px-6">
                          {b.month}
                        </Table.Td>
                        <Table.Td className="px-4 py-3 text-right text-[var(--text-secondary)]">
                          {formatFlow(b.usedMb)}
                        </Table.Td>
                        <Table.Td className="px-5 py-3 text-right font-semibold text-[var(--text-primary)] sm:px-6">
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
                      <Table.Th className="px-5 py-2.5 font-medium sm:px-6">充值时间</Table.Th>
                      <Table.Th className="px-4 py-2.5 font-medium">渠道</Table.Th>
                      <Table.Th className="px-5 py-2.5 text-right font-medium sm:px-6">充值金额</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody className="divide-y divide-[var(--border-subtle)]">
                    {dash.payments.map((p, i) => (
                      <Table.Tr key={`${p.date}-${i}`} className="hover:bg-[var(--bg-subtle)]/50">
                        <Table.Td className="px-5 py-3 text-[var(--text-secondary)] sm:px-6">
                          {p.date}
                        </Table.Td>
                        <Table.Td className="px-4 py-3 font-medium text-[var(--text-primary)]">
                          {p.method || "充值"}
                        </Table.Td>
                        <Table.Td className="px-5 py-3 text-right font-semibold text-[var(--ok-text)] sm:px-6">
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
