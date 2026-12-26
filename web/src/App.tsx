import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import {
  api,
  applyThemeToDocument,
  setUnauthorizedHandler,
  THEME_STORAGE_KEY,
  type AuthStatus,
  type ScheduleKind,
  type ThemeMode,
} from "./lib/transport";
import { clearSessionCache } from "./lib/cache";
import {
  appearances,
  formatRouteHash,
  parseRouteHash,
  primaryNav,
  readInitialRoute,
  services,
  type RouteKey,
} from "./lib/navigation";
import { cn } from "./lib/utils";
import { Card, Modal, ModalCloseButton, PageErrorBoundary, SkeletonList } from "./components/UI";
import {
  CLIENT_RELEASES_URL,
  detectClientPlatform,
  getPlatformCopy,
  WebDownloadPrompt,
} from "./components/WebDownloadPrompt";
import { QuickJump } from "./components/QuickJump";
import { IconExternal } from "./components/Icons";
import { Button } from "./components/ui/button";
import { DialogTitle } from "./components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "./components/ui/popover";
import { TodayPage } from "./pages/TodayPage";

const loadLoginPage = () => import("./pages/LoginPage").then((m) => ({ default: m.LoginPage }));
const loadSchedulePage = () =>
  import("./pages/SchedulePage").then((m) => ({ default: m.SchedulePage }));
const loadGradesPage = () => import("./pages/GradesPage").then((m) => ({ default: m.GradesPage }));
const loadWifiPage = () => import("./pages/WifiPage").then((m) => ({ default: m.WifiPage }));
const loadProfilePage = () =>
  import("./pages/ProfilePage").then((m) => ({ default: m.ProfilePage }));
const loadExamsPage = () => import("./pages/ExamsPage").then((m) => ({ default: m.ExamsPage }));
const loadNoticesPage = () =>
  import("./pages/NoticesPage").then((m) => ({ default: m.NoticesPage }));
const loadCalendarPage = () =>
  import("./pages/CalendarPage").then((m) => ({ default: m.CalendarPage }));
const loadProgressPage = () =>
  import("./pages/ProgressPage").then((m) => ({ default: m.ProgressPage }));
const loadSelectionPage = () =>
  import("./pages/SelectionPage").then((m) => ({ default: m.SelectionPage }));

const LoginPage = lazy(loadLoginPage);
const SchedulePage = lazy(loadSchedulePage);
const GradesPage = lazy(loadGradesPage);
const WifiPage = lazy(loadWifiPage);
const ProfilePage = lazy(loadProfilePage);
const ExamsPage = lazy(loadExamsPage);
const NoticesPage = lazy(loadNoticesPage);
const CalendarPage = lazy(loadCalendarPage);
const ProgressPage = lazy(loadProgressPage);
const SelectionPage = lazy(loadSelectionPage);

const ROUTE_LOADERS: Partial<Record<RouteKey, () => Promise<unknown>>> = {
  schedule: loadSchedulePage,
  grades: loadGradesPage,
  wifi: loadWifiPage,
  profile: loadProfilePage,
  exams: loadExamsPage,
  notices: loadNoticesPage,
  calendar: loadCalendarPage,
  progress: loadProgressPage,
  selection: loadSelectionPage,
};

const prefetchedRoutes = new Set<RouteKey>();

function prefetchRoute(route: RouteKey) {
  if (prefetchedRoutes.has(route)) return;
  const loader = ROUTE_LOADERS[route];
  if (!loader) return;
  prefetchedRoutes.add(route);
  void loader().catch(() => {
    prefetchedRoutes.delete(route);
  });
}

function isEditableTarget(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable
  );
}

function RouteFallback() {
  return (
    <Card className="p-0!">
      <SkeletonList rows={5} label="正在加载页面…" />
    </Card>
  );
}

function ClientDownloadDialog({ onClose }: { onClose: () => void }) {
  const platform =
    typeof navigator !== "undefined"
      ? detectClientPlatform(navigator.userAgent, navigator.maxTouchPoints ?? 0)
      : "other";
  const copy = getPlatformCopy(platform);

  return (
    <Modal onClose={onClose} className="w-full max-w-[440px]">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <img
              src="/icon-192.png"
              alt=""
              width={44}
              height={44}
              className="size-11 shrink-0 rounded-xl object-cover shadow-xs ring-1 ring-black/10 dark:ring-white/12"
            />
            <div className="min-w-0">
              <DialogTitle className="text-[17px] font-semibold leading-snug text-[var(--text-primary)]">
                下载北科教务客户端
              </DialogTitle>
              <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
                支持 macOS、Windows、Linux 与 Android
              </p>
            </div>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>

        <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
          客户端由本机直连学校，登录凭据加密保存在设备上。离线时也能查看已同步的课表。
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">{copy.tip}</p>

        <div className="flex flex-col gap-2 pt-1">
          <a
            href={CLIENT_RELEASES_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand)] px-4 text-sm font-medium text-white transition-[background-color] duration-150 hover:bg-[var(--brand-hover)]"
          >
            <span>{copy.ctaLabel}</span>
            <IconExternal size={15} />
          </a>
          <Button variant="outline" onClick={onClose} className="w-full">
            关闭
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function AppearancePicker({
  mode,
  onChange,
}: {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}) {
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
  const [route, setRoute] = useState<RouteKey>(readInitialRoute);
  const [returnRoute, setReturnRoute] = useState<RouteKey>("today");
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [theme, setTheme] = useState<ThemeMode>("system");
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [scheduleIntent, setScheduleIntent] = useState<{
    kind?: ScheduleKind;
    overlay?: boolean;
    nonce: number;
  }>({ nonce: 0 });

  useEffect(() => {
    // Background tabs can freeze a transition while the selected date changes.
    const syncVisibility = () =>
      document.documentElement.toggleAttribute("data-background", document.hidden);
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  useEffect(() => {
    const syncHash = () => {
      const hash = window.location.hash;
      const parsed = parseRouteHash(hash);
      const next: RouteKey | null =
        parsed ?? (hash === "" || hash === "#" || hash === "#/" ? "today" : null);
      if (next) {
        setRoute((prev) => {
          if (prev !== next) {
            setReturnRoute(prev === "profile" ? "profile" : "today");
          }
          return next;
        });
      }
    };
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  useEffect(() => {
    let active = true;
    void api.getTheme().then((t) => {
      if (!active) return;
      setTheme(t);
      applyThemeToDocument(t);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const listener = () => {
      if (theme === "system") applyThemeToDocument("system");
    };
    mq?.addEventListener?.("change", listener);
    return () => mq?.removeEventListener?.("change", listener);
  }, [theme]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      const next = event.newValue;
      if (next === "system" || next === "light" || next === "dark") {
        setTheme(next);
        applyThemeToDocument(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const handleThemeChange = useCallback((next: ThemeMode) => {
    setTheme(next);
    applyThemeToDocument(next);
    void api.setTheme(next);
  }, []);

  const refreshAuth = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const st = await api.getAuthStatus();
      setAuth((prev) => {
        if (prev?.studentId && prev.studentId !== st.studentId) {
          clearSessionCache();
        }
        return st;
      });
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

  const navigate = useCallback(
    (next: RouteKey, opts?: { preserveScheduleIntent?: boolean }) => {
      if (!opts?.preserveScheduleIntent) {
        setScheduleIntent({ nonce: 0 });
      }
      setRoute((prev) => {
        if (prev !== next) {
          setReturnRoute(prev === "profile" ? "profile" : "today");
        }
        return next;
      });
      if (typeof window !== "undefined") {
        const targetHash = formatRouteHash(next);
        if (parseRouteHash(window.location.hash) !== next) {
          window.location.hash = targetHash;
        }
      }
    },
    []
  );

  const openCartSchedule = useCallback(() => {
    setScheduleIntent((prev) => ({
      kind: "cart",
      overlay: true,
      nonce: prev.nonce + 1,
    }));
    navigate("schedule", { preserveScheduleIntent: true });
  }, [navigate]);

  const handleSessionExpired = useCallback(() => {
    clearSessionCache();
    setQuickJumpOpen(false);
    setDownloadModalOpen(false);
    setScheduleIntent({ nonce: 0 });
    setRoute("today");
    setReturnRoute("today");
    if (typeof window !== "undefined" && parseRouteHash(window.location.hash) !== "today") {
      window.history.replaceState(null, "", formatRouteHash("today"));
    }
    setAuth((prev) =>
      prev
        ? { ...prev, authenticated: false, studentId: undefined, studentName: undefined }
        : null
    );
  }, []);

  useEffect(() => {
    return setUnauthorizedHandler(handleSessionExpired);
  }, [handleSessionExpired]);

  const handleLogout = useCallback(() => {
    clearSessionCache();
    setQuickJumpOpen(false);
    setDownloadModalOpen(false);
    setScheduleIntent({ nonce: 0 });
    navigate("today");
    void refreshAuth();
  }, [navigate, refreshAuth]);

  const handleQuickJumpOpenChange = useCallback((next: boolean) => {
    if (next && isEditableTarget(document.activeElement)) return;
    setQuickJumpOpen(next);
  }, []);

  const handleQuickRefresh = useCallback(() => {
    clearSessionCache();
    setRefreshNonce((n) => n + 1);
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
    return (
      <Suspense
        fallback={
          <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--text-muted)]">
            正在加载登录页…
          </div>
        }
      >
        <LoginPage onSuccess={refreshAuth} onOpenWifi={() => navigate("wifi")} />
      </Suspense>
    );
  }

  const back = () => navigate(returnRoute);
  const accountKey = auth?.studentId || (auth?.authenticated ? "auth" : "anon");

  const sidebarLink = ({ key, label, icon: Icon }: (typeof primaryNav | typeof services)[number]) => (
    <button
      key={key}
      type="button"
      aria-current={route === key ? "page" : undefined}
      onMouseEnter={() => prefetchRoute(key)}
      onFocus={() => prefetchRoute(key)}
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
          <img
            src="/icon-192.png"
            alt=""
            width={36}
            height={36}
            className="size-9 rounded-[.68rem] shadow-sm"
          />
          <span className="hidden text-xl font-bold tracking-tight lg:block">北科教务</span>
        </div>
        <div className="sidebar-links min-h-0 flex-1 overflow-y-auto px-2 pb-3 lg:px-3">
          <nav aria-label="主导航" className="space-y-1">
            {primaryNav.filter((item) => item.key !== "profile").map(sidebarLink)}
          </nav>
          <div className="my-3 border-t pt-3 lg:mt-5 lg:mb-2 lg:px-3">
            <span className="hidden text-xs font-medium text-muted-foreground lg:block">
              教务服务
            </span>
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
              <span className="block truncate text-sm font-semibold">
                {auth?.studentName || "已登录学生"}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {auth?.studentId || "账号与设置"}
              </span>
            </span>
            <button
              type="button"
              title={auth?.studentName || "我的"}
              aria-describedby="sidebar-student"
              aria-current={route === "profile" ? "page" : undefined}
              onMouseEnter={() => prefetchRoute("profile")}
              onFocus={() => prefetchRoute("profile")}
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
        key={`${accountKey}:${route}:${refreshNonce}`}
        data-page={route}
        className="safe-top min-h-0 min-w-0 flex-1 overflow-y-auto"
      >
        <div className="app-content">
          <PageErrorBoundary
            resetKey={`${accountKey}:${route}`}
            onResetHome={() => navigate("today")}
          >
            <Suspense fallback={<RouteFallback />}>
              {route === "today" && (
                <TodayPage
                  studentName={auth?.studentName}
                  onNavigate={navigate}
                  onSessionExpired={handleSessionExpired}
                />
              )}
              {route === "schedule" && (
                <SchedulePage
                  onSessionExpired={handleSessionExpired}
                  initialKind={scheduleIntent.kind}
                  initialOverlaySelected={scheduleIntent.overlay}
                  navNonce={scheduleIntent.nonce || undefined}
                />
              )}
              {route === "grades" && <GradesPage onSessionExpired={handleSessionExpired} />}
              {route === "wifi" && (
                <WifiPage
                  defaultAccount={auth?.studentId}
                  authenticated={Boolean(auth?.authenticated)}
                  onOpenLogin={() => navigate("today")}
                />
              )}
              {route === "profile" && (
                <ProfilePage
                  theme={theme}
                  onThemeChange={handleThemeChange}
                  onNavigate={navigate}
                  onLogout={handleLogout}
                  onSessionExpired={handleSessionExpired}
                  runtimeMode={auth?.mode}
                  onOpenDownload={
                    auth?.mode === "web-server" ? () => setDownloadModalOpen(true) : undefined
                  }
                />
              )}
              {route === "exams" && (
                <ExamsPage onBack={back} onSessionExpired={handleSessionExpired} />
              )}
              {route === "notices" && (
                <NoticesPage onBack={back} onSessionExpired={handleSessionExpired} />
              )}
              {route === "calendar" && (
                <CalendarPage onBack={back} onSessionExpired={handleSessionExpired} />
              )}
              {route === "progress" && (
                <ProgressPage onBack={back} onSessionExpired={handleSessionExpired} />
              )}
              {route === "selection" && (
                <SelectionPage
                  onBack={back}
                  onSessionExpired={handleSessionExpired}
                  onOpenCartSchedule={openCartSchedule}
                />
              )}
            </Suspense>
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
            onMouseEnter={() => prefetchRoute(key)}
            onFocus={() => prefetchRoute(key)}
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

      {auth?.authenticated && (
        <QuickJump
          open={quickJumpOpen}
          onOpenChange={handleQuickJumpOpenChange}
          currentRoute={route}
          theme={theme}
          onNavigate={(target) => navigate(target)}
          onThemeChange={handleThemeChange}
          onRefresh={handleQuickRefresh}
        />
      )}

      {downloadModalOpen && (
        <ClientDownloadDialog onClose={() => setDownloadModalOpen(false)} />
      )}
      <WebDownloadPrompt mode={auth?.mode} authenticated={auth?.authenticated} />
    </div>
  );
}
