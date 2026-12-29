import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type RuntimeInfo,
  type ThemeMode,
  type UserProfile,
} from "../lib/transport";
import { Card, ErrorBanner, SectionTitle, Skeleton } from "../components/UI";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Button } from "../components/ui/button";
import {
  IconCheck,
  IconChevronRight,
  IconDownload,
  IconShieldCheck,
} from "../components/Icons";
import { appearances, services, type RouteKey } from "../lib/navigation";
import { cn } from "../lib/utils";

export interface ProfilePageProps {
  theme: ThemeMode;
  onThemeChange: (t: ThemeMode) => void;
  onNavigate: (r: RouteKey) => void;
  onLogout: () => void;
  onSessionExpired?: () => void;
  runtimeMode?: string;
  onOpenDownload?: () => void;
}

export function ProfilePage({
  theme,
  onThemeChange,
  onNavigate,
  onLogout,
  onSessionExpired,
  runtimeMode,
  onOpenDownload,
}: ProfilePageProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setProfileError(null);

    void api
      .getProfile({ signal: controller.signal })
      .then((record) => {
        if (active) setProfile(record);
      })
      .catch((cause) => {
        if (!active || isAbortError(cause)) return;
        if (isSessionExpiredError(cause)) {
          onSessionExpired?.();
          return;
        }
        setProfile(null);
        setProfileError(getErrorMessage(cause, "暂时无法读取个人档案"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    if (!runtimeMode) {
      void api
        .getRuntimeInfo({ signal: controller.signal })
        .then((info) => {
          if (active) setRuntime(info);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      controller.abort();
    };
  }, [attempt, onSessionExpired, runtimeMode]);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await api.logoutByyt();
      onLogout();
    } catch (cause) {
      setLogoutError(getErrorMessage(cause, "退出失败，请重试"));
      setLoggingOut(false);
    }
  }

  const effectiveMode =
    runtimeMode ?? runtime?.mode ?? (api.isDirectClient() ? "client-direct" : "web-server");
  const direct = effectiveMode === "client-direct";

  return (
    <div className="space-y-5 sm:space-y-6">
      <header>
        <h1>我的</h1>
      </header>

      <Card className="flex items-center gap-4 sm:gap-5">
        {loading ? (
          <div role="status" aria-busy="true" className="flex w-full items-center gap-4">
            <span className="sr-only">正在读取个人档案…</span>
            <Skeleton className="size-16 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-3.5 w-56 max-w-full" />
            </div>
          </div>
        ) : profile ? (
          <>
            <div className="grid size-16 shrink-0 place-items-center rounded-full bg-[var(--brand-soft)] text-lg font-bold text-[var(--brand-ink)] sm:size-[4.5rem] sm:text-xl">
              {profile.name?.slice(-2) || "我"}
            </div>
            <div className="min-w-0">
              <h2 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
                {profile.name || "已登录学生"}
              </h2>
              <p className="mt-1 text-sm text-[var(--text-secondary)] tabular-nums">
                {[profile.studentId, profile.grade && `${profile.grade} 级`]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                {[profile.college, profile.major, profile.className].filter(Boolean).join(" · ")}
              </p>
            </div>
          </>
        ) : (
          <div className="w-full">
            <ErrorBanner
              message={profileError || "暂时无法读取个人档案"}
              onRetry={() => setAttempt((n) => n + 1)}
            />
          </div>
        )}
      </Card>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-5">
          <Card>
            <SectionTitle title="外观设置" />
            <div
              role="group"
              aria-label="选择外观主题"
              className="grid grid-cols-3 gap-2.5 sm:gap-3.5"
            >
              {appearances.map(({ key, label, icon: Icon }) => {
                const active = theme === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onThemeChange(key)}
                    className={cn(
                      "flex min-w-0 flex-col gap-2.5 rounded-2xl border-[1.5px] p-2.5 text-xs transition-[border-color,background-color,color] duration-150 ease-out",
                      active
                        ? "border-[var(--brand)] bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                        : "border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "theme-sample",
                        key === "system"
                          ? "sample-system"
                          : key === "light"
                            ? "sample-light"
                            : "sample-dark"
                      )}
                    />
                    <span className="flex w-full items-center justify-center gap-1">
                      <Icon size={14} className="hidden shrink-0 sm:inline" />
                      <span>{label}</span>
                      {active && <IconCheck size={13} className="shrink-0" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card>
            <SectionTitle title="连接与数据保护" />
            <div className="flex items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--ok-soft)] text-[var(--ok-text)]">
                <IconShieldCheck size={18} />
              </span>
              <div className="text-sm leading-relaxed">
                <p className="font-semibold text-[var(--text-primary)]">
                  {direct ? "本地直连" : "网页服务"}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-muted)]">
                  {direct
                    ? "当前设备直接连接学校系统，登录凭据加密保存在本机。"
                    : "网页服务加密保存登录状态。退出后会清理当前会话与离线缓存。"}
                </p>
              </div>
            </div>
            <div className="mt-5 flex flex-col gap-3.5 border-t border-[var(--border-subtle)] pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
              {!direct && onOpenDownload && (
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full sm:w-auto"
                  onClick={onOpenDownload}
                >
                  <IconDownload size={15} />
                  下载多端客户端
                </Button>
              )}
              <Button
                variant="outline"
                size="lg"
                className="w-full border-[var(--danger-border)] bg-[var(--danger-soft)]/55 text-[var(--danger-text)] hover:bg-[var(--danger-soft)] sm:w-auto"
                onClick={() => {
                  setLogoutError(null);
                  setConfirmLogout(true);
                }}
              >
                <LogOut size={15} />
                退出教务登录
              </Button>
            </div>
          </Card>
        </div>

        <Card className="overflow-hidden p-0!">
          <div className="border-b border-[var(--border-subtle)] px-5 py-4 sm:px-6">
            <SectionTitle title="全部教务服务" />
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {services.map(({ key, icon: Icon, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => onNavigate(key)}
                className="flex min-h-13.5 w-full items-center gap-3.5 px-5 text-left text-sm font-medium text-[var(--text-primary)] transition-colors duration-150 ease-out hover:bg-[var(--bg-subtle)]/75 hover:text-[var(--brand-ink)] sm:px-6"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-[var(--brand-soft)] text-[var(--brand-ink)]">
                  <Icon size={16} />
                </span>
                <span>{label}</span>
                <IconChevronRight size={15} className="ml-auto text-[var(--text-muted)]" />
              </button>
            ))}
          </div>
        </Card>
      </div>

      {confirmLogout && (
        <ConfirmDialog
          title="退出教务登录？"
          description="将清除当前账号的教务会话和离线缓存。再次查看课表时需要重新登录。"
          variant="destructive"
          confirmLabel="确认退出"
          busyLabel="正在退出…"
          busy={loggingOut}
          error={logoutError}
          onCancel={() => {
            if (!loggingOut) setConfirmLogout(false);
          }}
          onConfirm={() => void handleLogout()}
        />
      )}
    </div>
  );
}
