import { useCallback, useEffect, useState } from "react";
import { api, type AuthStatus, type ThemeMode } from "./lib/transport";
import { PageErrorBoundary } from "./components/UI";
import { WebDownloadPrompt } from "./components/WebDownloadPrompt";
import { LoginPage } from "./pages/LoginPage";
import { TodayPage, type RouteKey } from "./pages/TodayPage";
import { SchedulePage } from "./pages/SchedulePage";
import { GradesPage } from "./pages/GradesPage";
import { WifiPage } from "./pages/WifiPage";
import { ProfilePage } from "./pages/ProfilePage";
import { CalendarPage, ExamsPage, NoticesPage, ProgressPage } from "./pages/AcademicPages";
import { SelectionPage } from "./pages/SelectionPage";
import {
  IconCalendar,
  IconExam,
  IconGrades,
  IconMonitor,
  IconMoon,
  IconNotice,
  IconProgress,
  IconSchedule,
  IconSelection,
  IconSun,
  IconToday,
  IconUser,
  IconWifi,
} from "./components/Icons";

function applyThemeClass(mode: ThemeMode) {
  const root = document.documentElement;
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const isDark = mode === "dark" || (mode === "system" && prefersDark);
  root.classList.toggle("dark", isDark);
  root.style.colorScheme = isDark ? "dark" : "light";
}

const PRIMARY_NAV: { key: RouteKey; label: string; icon: typeof IconToday }[] = [
  { key: "today", label: "今日", icon: IconToday },
  { key: "schedule", label: "课表", icon: IconSchedule },
  { key: "grades", label: "成绩", icon: IconGrades },
  { key: "wifi", label: "校园网", icon: IconWifi },
  { key: "profile", label: "我的", icon: IconUser },
];

const SECONDARY_NAV: { key: RouteKey; label: string; icon: typeof IconExam }[] = [
  { key: "exams", label: "考试安排", icon: IconExam },
  { key: "notices", label: "通知公告", icon: IconNotice },
  { key: "calendar", label: "月度校历", icon: IconCalendar },
  { key: "progress", label: "培养方案", icon: IconProgress },
  { key: "selection", label: "选课中心", icon: IconSelection },
];

export default function App() {
  const [route, setRoute] = useState<RouteKey>("today");
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [theme, setTheme] = useState<ThemeMode>("system");

  useEffect(() => {
    void api.getTheme().then((t) => {
      setTheme(t);
      applyThemeClass(t);
    });
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const listener = () => {
      if (theme === "system") applyThemeClass("system");
    };
    mq?.addEventListener?.("change", listener);
    return () => mq?.removeEventListener?.("change", listener);
  }, [theme]);

  const handleThemeChange = (next: ThemeMode) => {
    setTheme(next);
    applyThemeClass(next);
    void api.setTheme(next);
  };

  const refreshAuth = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const st = await api.getAuthStatus();
      setAuth(st);
    } catch {
      setAuth({
        authenticated: false,
        wifiAuthenticated: false,
        wifiSaved: false,
        mode: "web-server",
      });
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  const handleSessionExpired = useCallback(() => {
    setAuth((prev) => (prev ? { ...prev, authenticated: false } : null));
  }, []);

  if (checkingAuth) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--text-muted)]">
        正在恢复会话…
      </div>
    );
  }

  // Allow direct access to Campus WiFi even if BYYT is logged out; otherwise prompt BYYT login.
  if (!auth?.authenticated && route !== "wifi") {
    return <LoginPage onSuccess={refreshAuth} />;
  }

  const activePrimary: RouteKey | null = PRIMARY_NAV.some((n) => n.key === route) ? route : null;
  const nextTheme: ThemeMode = theme === "system" ? "light" : theme === "light" ? "dark" : "system";
  const themeLabel = theme === "system" ? "跟随系统" : theme === "light" ? "浅色外观" : "深色外观";
  const ThemeIcon = theme === "system" ? IconMonitor : theme === "light" ? IconSun : IconMoon;

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg-canvas)] md:h-dvh md:flex-row md:overflow-hidden">
      {/* Desktop Sidebar (lg: 224px full sidebar) + Split-Screen Icon Rail (md: 68px) */}
      <aside className="hidden shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] select-none md:flex md:w-[68px] lg:w-[224px]">
        {/* Brand Masthead */}
        <div className="flex items-center justify-center gap-2.5 border-b border-[var(--border-subtle)] px-2.5 py-4 lg:justify-start lg:px-4">
          <img
            src="/icon-192.png"
            alt=""
            className="h-8 w-8 shrink-0 rounded-xl object-cover shadow-xs ring-1 ring-black/8 dark:ring-white/12"
          />
          <div className="hidden min-w-0 lg:block">
            <div className="truncate text-[14px] font-semibold leading-tight text-[var(--text-primary)]">
              北科教务
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500 dark:bg-emerald-400"
              />
              <span className="truncate">
                {auth?.mode === "client-direct" ? "本地直连" : "网页服务"}
              </span>
            </div>
          </div>
        </div>

        {/* Navigation Groups */}
        <div className="flex-1 overflow-y-auto px-2 py-3 lg:px-3">
          <nav aria-label="主导航" className="space-y-0.5">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const active = route === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  title={item.label}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setRoute(item.key)}
                  className={`group relative flex h-10 w-full items-center justify-center gap-2.5 rounded-xl px-2.5 text-[13.5px] font-medium transition-[color,background-color] duration-150 lg:h-9 lg:justify-start lg:px-3 ${
                    active
                      ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-[var(--brand)] dark:bg-[#63A2FF]"
                    />
                  )}
                  <Icon size={17} className="shrink-0" />
                  <span className="sr-only lg:not-sr-only lg:truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="my-3.5 border-t border-[var(--border-subtle)] lg:mx-2" />
          <div className="mb-1.5 hidden px-3 text-xs font-medium text-[var(--text-muted)] lg:block">
            教务服务
          </div>

          <nav aria-label="教务服务" className="space-y-0.5">
            {SECONDARY_NAV.map((item) => {
              const Icon = item.icon;
              const active = route === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  title={item.label}
                  aria-current={active ? "page" : undefined}
                  onClick={() => setRoute(item.key)}
                  className={`group relative flex h-10 w-full items-center justify-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium transition-[color,background-color] duration-150 lg:h-9 lg:justify-start lg:px-3 ${
                    active
                      ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-[var(--brand)] dark:bg-[#63A2FF]"
                    />
                  )}
                  <Icon size={16} className="shrink-0" />
                  <span className="sr-only lg:not-sr-only lg:truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Pinned Sidebar Footer: Account Pill + Quick Theme Toggle */}
        <div className="border-t border-[var(--border-subtle)] p-2 lg:p-3">
          <div className="flex flex-col items-center gap-1.5 lg:flex-row lg:items-center lg:justify-between">
            <button
              type="button"
              onClick={() => setRoute("profile")}
              title={auth?.studentName || "个人中心"}
              className="flex min-w-0 items-center gap-2 rounded-lg p-1.5 text-left transition-[background-color] duration-150 hover:bg-[var(--bg-hover)] lg:flex-1"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0C2C5E] text-xs font-semibold text-[#F3C252] ring-1 ring-black/10 dark:bg-[#193A70] dark:ring-white/10">
                {auth?.studentName ? auth.studentName.slice(-1) : "U"}
              </span>
              <span className="hidden min-w-0 lg:block">
                <span className="block truncate text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                  {auth?.studentId || "已登录学生"}
                </span>
                <span className="block truncate text-xs text-[var(--text-muted)]">
                  账号与设置
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleThemeChange(nextTheme)}
              title={`切换外观（当前：${themeLabel}）`}
              aria-label={`切换外观（当前：${themeLabel}）`}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-[color,background-color,border-color] duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <ThemeIcon size={15} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main
        data-scroll-container
        className="safe-top flex-1 pb-24 md:overflow-y-auto md:pb-8"
      >
        <div className="mx-auto w-full max-w-[1120px] px-4 py-4 sm:px-6 lg:px-8 lg:py-6">
          <PageErrorBoundary resetKey={route}>
            {route === "today" && (
              <TodayPage
                studentName={auth?.studentName}
                onNavigate={setRoute}
                onSessionExpired={handleSessionExpired}
              />
            )}
            {route === "schedule" && <SchedulePage onSessionExpired={handleSessionExpired} />}
            {route === "grades" && <GradesPage onSessionExpired={handleSessionExpired} />}
            {route === "wifi" && <WifiPage defaultAccount={auth?.studentId} />}
            {route === "profile" && (
              <ProfilePage
                theme={theme}
                onThemeChange={handleThemeChange}
                onNavigate={setRoute}
                onLogout={refreshAuth}
              />
            )}
            {route === "exams" && (
              <ExamsPage onBack={() => setRoute("today")} onSessionExpired={handleSessionExpired} />
            )}
            {route === "notices" && (
              <NoticesPage
                onBack={() => setRoute("today")}
                onSessionExpired={handleSessionExpired}
              />
            )}
            {route === "calendar" && (
              <CalendarPage
                onBack={() => setRoute("today")}
                onSessionExpired={handleSessionExpired}
              />
            )}
            {route === "progress" && (
              <ProgressPage
                onBack={() => setRoute("today")}
                onSessionExpired={handleSessionExpired}
              />
            )}
            {route === "selection" && (
              <SelectionPage
                onBack={() => setRoute("today")}
                onSessionExpired={handleSessionExpired}
              />
            )}
          </PageErrorBoundary>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="底部导航"
        className="safe-bottom fixed right-0 bottom-0 left-0 z-40 grid grid-cols-5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-md select-none md:hidden"
      >
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          const active = activePrimary === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setRoute(item.key)}
              className={`relative flex min-h-[52px] flex-col items-center justify-center pt-1.5 pb-1 text-xs font-medium transition-[color] duration-150 ${
                active ? "font-semibold text-[var(--brand-ink)]" : "text-[var(--text-muted)]"
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-[2.5px] w-7 rounded-b-full bg-[var(--brand)] dark:bg-[#63A2FF]"
                />
              )}
              <Icon size={19} />
              <span className="mt-0.5 leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>
      {/* Web-only standalone outer prompt recommending the native client */}
      <WebDownloadPrompt mode={auth?.mode} authenticated={auth?.authenticated} />
    </div>
  );
}
