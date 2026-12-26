import { useEffect, useState } from "react";
import { api, type RuntimeInfo, type ThemeMode, type UserProfile } from "../lib/transport";
import { Check, ChevronRight, LogOut, ShieldCheck } from "lucide-react";
import { Card, ErrorBanner, Modal, SectionTitle } from "../components/UI";
import { Button } from "../components/ui/button";
import { DialogTitle } from "../components/ui/dialog";
import { appearances, services, type RouteKey } from "../lib/navigation";
import { cn } from "../lib/utils";

export function ProfilePage({
  theme,
  onThemeChange,
  onNavigate,
  onLogout,
}: {
  theme: ThemeMode;
  onThemeChange: (t: ThemeMode) => void;
  onNavigate: (r: RouteKey) => void;
  onLogout: () => void;
}) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [runtime, setRuntime] = useState<RuntimeInfo | null>(null);

  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    setLoading(true);
    void api
      .getProfile()
      .then((record) => {
        if (active) setProfile(record);
      })
      .catch(() => {
        if (active) setProfile(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    void api
      .getRuntimeInfo()
      .then((info) => {
        if (active) setRuntime(info);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [attempt]);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setError(undefined);
    try {
      await api.logoutByyt();
      onLogout();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "退出失败，请重试");
      setLoggingOut(false);
    }
  }

  const direct = runtime ? runtime.mode === "client-direct" : api.isDirectClient();
  return (
    <div className="space-y-5">
      <h1>我的</h1>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-5">
          <Card className="flex items-center gap-4">
            {loading ? (
              <p role="status" className="text-sm text-muted-foreground">
                正在读取个人档案…
              </p>
            ) : profile ? (
              <>
                <div className="grid size-14 shrink-0 place-items-center rounded-full bg-secondary text-lg font-semibold text-secondary-foreground sm:size-16">
                  {profile.name?.slice(-2) || "我"}
                </div>
                <div className="min-w-0">
                  <h2 className="text-lg font-bold">{profile.name || "已登录学生"}</h2>
                  <p className="mt-1 text-sm text-[var(--text-secondary)]">
                    {[profile.studentId, profile.grade && profile.grade + " 级"].filter(Boolean).join(" · ")}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {[profile.college, profile.major, profile.className].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </>
            ) : (
              <ErrorBanner message="暂时无法读取个人档案" onRetry={() => setAttempt((n) => n + 1)} />
            )}
          </Card>
          <Card>
            <SectionTitle title="外观设置" />
            <div role="group" aria-label="选择外观主题" className="grid grid-cols-3 gap-2 sm:gap-3">
              {appearances.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={theme === key}
                  onClick={() => onThemeChange(key)}
                  className="flex min-w-0 flex-col gap-2 rounded-xl border p-2 text-xs text-[var(--text-secondary)] hover:bg-muted aria-pressed:border-ring aria-pressed:bg-secondary aria-pressed:font-semibold aria-pressed:text-secondary-foreground"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "theme-sample",
                      key === "system" ? "sample-system" : key === "light" ? "sample-light" : "sample-dark"
                    )}
                  />
                  <span className="flex w-full items-center justify-center gap-1.5">
                    <Icon size={15} className="hidden sm:inline" />
                    {label}
                    {theme === key && <Check size={14} className="hidden sm:inline" />}
                  </span>
                </button>
              ))}
            </div>
          </Card>
          <Card>
            <SectionTitle title="连接与数据保护" />
            <div className="flex items-start gap-3">
              <ShieldCheck size={20} className="shrink-0 text-[var(--ok-text)]" />
              <div className="text-sm leading-relaxed">
                <p className="font-semibold">{direct ? "本地直连" : "网页服务"}</p>
                <p className="mt-1 text-muted-foreground">
                  {direct
                    ? "当前设备直接连接学校系统，登录凭据加密保存在本机。"
                    : "网页服务加密保存登录状态。退出后会清理当前会话与离线缓存。"}
                </p>
              </div>
            </div>
            <div className="mt-5 border-t pt-4">
              <Button
                variant="outline"
                className="w-full text-[var(--danger-text)] sm:w-auto"
                onClick={() => {
                  setError(undefined);
                  setConfirmLogout(true);
                }}
              >
                <LogOut size={16} />
                退出教务登录
              </Button>
            </div>
          </Card>
        </div>
        <Card>
          <SectionTitle title="教务服务" />
          <div className="divide-y">
            {services.map(({ key, icon: Icon, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => onNavigate(key)}
                className="flex min-h-14 w-full items-center gap-3 text-left text-sm font-medium hover:text-secondary-foreground"
              >
                <Icon size={19} className="shrink-0 text-secondary-foreground" />
                {label}
                <ChevronRight size={16} className="ml-auto text-muted-foreground" />
              </button>
            ))}
          </div>
        </Card>
      </div>
      {confirmLogout && (
        <Modal busy={loggingOut} onClose={() => setConfirmLogout(false)} className="space-y-4">
          <DialogTitle className="text-lg font-semibold">退出教务登录？</DialogTitle>
          <p className="text-sm text-[var(--text-secondary)]">
            将清除当前账号的教务会话和离线缓存。再次查看课表时需要重新登录。
          </p>
          {error && <ErrorBanner message={error} />}
          <div className="grid grid-cols-2 gap-3">
            <Button variant="outline" disabled={loggingOut} onClick={() => setConfirmLogout(false)}>
              取消
            </Button>
            <Button variant="destructive" disabled={loggingOut} onClick={handleLogout}>
              {loggingOut ? "正在退出…" : "确认退出"}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
