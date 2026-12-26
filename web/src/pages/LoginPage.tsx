import { useState } from "react";
import { ShieldCheck, Wifi } from "lucide-react";
import { api } from "../lib/transport";
import { ErrorBanner } from "../components/UI";
import { Button } from "../components/ui/button";
import { QRLoginPanel } from "./login/QRLoginPanel";
import { SMSLoginForm } from "./login/SMSLoginForm";
import { CookieLoginForm } from "./login/CookieLoginForm";
import { useQRLogin } from "./login/useQRLogin";
import { useSMSLogin } from "./login/useSMSLogin";
import { useCookieLogin } from "./login/useCookieLogin";

type LoginTab = "qr" | "sms" | "cookie";

const LOGIN_TABS = [
  ["qr", "微信扫码"],
  ["sms", "短信登录"],
  ["cookie", "导入凭证"],
] as const satisfies readonly (readonly [LoginTab, string])[];

interface LoginPageProps {
  onSuccess: () => void;
  onOpenWifi?: () => void;
}

export function LoginPage({ onSuccess, onOpenWifi }: LoginPageProps) {
  const [tab, setTab] = useState<LoginTab>("qr");
  const qr = useQRLogin(tab === "qr", onSuccess);
  const sms = useSMSLogin(tab === "sms", onSuccess);
  const cookie = useCookieLogin(onSuccess);

  // A slow response belongs to the sign-in method that started it.
  const error = { qr: qr.error, sms: sms.error, cookie: cookie.error }[tab];
  const directClient = api.isDirectClient();

  return (
    <main className="login-page safe-top safe-bottom relative isolate flex min-h-dvh bg-background">
      <img
        src="/campus-autumn.webp"
        alt=""
        decoding="async"
        fetchPriority="high"
        className="login-campus absolute inset-0 -z-10 w-full object-cover"
      />
      <section className="login-panel w-full max-w-[27rem] rounded-3xl border bg-card p-5 sm:p-8">
        <header className="flex items-center gap-3">
          <img
            src="/icon-192.png"
            alt=""
            width={48}
            height={48}
            className="size-12 rounded-xl shadow-sm"
          />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">北科教务</h1>
            <p className="mt-0.5 text-xs text-muted-foreground">北京科技大学教务与校园网助手</p>
          </div>
        </header>
        <div role="group" aria-label="选择登录方式" className="line-tabs mt-6 grid grid-cols-3">
          {LOGIN_TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-current={tab === key ? "true" : undefined}
              onClick={() => {
                if (key === tab) return;
                if (key !== "qr") qr.cancel();
                setTab(key);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {error && (
          <div className="mt-4">
            <ErrorBanner message={error} />
          </div>
        )}

        <div className="mt-5 min-h-[300px]">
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

        <footer className="mt-4 space-y-2.5 border-t pt-4">
          <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <ShieldCheck size={16} className="shrink-0 text-[var(--ok-text)]" />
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
      </section>
    </main>
  );
}
