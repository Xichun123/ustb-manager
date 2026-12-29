import { useState } from "react";
import type { WifiPortalStatus } from "../../lib/transport";
import { formatFlow, formatMinutes, formatMoney } from "../../lib/wifi";
import { Card, CopyButton } from "../../components/UI";
import { Button } from "../../components/ui/button";
import { IconChevronDown, IconRefresh, IconWifi } from "../../components/Icons";
import { cn } from "../../lib/utils";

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
  const [detailsOpen, setDetailsOpen] = useState(false);

  const detailFields = (
    <dl className="grid gap-3 border-t border-[var(--border-subtle)] pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <dt className="text-[var(--text-muted)]">累计时长</dt>
        <dd className="mt-0.5 font-medium text-[var(--text-primary)] tabular-nums">
          {formatMinutes(portal.timeMinutes)}
        </dd>
      </div>
      <div>
        <dt className="text-[var(--text-muted)]">IPv6 流量</dt>
        <dd className="mt-0.5 font-medium text-[var(--text-primary)] tabular-nums">
          {formatFlow(portal.flowV6Mb)}
        </dd>
      </div>
      {portal.ipv4 && (
        <div>
          <dt className="text-[var(--text-muted)]">校内 IPv4</dt>
          <dd className="mt-0.5 flex items-center gap-1 break-all font-mono font-medium text-[var(--text-primary)]">
            <span>{portal.ipv4}</span>
            <CopyButton
              text={portal.ipv4}
              ariaLabel={`复制 IPv4 ${portal.ipv4}`}
              variant="ghost"
              size="icon"
              className="text-[var(--text-muted)] max-md:-my-2 md:size-7 md:min-h-7 md:min-w-7"
            />
          </dd>
        </div>
      )}
      {portal.ipv6 && (
        <div>
          <dt className="text-[var(--text-muted)]">校内 IPv6</dt>
          <dd className="mt-0.5 flex items-center gap-1 break-all font-mono font-medium text-[var(--text-primary)]">
            <span>{portal.ipv6}</span>
            <CopyButton
              text={portal.ipv6}
              ariaLabel="复制校内 IPv6"
              variant="ghost"
              size="icon"
              className="text-[var(--text-muted)] max-md:-my-2 md:size-7 md:min-h-7 md:min-w-7"
            />
          </dd>
        </div>
      )}
    </dl>
  );

  return (
    <Card className="space-y-3 px-4 py-3.5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--ok-soft)] text-[var(--ok-text)]">
            <IconWifi size={17} />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold leading-snug text-[var(--text-primary)]">
              本机校园网实时状态
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ok-text)]">
                <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                校内网关已认证
              </span>
              {portal.account && <span className="tabular-nums">{portal.account}</span>}
            </p>
          </div>
        </div>

        {!compact && (
          <dl className="flex items-center gap-5 text-xs tabular-nums">
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">当前余额</dt>
              <dd className="mt-0.5 text-sm font-bold leading-none text-[var(--brand-ink)]">
                ¥ {formatMoney(portal.balanceYuan)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-[var(--text-muted)]">IPv4 已用</dt>
              <dd className="mt-0.5 text-sm font-semibold leading-none text-[var(--text-primary)]">
                {formatFlow(portal.flowV4Mb)}
              </dd>
            </div>
          </dl>
        )}

        <div className="flex shrink-0 items-center gap-2.5">
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={detailsOpen}
            onClick={() => setDetailsOpen((v) => !v)}
          >
            <span>连接详情</span>
            <IconChevronDown
              size={14}
              className={cn(
                "transition-transform duration-150 ease-out",
                detailsOpen && "rotate-180"
              )}
            />
          </Button>
          <Button variant="outline" size="sm" disabled={loading} onClick={onRefresh}>
            <IconRefresh size={14} className={loading ? "motion-safe:animate-spin" : ""} />
            {loading ? "刷新中" : "刷新网关"}
          </Button>
        </div>
      </div>
      {detailsOpen && detailFields}
    </Card>
  );
}
