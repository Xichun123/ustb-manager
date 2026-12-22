import { useEffect, useState } from "react";
import { api, type RuntimeInfo, type ThemeMode, type UserProfile } from "../lib/transport";
import { Badge, Card, SectionTitle } from "../components/UI";
import {
  IconChevronRight,
  IconMonitor,
  IconMoon,
  IconServiceCalendar,
  IconServiceExam,
  IconServiceNotice,
  IconServiceProgress,
  IconServiceSelection,
  IconShield,
  IconSun,
} from "../components/Icons";
import type { RouteKey } from "./TodayPage";

const MOBILE_SERVICES: { key: RouteKey; label: string; icon: typeof IconServiceExam }[] = [
  { key: "exams", label: "考试安排", icon: IconServiceExam },
  { key: "notices", label: "通知公告", icon: IconServiceNotice },
  { key: "calendar", label: "月度校历", icon: IconServiceCalendar },
  { key: "progress", label: "培养方案", icon: IconServiceProgress },
  { key: "selection", label: "选课中心", icon: IconServiceSelection },
];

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

  useEffect(() => {
    void api.getProfile().then(setProfile).catch(() => {});
    void api.getRuntimeInfo().then(setRuntime).catch(() => {});
  }, []);

  const handleLogout = async () => {
    if (!window.confirm("确认退出当前教务登录并清理本地离线缓存吗？")) return;
    await api.logoutByyt();
    onLogout();
  };

  return (
    <div className="profile-grid grid gap-4 lg:grid-cols-2 lg:items-start lg:gap-5">
      <header className="lg:col-span-2">
        <h1 className="text-xl font-semibold leading-snug text-[var(--text-primary)]">我的</h1>
      </header>

      {/* Student Identity Card */}
      <Card>
        <div className="flex items-start gap-3.5 sm:gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--brand-soft)] text-base font-semibold text-[var(--brand-ink)] sm:h-13 sm:w-13">
            {profile?.name ? profile.name.slice(-2) : "U"}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold text-[var(--text-primary)]">
                {profile?.name || "已登录学生"}
              </span>
              {profile?.grade && <Badge tone="brand">{profile.grade} 级</Badge>}
            </div>
            <div className="mt-0.5 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
              {profile?.studentId || "—"}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-relaxed text-[var(--text-muted)]">
              {[profile?.college, profile?.major, profile?.className]
                .filter(Boolean)
                .map((part, idx) => (
                  <span key={part} className="inline-flex items-center gap-1.5 break-words">
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    <span>{part}</span>
                  </span>
                ))}
            </div>
          </div>
        </div>
      </Card>

      {/* Appearance Theme Selector (Stitch 04.05 / 07.02 flat 3-card selector) */}
      <Card>
        <SectionTitle title="外观设置" />
        <div
          role="group"
          aria-label="选择外观主题"
          className="theme-options grid divide-y divide-[var(--border-subtle)] md:grid-cols-3 md:gap-2 md:divide-none"
        >
          {(
            [
              ["system", "跟随系统", IconMonitor],
              ["light", "浅色", IconSun],
              ["dark", "深色", IconMoon],
            ] as const
          ).map(([mode, label, Icon]) => {
            const active = theme === mode;
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                onClick={() => onThemeChange(mode)}
                className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-xs transition-[background-color,color,border-color] duration-150 sm:flex-row sm:gap-1.5 ${
                  active
                    ? "border-[var(--brand)] bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon size={16} />
                <span>{label}</span>
                {active && <span aria-hidden="true" className="ml-auto md:hidden">✓</span>}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Mobile-only Grouped Services List */}
      <Card className="overflow-hidden p-0! lg:col-start-2 lg:row-span-2 lg:row-start-2">
        <div className="border-b border-[var(--border-subtle)] px-4 py-2.5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">教务服务</h2>
        </div>
        <div className="divide-y divide-[var(--border-subtle)]">
          {MOBILE_SERVICES.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigate(item.key)}
                className="flex min-h-12 w-full items-center justify-between gap-3 px-4 text-left text-sm font-medium text-[var(--text-primary)] active:bg-[var(--bg-subtle)]"
              >
                <span className="flex items-center gap-3">
                  <Icon size={20} className="shrink-0" />
                  <span>{item.label}</span>
                </span>
                <IconChevronRight size={16} className="text-[var(--text-muted)]" />
              </button>
            );
          })}
        </div>
      </Card>

      {/* Connection & Privacy + Compact Logout */}
      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <IconShield size={18} className="mt-0.5 shrink-0 text-[var(--brand-ink)]" />
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">连接方式与数据保护</h2>
              <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                {runtime?.mode === "client-direct"
                  ? "所有教务与校园网查询均由本机直接发往学校服务器，登录凭据与离线课表仅加密保存在当前设备。"
                  : "由轻量网页服务代为加密保管登录状态，退出后会立即清理当前会话与离线缓存。"}
              </p>
            </div>
          </div>
          <Badge tone="brand" className="shrink-0">
            {runtime?.mode === "client-direct" ? "本地直连" : "网页服务"}
          </Badge>
        </div>

        <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3.5">
          <button
            type="button"
            onClick={handleLogout}
            className="min-h-10 w-full rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-5 text-sm font-medium text-[var(--danger-text)] transition-[filter] duration-150 hover:brightness-95 sm:w-auto"
          >
            退出教务登录
          </button>
        </div>
      </Card>
    </div>
  );
}
