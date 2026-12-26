import { useState } from "react";
import { ChevronDown, Wifi } from "lucide-react";
import type { WifiPortalStatus } from "../../lib/transport";
import { formatFlow, formatMinutes, formatMoney } from "../../lib/wifi";
import { Card, CopyButton } from "../../components/UI";
import { Button } from "../../components/ui/button";
import { IconRefresh } from "../../components/Icons";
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
              className="size-7 text-[var(--text-muted)]"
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
              className="size-7 text-[var(--text-muted)]"
            />
          </dd>
        </div>
      )}
    </dl>
  );

  if (compact) {
    return (
      <Card className="gateway space-y-3 px-5 py-3.5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            <span className="grid size-8.5 shrink-0 place-items-center rounded-xl bg-[var(--ok-soft)] text-[var(--ok-text)]">
              <Wifi size={16} />
            </span>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                本机校园网实时状态
              </h2>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ok-text)]">
                <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                校内网关已认证
              </span>
              {portal.account && (
                <span className="text-xs text-[var(--text-muted)] tabular-nums">
                  {portal.account}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((v) => !v)}
            >
              <span>连接详情</span>
              <ChevronDown
                size={14}
                className={cn("transition-transform", detailsOpen && "rotate-180")}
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

  return (
    <Card className="gateway space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-[var(--ok-soft)] text-[var(--ok-text)]">
            <Wifi size={19} />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
              本机校园网实时状态
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ok-text)]">
                <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                校内网关已认证
              </span>
              {portal.account && <span className="tabular-nums">{portal.account}</span>}
            </p>
          </div>
        </div>
        <Button variant="outline" size="sm" disabled={loading} onClick={onRefresh}>
          <IconRefresh size={14} className={loading ? "motion-safe:animate-spin" : ""} />
          {loading ? "刷新中" : "刷新网关"}
        </Button>
      </div>

      <dl className="grid grid-cols-2 gap-4 border-t border-[var(--border-subtle)] pt-4">
        <div>
          <dt className="text-xs font-medium text-[var(--text-muted)]">当前余额</dt>
          <dd className="mt-1 text-2xl font-bold tracking-tight text-[var(--brand-ink)] tabular-nums">
            ¥ {formatMoney(portal.balanceYuan)}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-[var(--text-muted)]">IPv4 已用流量</dt>
          <dd className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
            {formatFlow(portal.flowV4Mb)}
          </dd>
        </div>
      </dl>

      <div>
        <button
          type="button"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((v) => !v)}
          className="flex min-h-9 w-full items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <span>连接详情</span>
          <ChevronDown
            size={15}
            className={cn("text-[var(--text-muted)] transition-transform", detailsOpen && "rotate-180")}
          />
        </button>
        {detailsOpen && <div className="pt-2">{detailFields}</div>}
      </div>
    </Card>
  );
}
