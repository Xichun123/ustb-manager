import { useCallback, useEffect, useState } from "react";
import { api, type AuthStatus, type ThemeMode } from "./lib/transport";
import { PageErrorBoundary } from "./components/UI";
import { WebDownloadPrompt } from "./components/WebDownloadPrompt";
import { LoginPage } from "./pages/LoginPage";
import { TodayPage } from "./pages/TodayPage";
import { SchedulePage } from "./pages/SchedulePage";
import { GradesPage } from "./pages/GradesPage";
import { WifiPage } from "./pages/WifiPage";
import { ProfilePage } from "./pages/ProfilePage";
import { CalendarPage, ExamsPage, NoticesPage, ProgressPage } from "./pages/AcademicPages";
import { SelectionPage } from "./pages/SelectionPage";
import { Check, ChevronsUpDown } from "lucide-react";
import { appearances, primaryNav, services, type RouteKey } from "./lib/navigation";
import { Button } from "./components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./components/ui/popover";
import { cn } from "./lib/utils";

function applyThemeClass(mode: ThemeMode) {
  const root = document.documentElement;
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const isDark = mode === "dark" || (mode === "system" && prefersDark);
  root.classList.toggle("dark", isDark);
  root.style.colorScheme = isDark ? "dark" : "light";
}

function AppearancePicker({ mode, onChange }: { mode: ThemeMode; onChange: (mode: ThemeMode) => void }) {
  const [open, setOpen] = useState(false);
  const current = appearances.find((option) => option.key === mode) ?? appearances[0];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          aria-label={`切换外观，当前${current.label}`}
          className="w-full px-2 text-[var(--text-secondary)] lg:justify-start lg:gap-3 lg:px-3"
        >
          <current.icon size={18} />
          <span className="hidden lg:block">{current.label}</span>
          <ChevronsUpDown size={15} className="ml-auto hidden lg:block" />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" aria-label="选择外观" className="w-48 p-1.5">
        {appearances.map(({ key, label, icon: Icon }) => (
          <Button
            key={key}
            variant="ghost"
            aria-pressed={mode === key}
            onClick={() => {
              onChange(key);
              setOpen(false);
            }}
            className="w-full justify-start px-3 text-foreground aria-pressed:bg-secondary aria-pressed:text-secondary-foreground"
          >
            <Icon size={17} /> {label}
            {mode === key && <Check size={16} className="ml-auto" />}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export default function App() {
  const [route, setRoute] = useState<RouteKey>("today");
  const [returnRoute, setReturnRoute] = useState<RouteKey>("today");
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [theme, setTheme] = useState<ThemeMode>("system");

  useEffect(() => {
    // Background tabs can freeze a transition while the selected date changes.
    const syncVisibility = () => document.documentElement.toggleAttribute("data-background", document.hidden);
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  useEffect(() => {
    void api.getTheme().then((t) => {
      setTheme(t);
      applyThemeClass(t);
    });
  }, []);

  useEffect(() => {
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
    setRoute("today");
    setReturnRoute("today");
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

  function navigate(next: RouteKey) {
    setReturnRoute(route === "profile" ? "profile" : "today");
    setRoute(next);
  }
  const back = () => setRoute(returnRoute);

  const sidebarLink = ({ key, label, icon: Icon }: (typeof primaryNav | typeof services)[number]) => (
    <button
      key={key}
      type="button"
      aria-current={route === key ? "page" : undefined}
      onClick={() => navigate(key)}
      className={cn(
        "sidebar-link flex w-full flex-col items-center justify-center gap-1 rounded-xl px-1 text-xs font-medium transition-colors lg:flex-row lg:justify-start lg:gap-3 lg:px-3.5 lg:text-sm",
        route === key
          ? "bg-secondary font-semibold text-secondary-foreground"
          : "text-[var(--text-secondary)] hover:bg-accent hover:text-foreground"
      )}
    >
      <Icon size={19} />
      {label}
    </button>
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background md:flex-row">
      <aside className="hidden w-[84px] shrink-0 flex-col border-r bg-[var(--bg-sidebar)] select-none md:flex lg:w-[184px] xl:w-[212px]">
        <div
          className="flex shrink-0 items-center justify-center gap-3 py-5 lg:justify-start lg:px-5"
          title="北科教务"
        >
          <img src="/icon-192.png" alt="" className="size-9 rounded-[.68rem] shadow-sm" />
          <span className="hidden text-xl font-bold tracking-tight lg:block">北科教务</span>
        </div>
        <div className="sidebar-links min-h-0 flex-1 overflow-y-auto px-2 pb-3 lg:px-3">
          <nav aria-label="主导航" className="space-y-1">
            {primaryNav.filter((item) => item.key !== "profile").map(sidebarLink)}
          </nav>
          <div className="my-3 border-t pt-3 lg:mt-5 lg:mb-2 lg:px-3">
            <span className="hidden text-xs font-medium text-muted-foreground lg:block">教务服务</span>
          </div>
          <nav aria-label="教务服务" className="space-y-1">
            {services.map(sidebarLink)}
          </nav>
        </div>
        <div className="shrink-0 space-y-2 border-t p-2 lg:p-3">
          <AppearancePicker mode={theme} onChange={handleThemeChange} />
          <div
            className={cn(
              "relative flex w-full min-w-0 flex-col items-center gap-1 rounded-xl p-2 lg:flex-row lg:gap-2.5",
              route === "profile" ? "bg-secondary" : "hover:bg-accent"
            )}
          >
            <span
              aria-hidden="true"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold text-secondary-foreground ring-1 ring-[var(--brand-soft-border)]"
            >
              {auth?.studentName?.slice(0, 1) || "我"}
            </span>
            <span id="sidebar-student" className="hidden min-w-0 lg:block">
              <span className="block truncate text-sm font-semibold">{auth?.studentName || "已登录学生"}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {auth?.studentId || "账号与设置"}
              </span>
            </span>
            <button
              type="button"
              aria-describedby="sidebar-student"
              aria-current={route === "profile" ? "page" : undefined}
              onClick={() => navigate("profile")}
              className="text-xs font-medium text-[var(--text-secondary)] after:absolute after:inset-0 after:rounded-xl lg:ml-auto lg:shrink-0"
            >
              我的
            </button>
          </div>
        </div>
      </aside>

      <main
        data-scroll-container
        key={route}
        data-page={route}
        className="safe-top min-h-0 min-w-0 flex-1 overflow-y-auto"
      >
        <div className="app-content">
          <PageErrorBoundary resetKey={route}>
            {route === "today" && (
              <TodayPage
                studentName={auth?.studentName}
                onNavigate={navigate}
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
                onNavigate={navigate}
                onLogout={() => {
                  setRoute("today");
                  void refreshAuth();
                }}
              />
            )}
            {route === "exams" && <ExamsPage onBack={back} onSessionExpired={handleSessionExpired} />}
            {route === "notices" && <NoticesPage onBack={back} onSessionExpired={handleSessionExpired} />}
            {route === "calendar" && <CalendarPage onBack={back} onSessionExpired={handleSessionExpired} />}
            {route === "progress" && <ProgressPage onBack={back} onSessionExpired={handleSessionExpired} />}
            {route === "selection" && <SelectionPage onBack={back} onSessionExpired={handleSessionExpired} />}
          </PageErrorBoundary>
        </div>
      </main>

      <nav
        aria-label="底部导航"
        className="safe-bottom grid shrink-0 grid-cols-5 border-t bg-card select-none md:hidden"
      >
        {primaryNav.map(({ key, icon: Icon, label }) => (
          <button
            key={key}
            type="button"
            aria-current={route === key ? "page" : undefined}
            onClick={() => navigate(key)}
            className="group flex min-h-[62px] flex-col items-center justify-center gap-1 pt-1 text-xs font-medium text-muted-foreground aria-[current=page]:font-semibold aria-[current=page]:text-secondary-foreground"
          >
            <span className="grid h-7 w-12 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-secondary">
              <Icon size={21} />
            </span>
            <span className="leading-tight">{label}</span>
          </button>
        ))}
      </nav>
      <WebDownloadPrompt mode={auth?.mode} authenticated={auth?.authenticated} />
    </div>
  );
}
