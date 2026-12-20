import { useEffect, useState } from "react";
import { api, type RuntimeInfo, type ThemeMode, type UserProfile } from "../lib/transport";
import { Badge, Card, SectionTitle } from "../components/UI";
import {
  IconCalendar,
  IconChevronRight,
  IconExam,
  IconMonitor,
  IconMoon,
  IconNotice,
  IconProgress,
  IconSelection,
  IconShield,
  IconSun,
} from "../components/Icons";
import type { RouteKey } from "./TodayPage";

const MOBILE_SERVICES: { key: RouteKey; label: string; icon: typeof IconExam }[] = [
  { key: "exams", label: "考试安排", icon: IconExam },
  { key: "notices", label: "通知公告", icon: IconNotice },
  { key: "calendar", label: "月度校历", icon: IconCalendar },
  { key: "progress", label: "培养方案", icon: IconProgress },
  { key: "selection", label: "选课中心", icon: IconSelection },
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
    <div className="space-y-3.5 lg:max-w-4xl lg:space-y-5">
      <header>
        <h1 className="text-xl font-semibold leading-snug text-[var(--text-primary)]">我的</h1>
      </header>

      {/* Student Identity Card */}
      <Card>
        <div className="flex items-start gap-3.5 sm:gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0C2C5E] text-base font-semibold text-[#F3C252] shadow-xs ring-1 ring-black/10 dark:bg-[#193A70] dark:ring-white/12 sm:h-13 sm:w-13">
            {profile?.name ? profile.name.slice(-2) : "U"}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold text-[var(--text-primary)]">
                {profile?.name || "已登录学生"}
              </span>
              {profile?.grade && <Badge tone="gold">{profile.grade} 级</Badge>}
            </div>
            <div className="mt-0.5 font-mono text-xs text-[var(--text-secondary)] tabular-nums">
              {profile?.studentId || "—"}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-relaxed text-[var(--text-muted)]">
              {[profile?.college, profile?.major, profile?.className]
                .filter(Boolean)
                .map((part, idx) => (
                  <span key={part} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    {idx > 0 && <span aria-hidden="true">·</span>}
                    <span>{part}</span>
                  </span>
                ))}
            </div>
          </div>
        </div>
      </Card>

      {/* Appearance Theme Segmented Control */}
      <Card>
        <SectionTitle title="外观主题" subtitle="切换浅色、深色或自动跟随系统设置" />
        <div
          role="group"
          aria-label="选择外观主题"
          className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-1"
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
                onClick={() => onThemeChange(mode)}
                className={`flex min-h-9.5 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-[background-color,color,box-shadow] duration-150 ${
                  active
                    ? "bg-[var(--bg-segment-active)] font-semibold text-[var(--brand-ink)] shadow-xs ring-1 ring-[var(--border-subtle)] dark:ring-[var(--border-strong)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Mobile-only Grouped Services List */}
      <Card className="overflow-hidden p-0! md:hidden">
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
                className="flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left text-sm font-medium text-[var(--text-primary)] active:bg-[var(--bg-subtle)]"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-ink)]">
                    <Icon size={15} />
                  </span>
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
