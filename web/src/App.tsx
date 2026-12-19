import { useCallback, useEffect, useState } from "react";
import { api, type AuthStatus, type ThemeMode } from "./lib/transport";
import { PageErrorBoundary } from "./components/UI";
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
  IconNotice,
  IconProgress,
  IconSchedule,
  IconSelection,
  IconToday,
  IconUser,
  IconWifi,
} from "./components/Icons";

function applyThemeClass(mode: ThemeMode) {
  const root = document.documentElement;
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const isDark = mode === "dark" || (mode === "system" && prefersDark);
  root.classList.toggle("dark", isDark);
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
      setAuth({ authenticated: false, wifiAuthenticated: false, mode: "web-server" });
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
      <div className="flex min-h-screen items-center justify-center text-xs text-slate-400">
        正在恢复会话…
      </div>
    );
  }

  // Allow direct access to Campus WiFi even if BYYT is logged out; otherwise prompt BYYT login.
  if (!auth?.authenticated && route !== "wifi") {
    return <LoginPage onSuccess={refreshAuth} />;
  }

  const activePrimary: RouteKey = PRIMARY_NAV.some((n) => n.key === route) ? route : "today";

  return (
    <div className="flex min-h-screen flex-col md:h-screen md:flex-row md:overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden w-56 shrink-0 flex-col overflow-y-auto border-r border-slate-200/80 bg-white px-3 py-5 dark:border-slate-800 dark:bg-[#111621] md:flex">
        <div className="mb-6 flex items-center gap-2.5 px-2.5">
          <img
            src="/icon-192.png"
            alt="USTB Manager"
            className="h-8 w-8 rounded-xl object-cover shadow-xs"
          />
          <div>
            <div className="text-sm font-semibold tracking-tight">USTB Manager</div>
            <div className="text-[11px] text-slate-400">
              {auth?.mode === "client-direct" ? "本地直连" : "网页端"}
            </div>
          </div>
        </div>

        <nav className="space-y-1">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = route === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setRoute(item.key)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400"
                    : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"
                }`}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-6 mb-2 px-3 text-[11px] font-medium text-slate-400">教务服务</div>
        <nav className="space-y-1">
          {SECONDARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = route === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setRoute(item.key)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                  active
                    ? "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400"
                    : "text-slate-500 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/60"
                }`}
              >
                <Icon size={15} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Content */}
      <main data-scroll-container className="safe-top flex-1 overflow-x-hidden pb-24 md:overflow-y-auto md:pb-10">
        <div className="mx-auto max-w-4xl px-4 py-5 sm:px-6">
          <PageErrorBoundary resetKey={route}>
            {route === "today" && (
              <TodayPage studentName={auth?.studentName} onNavigate={setRoute} onSessionExpired={handleSessionExpired} />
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
              <NoticesPage onBack={() => setRoute("today")} onSessionExpired={handleSessionExpired} />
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
      <nav className="safe-bottom fixed right-0 bottom-0 left-0 z-40 grid grid-cols-5 border-t border-slate-200/90 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-[#111621]/95 md:hidden">
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          const active = activePrimary === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setRoute(item.key)}
              className={`flex flex-col items-center justify-center py-2.5 text-[11px] font-medium ${
                active ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400"
              }`}
            >
              <Icon size={19} />
              <span className="mt-1">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
