import { ChevronDown, Wifi } from "lucide-react";
import type { WifiPortalStatus } from "../../lib/transport";
import { formatFlow, formatMinutes, formatMoney } from "../../lib/wifi";
import { Card, CopyButton } from "../../components/UI";
import { Button } from "../../components/ui/button";
import { IconRefresh } from "../../components/Icons";

export interface WifiPortalCardProps {
  portal: WifiPortalStatus;
  compact: boolean;
  loading: boolean;
  onRefresh: () => void;
}

export function WifiPortalCard({
  portal,
  compact,
  loading,
  onRefresh,
}: WifiPortalCardProps) {
  return (
    <Card className="gateway space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="hidden size-10 place-items-center rounded-xl bg-[var(--ok-soft)] text-[var(--ok-text)] sm:grid">
            <Wifi size={20} />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold">本机校园网实时状态</h2>
            <p className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="font-medium text-[var(--ok-text)]">校内网关已认证</span>
              {portal.account && <span>{portal.account}</span>}
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" disabled={loading} onClick={onRefresh}>
          <IconRefresh size={14} className={loading ? "motion-safe:animate-spin" : ""} />
          {loading ? "刷新中" : "刷新网关"}
        </Button>
      </div>
      {!compact && (
        <dl className="grid grid-cols-2 gap-3 border-t pt-4">
          <div>
            <dt className="text-xs text-muted-foreground">当前余额</dt>
            <dd className="mt-1 text-xl font-bold text-secondary-foreground sm:text-2xl">
              ¥ {formatMoney(portal.balanceYuan)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">IPv4 已用流量</dt>
            <dd className="mt-1 text-xl font-bold sm:text-2xl">
              {formatFlow(portal.flowV4Mb)}
            </dd>
          </div>
        </dl>
      )}
      <details className="group border-t pt-2 text-xs text-[var(--text-secondary)]">
        <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 font-medium">
          连接详情 <ChevronDown size={16} className="transition-transform group-open:rotate-180" />
        </summary>
        <dl className="grid gap-3 pt-2 sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">累计时长</dt>
            <dd>{formatMinutes(portal.timeMinutes)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">IPv6 流量</dt>
            <dd>{formatFlow(portal.flowV6Mb)}</dd>
          </div>
          {portal.ipv4 && (
            <div>
              <dt className="text-muted-foreground">校内 IPv4</dt>
              <dd className="flex items-center gap-1 break-all font-mono">
                <span>{portal.ipv4}</span>
                <CopyButton
                  text={portal.ipv4}
                  ariaLabel={`复制 IPv4 ${portal.ipv4}`}
                  variant="ghost"
                  size="icon"
                  className="size-7 text-[var(--text-muted)]"
                />
              </dd>
            </div>
          )}
          {portal.ipv6 && (
            <div>
              <dt className="text-muted-foreground">校内 IPv6</dt>
              <dd className="flex items-center gap-1 break-all font-mono">
                <span>{portal.ipv6}</span>
                <CopyButton
                  text={portal.ipv6}
                  ariaLabel="复制校内 IPv6"
                  variant="ghost"
                  size="icon"
                  className="size-7 text-[var(--text-muted)]"
                />
              </dd>
            </div>
          )}
        </dl>
      </details>
    </Card>
  );
}
