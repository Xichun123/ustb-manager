import { Alert } from "@mantine/core";
import { Badge, Card, ErrorBanner, SkeletonList } from "../components/UI";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Button } from "../components/ui/button";
import { IconRefresh } from "../components/Icons";
import { WifiPortalCard } from "./wifi/WifiPortalCard";
import { WifiLoginCard } from "./wifi/WifiLoginCard";
import { WifiDashboardView } from "./wifi/WifiDashboardView";
import { useWifiSession } from "./wifi/useWifiSession";

export interface WifiPageProps {
  defaultAccount?: string;
  authenticated?: boolean;
  onOpenLogin?: () => void;
}

export function WifiPage({
  defaultAccount = "",
  authenticated,
  onOpenLogin,
}: WifiPageProps) {
  const s = useWifiSession(defaultAccount);

  const errorRetry = s.dash
    ? () => void s.refreshDashboard()
    : !s.challenge && !s.challengeLoading
      ? () => void s.refreshCaptcha()
      : undefined;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <h1>校园网</h1>
          {s.dash && (
            <Badge tone="brand">
              {s.dash.mode === "webvpn" ? "校外 WebVPN" : "校内直连"}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {s.dash && (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={s.refreshing}
                onClick={() => void s.refreshDashboard()}
              >
                <IconRefresh
                  size={14}
                  className={s.refreshing ? "motion-safe:animate-spin" : ""}
                />
                {s.refreshing ? "刷新中" : "刷新"}
              </Button>
              {s.wifiSaved && (
                <Button variant="ghost" size="sm" onClick={() => void s.forgetSaved()}>
                  忘记密码
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => void s.logout()}>
                退出校园网
              </Button>
            </>
          )}
          {authenticated === false && onOpenLogin && (
            <Button variant="outline" size="sm" onClick={onOpenLogin}>
              登录教务
            </Button>
          )}
        </div>
      </header>

      <div
        className={
          !s.dash && s.portal?.reachable && s.portal.authenticated
            ? "wifi-login"
            : "space-y-5"
        }
      >
        {s.portal?.reachable && s.portal.authenticated && (
          <WifiPortalCard
            portal={s.portal}
            compact={Boolean(s.dash)}
            loading={s.portalLoading}
            onRefresh={() => void s.loadPortal()}
          />
        )}

        {s.error && <ErrorBanner message={s.error} onRetry={errorRetry} />}
        {s.notice && (
          <Alert
            role="status"
            variant="light"
            color="green"
            radius={16}
            className="border border-[var(--ok-border)] bg-[var(--ok-soft)] px-4 py-3 text-sm text-[var(--ok-text)]"
            styles={{ message: { color: "inherit", fontWeight: 500 } }}
          >
            {s.notice}
          </Alert>
        )}

        {s.loading ? (
          <Card className="p-0!">
            <SkeletonList rows={4} label="正在同步校园网状态…" />
          </Card>
        ) : !s.dash ? (
          <WifiLoginCard
            preferMode={s.preferMode}
            account={s.account}
            password={s.password}
            captcha={s.captcha}
            remember={s.remember}
            wifiSaved={s.wifiSaved}
            savedAccount={s.savedAccount}
            runtimeMode={s.runtimeMode}
            challenge={s.challenge}
            challengeLoading={s.challengeLoading}
            submitting={s.submitting}
            onModeChange={s.changeMode}
            onAccountChange={s.setAccount}
            onPasswordChange={s.setPassword}
            onCaptchaChange={s.setCaptcha}
            onRememberChange={s.setRemember}
            onRefreshCaptcha={() => void s.refreshCaptcha()}
            onForgetSaved={() => void s.forgetSaved()}
            onSubmit={() => void s.login()}
          />
        ) : (
          <WifiDashboardView
            dash={s.dash}
            billYear={s.billYear}
            refreshing={s.refreshing}
            onBillYearChange={s.changeBillYear}
            onRefresh={() => void s.refreshDashboard()}
            onRequestUnbind={s.setPendingUnbind}
          />
        )}
      </div>

      {s.pendingUnbind && (
        <ConfirmDialog
          title="确认解绑设备"
          description="解绑后该设备需重新认证方可接入校园网，此操作不会自动重试。"
          detail={
            <div className="text-xs">
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                {s.pendingUnbind.name || "已绑定设备"}
              </div>
              <div className="mt-1 font-mono text-[var(--text-secondary)]">
                {s.pendingUnbind.mac}
              </div>
            </div>
          }
          variant="destructive"
          confirmLabel="确认解绑"
          busyLabel="正在解绑…"
          busy={s.unbinding}
          showCloseButton
          onCancel={() => {
            if (!s.unbinding) s.setPendingUnbind(null);
          }}
          onConfirm={() => void s.confirmUnbind()}
        />
      )}
    </div>
  );
}
