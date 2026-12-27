import { useState } from "react";
import { ActionIcon, Menu, Paper, SegmentedControl } from "@mantine/core";
import { Check, ShieldCheck, Wifi } from "lucide-react";
import { api, type ThemeMode } from "../lib/transport";
import { appearances } from "../lib/navigation";
import { cn } from "../lib/utils";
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
  const currentAppearance = appearances.find((a) => a.key === theme) ?? appearances[0];
  const AppearanceIcon = currentAppearance.icon;

  const renderThemeMenu = (mobile: boolean) =>
    onThemeChange ? (
      <Menu position="bottom-end" width={160} radius={14} shadow="lg" offset={8}>
        <Menu.Target>
          <ActionIcon
            variant={mobile ? "subtle" : "default"}
            color={mobile ? "gray" : undefined}
            size={mobile ? 34 : 36}
            radius={999}
            aria-label={`切换外观，当前${currentAppearance.label}`}
            className={
              mobile
                ? "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 text-[var(--text-secondary)] backdrop-blur-md hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            }
          >
            <AppearanceIcon size={16} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown className="p-1.5">
          {appearances.map(({ key, label, icon: Icon }) => {
            const active = theme === key;
            return (
              <Menu.Item
                key={key}
                onClick={() => onThemeChange(key)}
                leftSection={<Icon size={15} />}
                rightSection={
                  active ? <Check size={14} className="text-[var(--brand-ink)]" /> : null
                }
                className={cn(
                  "rounded-lg text-[13px] font-medium",
                  active
                    ? "bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                    : "text-[var(--text-primary)]"
                )}
              >
                {label}
              </Menu.Item>
            );
          })}
        </Menu.Dropdown>
      </Menu>
    ) : null;

  return (
    <main className="apple-login-bg safe-top safe-bottom relative flex h-dvh flex-col items-center overflow-y-auto overscroll-none px-4 py-3 sm:px-6">
      <div
        aria-hidden="true"
        className="app-drag-region fixed inset-x-0 top-0 z-10 h-14"
      />
      {onThemeChange && (
        <div className="app-no-drag fixed top-5 right-5 z-20 hidden sm:block">
          {renderThemeMenu(false)}
        </div>
      )}

      <Paper
        component="section"
        data-apple-card="true"
        radius={24}
        className="relative my-auto w-full max-w-[408px] p-5 sm:px-7 sm:py-5"
      >
        {onThemeChange && (
          <div className="absolute top-4 right-4 sm:hidden">{renderThemeMenu(true)}</div>
        )}
        <header className="flex flex-col items-center text-center">
          <img
            src="/icon-192.png"
            alt=""
            width={48}
            height={48}
            className="size-12 rounded-[14px] shadow-[0_6px_18px_rgba(0,0,0,0.09)] ring-1 ring-black/6 dark:ring-white/12"
          />
          <h1 className="mt-2.5 text-[22px] font-bold tracking-[-0.03em] text-[var(--text-primary)]">
            北科教务
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
            北京科技大学教务与校园网助手
          </p>
        </header>

        <div className="mt-3.5">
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
          <div className="mt-3">
            <ErrorBanner message={error} />
          </div>
        )}

        <div className="mt-3.5 min-h-[248px]">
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

        <footer className="mt-3.5 space-y-1.5 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <ShieldCheck size={15} className="shrink-0 text-[var(--ok-text)]" />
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
                <Wifi size={14} />
                仅查看校园网状态
              </Button>
            </div>
          )}
        </footer>
      </Paper>
    </main>
  );
}
