import { useState } from "react";
import { Paper, SegmentedControl } from "@mantine/core";
import { api, type ThemeMode } from "../lib/transport";
import { ThemeMenu } from "../app/ThemeMenu";
import { IconShieldCheck, IconWifi } from "../components/Icons";
import { ErrorBanner } from "../components/UI";
import { Button } from "../components/ui/button";
import { QRLoginPanel } from "./login/QRLoginPanel";
import { SMSLoginForm } from "./login/SMSLoginForm";
import { CookieLoginForm } from "./login/CookieLoginForm";
import { useQRLogin } from "./login/useQRLogin";
import { useSMSLogin } from "./login/useSMSLogin";
import { useCookieLogin } from "./login/useCookieLogin";

type LoginTab = "qr" | "sms" | "cookie";

const LOGIN_TABS: { value: LoginTab; label: string }[] = [
  { value: "qr", label: "微信扫码" },
  { value: "sms", label: "短信登录" },
  { value: "cookie", label: "导入凭证" },
];

interface LoginPageProps {
  onSuccess: () => void;
  onOpenWifi?: () => void;
  theme?: ThemeMode;
  onThemeChange?: (mode: ThemeMode) => void;
}

export function LoginPage({
  onSuccess,
  onOpenWifi,
  theme = "system",
  onThemeChange,
}: LoginPageProps) {
  const [tab, setTab] = useState<LoginTab>("qr");
  const qr = useQRLogin(tab === "qr", onSuccess);
  const sms = useSMSLogin(tab === "sms", onSuccess);
  const cookie = useCookieLogin(onSuccess);

  // A slow response belongs to the sign-in method that started it.
  const error = { qr: qr.error, sms: sms.error, cookie: cookie.error }[tab];
  const directClient = api.isDirectClient();

  return (
    <main
      className="apple-login-bg safe-bottom relative flex h-dvh flex-col items-center overflow-y-auto overscroll-none px-4 pb-4 sm:px-6"
      style={{ paddingTop: "calc(var(--safe-top) + max(1rem, var(--mygo-titlebar-height, 0px)))" }}
    >
      <div
        aria-hidden="true"
        className="app-drag-region fixed inset-x-0 top-0 z-0 h-14"
      />
      {onThemeChange && (
        <div
          className="app-no-drag fixed top-2.5 z-20 hidden sm:block"
          style={{ right: "calc(var(--mygo-titlebar-inset-right, 0px) + 1rem)" }}
        >
          <ThemeMenu
            theme={theme}
            onThemeChange={onThemeChange}
            triggerVariant="frosted"
            desktopSize={36}
          />
        </div>
      )}

      <Paper
        component="section"
        data-apple-card="true"
        radius={20}
        className="relative z-10 my-auto w-full max-w-[408px] p-4 sm:p-6"
      >
        {onThemeChange && (
          <div className="absolute top-3 right-3 sm:hidden">
            <ThemeMenu theme={theme} onThemeChange={onThemeChange} />
          </div>
        )}
        <header className="flex flex-col items-center text-center">
          <img
            src="/icon-192.png"
            alt=""
            width={48}
            height={48}
            className="size-12 rounded-xl shadow-[0_6px_18px_rgba(0,0,0,0.09)] ring-1 ring-black/6 dark:ring-white/12"
          />
          <h1 className="mt-3 text-2xl font-bold tracking-[-0.03em] text-[var(--text-primary)]">
            北科教务
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">统一身份认证登录</p>
        </header>

        <div className="mt-4">
          <SegmentedControl
            fullWidth
            size="sm"
            radius={999}
            aria-label="选择登录方式"
            value={tab}
            onChange={(next) => {
              const nextTab = next as LoginTab;
              if (nextTab === tab) return;
              if (nextTab !== "qr") qr.cancel();
              setTab(nextTab);
            }}
            data={LOGIN_TABS}
            styles={{
              label: { paddingBlock: "5px", fontSize: "13px" },
            }}
          />
        </div>

        {error && (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        )}

        <div className="mt-4 min-h-[248px]">
          {tab === "qr" && (
            <QRLoginPanel
              qr={qr.qr}
              statusText={qr.statusText}
              loading={qr.loading}
              expired={qr.expired}
              onRefresh={() => void qr.load()}
            />
          )}
          {tab === "sms" && <SMSLoginForm sms={sms} />}
          {tab === "cookie" && <CookieLoginForm cookie={cookie} />}
        </div>

        <footer className="mt-4 space-y-2 border-t border-[var(--border-subtle)] pt-4">
          <div className="flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <IconShieldCheck size={15} className="shrink-0 text-[var(--ok-text)]" />
            <span>
              {directClient
                ? "由本机直连学校，登录凭据加密保存在此设备"
                : "网页服务加密保存登录状态"}
            </span>
          </div>
          {onOpenWifi && (
            <div className="flex justify-center">
              <Button
                variant="ghost"
                size="sm"
                onClick={onOpenWifi}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--brand-ink)]"
              >
                <IconWifi size={14} />
                仅查看校园网状态
              </Button>
            </div>
          )}
        </footer>
      </Paper>
    </main>
  );
}
