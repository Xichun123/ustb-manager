import { useMemo, useState } from "react";
import { NativeSelect, Table } from "@mantine/core";
import { Laptop, Smartphone, Tablet } from "lucide-react";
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
  const [activeTab, setActiveTab] = useState<"devices" | "billing">("devices");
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
          <div className="border-t border-[var(--border-subtle)] px-4 py-4 sm:px-5">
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

      <div>
        <div
          role="tablist"
          aria-label="校园网管理"
          className="apple-pills mb-4"
          onKeyDown={(e) => {
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              setActiveTab((prev) => (prev === "devices" ? "billing" : "devices"));
            }
          }}
        >
          <button
            id="wifi-tab-devices"
            type="button"
            role="tab"
            aria-selected={activeTab === "devices"}
            aria-controls="wifi-panel-devices"
            aria-current={activeTab === "devices" ? "true" : undefined}
            onClick={() => setActiveTab("devices")}
          >
            设备管理
          </button>
          <button
            id="wifi-tab-billing"
            type="button"
            role="tab"
            aria-selected={activeTab === "billing"}
            aria-controls="wifi-panel-billing"
            aria-current={activeTab === "billing" ? "true" : undefined}
            onClick={() => setActiveTab("billing")}
          >
            账单与充值
          </button>
        </div>

        {activeTab === "devices" ? (
          <div role="tabpanel" id="wifi-panel-devices" aria-labelledby="wifi-tab-devices">
            <Card className="overflow-hidden p-0!">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6">
                <SectionTitle title="校园网设备" />
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className={`size-1.5 rounded-full ${
                        dash.onlineDevices.length > 0
                          ? "bg-[var(--ok-text)]"
                          : "bg-[var(--border-strong)]"
                      }`}
                    />
                    在线 {dash.onlineDevices.length} 台
                  </span>
                  <span aria-hidden="true" className="text-[var(--text-muted)]">
                    ·
                  </span>
                  <span>共 {dash.boundDevices.length} 台</span>
                </div>
              </div>

              {devices.length === 0 ? (
                <div className="p-4 sm:p-6">
                  <EmptyState compact title="暂无在线或已绑定设备" />
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {devices.map((d) => (
                    <div
                      key={d.key}
                      className="flex flex-col gap-3 px-4 py-3.5 text-xs transition-colors duration-150 ease-out hover:bg-[var(--bg-subtle)]/40 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6"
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
                            <span className="text-sm font-semibold text-[var(--text-primary)] wrap-anywhere">
                              {d.name}
                            </span>
                            {d.online && <Badge tone="emerald">在线</Badge>}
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
                                  className="rounded-md text-[var(--text-muted)] max-md:-my-2 md:size-6 md:min-h-6 md:min-w-6"
                                />
                              )}
                            </span>
                            {d.meta && (
                              <>
                                <span aria-hidden="true" className="text-[var(--text-muted)]">
                                  ·
                                </span>
                                <span className="text-[var(--text-muted)]">{d.meta}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 sm:justify-end sm:gap-4">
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
                                      className="rounded-md text-[var(--text-muted)] max-md:-my-2 md:size-6 md:min-h-6 md:min-w-6"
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
                            className="shrink-0 hover:border-[var(--danger-border)] hover:text-[var(--danger-text)]"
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
          </div>
        ) : (
          <div
            role="tabpanel"
            id="wifi-panel-billing"
            aria-labelledby="wifi-tab-billing"
            className="space-y-5"
          >
            <Card className="overflow-hidden p-0!">
              <div className="border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6">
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
                <div className="p-4 sm:p-5">
                  <EmptyState compact title={`${billYear} 年暂无月度账单`} />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table tabularNums className="wifi-history w-full text-left text-xs">
                    <Table.Thead>
                      <Table.Tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 font-medium text-[var(--text-muted)]">
                        <Table.Th className="px-4 py-2.5 font-medium whitespace-nowrap sm:px-6">
                          计费月份
                        </Table.Th>
                        <Table.Th className="px-4 py-2.5 text-right font-medium whitespace-nowrap">
                          使用流量
                        </Table.Th>
                        <Table.Th className="px-4 py-2.5 text-right font-medium whitespace-nowrap sm:px-6">
                          费用金额
                        </Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody className="divide-y divide-[var(--border-subtle)]">
                      {dash.monthlyBills.map((b, i) => (
                        <Table.Tr
                          key={`${b.month}-${i}`}
                          className="transition-colors duration-150 ease-out hover:bg-[var(--bg-subtle)]/50"
                        >
                          <Table.Td className="px-4 py-3 font-semibold whitespace-nowrap text-[var(--text-primary)] sm:px-6">
                            {b.month}
                          </Table.Td>
                          <Table.Td className="px-4 py-3 text-right whitespace-nowrap text-[var(--text-secondary)]">
                            {formatFlow(b.usedMb)}
                          </Table.Td>
                          <Table.Td className="px-4 py-3 text-right font-semibold whitespace-nowrap text-[var(--text-primary)] sm:px-6">
                            ¥ {formatMoney(b.amount)}
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </div>
              )}
            </Card>

            <Card className="overflow-hidden p-0!">
              <div className="border-b border-[var(--border-subtle)] px-4 py-4 sm:px-6">
                <SectionTitle title="近一年充值记录" />
              </div>
              {dash.payments.length === 0 ? (
                <div className="p-4 sm:p-5">
                  <EmptyState compact title="暂无充值记录" />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table tabularNums className="wifi-history w-full text-left text-xs">
                    <Table.Thead>
                      <Table.Tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 font-medium text-[var(--text-muted)]">
                        <Table.Th className="px-4 py-2.5 font-medium whitespace-nowrap sm:px-6">
                          充值时间
                        </Table.Th>
                        <Table.Th className="px-4 py-2.5 font-medium whitespace-nowrap">
                          渠道
                        </Table.Th>
                        <Table.Th className="px-4 py-2.5 text-right font-medium whitespace-nowrap sm:px-6">
                          充值金额
                        </Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody className="divide-y divide-[var(--border-subtle)]">
                      {dash.payments.map((p, i) => (
                        <Table.Tr
                          key={`${p.date}-${i}`}
                          className="transition-colors duration-150 ease-out hover:bg-[var(--bg-subtle)]/50"
                        >
                          <Table.Td className="px-4 py-3 whitespace-nowrap text-[var(--text-secondary)] sm:px-6">
                            {p.date}
                          </Table.Td>
                          <Table.Td className="px-4 py-3 font-medium whitespace-nowrap text-[var(--text-primary)]">
                            {p.method || "充值"}
                          </Table.Td>
                          <Table.Td className="px-4 py-3 text-right font-semibold whitespace-nowrap text-[var(--ok-text)] sm:px-6">
                            +¥ {formatMoney(p.amount)}
                          </Table.Td>
                        </Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </div>
              )}
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
