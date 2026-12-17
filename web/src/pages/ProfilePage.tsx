import { useEffect, useState } from "react";
import { api, type RuntimeInfo, type ThemeMode, type UserProfile } from "../lib/transport";
import { Badge, Card, SectionTitle } from "../components/UI";
import type { RouteKey } from "./TodayPage";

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
    <div className="space-y-5">
      <h1 className="text-xl font-semibold tracking-tight">我的</h1>

      <Card>
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-base font-semibold text-white">
            {profile?.name ? profile.name.slice(-2) : "U"}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold">{profile?.name || "已登录学生"}</span>
              {profile?.grade && <Badge tone="indigo">{profile.grade}</Badge>}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {profile?.studentId || "—"}
            </div>
            <div className="mt-0.5 truncate text-xs text-slate-400">
              {[profile?.college, profile?.major, profile?.className].filter(Boolean).join(" · ")}
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <SectionTitle title="外观主题" subtitle="支持浅色、深色与跟随系统" />
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["system", "跟随系统"],
              ["light", "浅色"],
              ["dark", "深色"],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => onThemeChange(mode)}
              className={`rounded-xl border py-2 text-xs font-medium transition ${
                theme === mode
                  ? "border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </Card>

      <Card>
        <SectionTitle title="教务服务" />
        <div className="grid grid-cols-2 gap-2 text-xs">
          {(
            [
              ["exams", "考试安排"],
              ["notices", "通知公告"],
              ["calendar", "月度校历"],
              ["progress", "培养方案与警示"],
              ["selection", "动态选课中心"],
            ] as const
          ).map(([r, label]) => (
            <button
              key={r}
              type="button"
              onClick={() => onNavigate(r)}
              className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-left font-medium hover:border-indigo-300 hover:bg-indigo-50/30 dark:border-slate-800"
            >
              {label}
            </button>
          ))}
        </div>
      </Card>

      <Card>
        <SectionTitle title="连接方式与隐私" />
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>当前运行形态</span>
          <Badge tone="indigo">
            {runtime?.mode === "client-direct" ? "客户端本地直连学校" : "轻量网页服务"}
          </Badge>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-400">
          {runtime?.mode === "client-direct"
            ? "所有教务与校园网请求直接由本机发往学校服务器，凭据加密存储在本地 SQLite 数据库中。"
            : "会话 Cookie 经 AES-256-GCM 加密保存在轻量服务端，浏览器仅持有 HttpOnly 会话标识。"}
        </p>
      </Card>

      <button
        type="button"
        onClick={handleLogout}
        className="w-full rounded-2xl border border-rose-200 bg-white py-3 text-sm font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-[#131924] dark:text-rose-400"
      >
        退出教务登录
      </button>
    </div>
  );
}
