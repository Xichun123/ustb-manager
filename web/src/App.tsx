import { Suspense, useCallback, useEffect, useState } from "react";
import { MantineProvider } from "@mantine/core";
import { setUnauthorizedHandler } from "./lib/transport";
import { clearSessionCache } from "./lib/cache";
import { getCanvasWidthClass } from "./lib/navigation";
import { cn } from "./lib/utils";
import { Card, PageErrorBoundary, SkeletonList } from "./components/UI";
import { WebDownloadPrompt } from "./components/WebDownloadPrompt";
import { QuickJump } from "./components/QuickJump";
import { TodayPage } from "./pages/TodayPage";
import {
  CalendarPage,
  ExamsPage,
  GradesPage,
  LoginPage,
  NoticesPage,
  ProfilePage,
  ProgressPage,
  SchedulePage,
  SelectionPage,
  WifiPage,
} from "./app/routes";
import { AppTopBar } from "./app/AppTopBar";
import { WorkspaceSubNav } from "./app/WorkspaceSubNav";
import { BottomNav } from "./app/BottomNav";
import { ClientDownloadDialog } from "./app/ClientDownloadDialog";
import { appleCssVariablesResolver, appleMantineTheme } from "./app/mantineTheme";
import { useAuthSession } from "./app/useAuthSession";
import { useHashRouter } from "./app/useHashRouter";
import { useTheme } from "./app/useTheme";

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

function FullScreenMessage({ children }: { children: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--text-muted)]">
      {children}
    </div>
  );
}

export default function App() {
  const { route, returnRoute, scheduleIntent, navigate, openCartSchedule, resetToToday } =
    useHashRouter();
  const { auth, checkingAuth, refreshAuth, markSignedOut } = useAuthSession();
  const { theme, resolvedScheme, changeTheme } = useTheme();
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  useEffect(() => {
    // Background tabs can freeze a transition while the selected date changes.
    const syncVisibility = () =>
      document.documentElement.toggleAttribute("data-background", document.hidden);
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  const handleSessionExpired = useCallback(() => {
    clearSessionCache();
    setQuickJumpOpen(false);
    setDownloadModalOpen(false);
    resetToToday();
    markSignedOut();
  }, [resetToToday, markSignedOut]);

  useEffect(() => {
    return setUnauthorizedHandler(handleSessionExpired);
  }, [handleSessionExpired]);

  const handleLogout = useCallback(() => {
    clearSessionCache();
    setQuickJumpOpen(false);
    setDownloadModalOpen(false);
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

  const back = () => navigate(returnRoute);
  const accountKey = auth?.studentId || (auth?.authenticated ? "auth" : "anon");
  const authenticated = Boolean(auth?.authenticated);

  let content: React.ReactNode;

  if (checkingAuth) {
    content = <FullScreenMessage>正在恢复会话…</FullScreenMessage>;
  } else if (!authenticated && route !== "wifi") {
    content = (
      <Suspense fallback={<FullScreenMessage>正在加载登录页…</FullScreenMessage>}>
        <LoginPage
          onSuccess={refreshAuth}
          onOpenWifi={() => navigate("wifi")}
          theme={theme}
          onThemeChange={changeTheme}
        />
      </Suspense>
    );
  } else {
    content = (
      <div className="relative flex h-dvh flex-col overflow-hidden bg-[var(--bg-canvas)]">
        <AppTopBar
          route={route}
          onNavigate={navigate}
          theme={theme}
          onThemeChange={changeTheme}
          auth={auth}
          onOpenQuickJump={() => setQuickJumpOpen(true)}
        />

        <main
          data-scroll-container
          key={`${accountKey}:${route}:${refreshNonce}`}
          data-page={route}
          className="relative min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <div className={cn("app-content", getCanvasWidthClass(route))}>
            <WorkspaceSubNav
              route={route}
              authenticated={authenticated}
              onNavigate={navigate}
            />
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
                    authenticated={authenticated}
                    onOpenLogin={() => navigate("today")}
                  />
                )}
                {route === "profile" && (
                  <ProfilePage
                    theme={theme}
                    onThemeChange={changeTheme}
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
                  <ProgressPage onSessionExpired={handleSessionExpired} />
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

        <BottomNav route={route} authenticated={authenticated} onNavigate={navigate} />

        {authenticated && (
          <QuickJump
            open={quickJumpOpen}
            onOpenChange={handleQuickJumpOpenChange}
            currentRoute={route}
            theme={theme}
            onNavigate={(target) => navigate(target)}
            onThemeChange={changeTheme}
            onRefresh={handleQuickRefresh}
          />
        )}

        {downloadModalOpen && (
          <ClientDownloadDialog onClose={() => setDownloadModalOpen(false)} />
        )}
        <WebDownloadPrompt mode={auth?.mode} authenticated={authenticated} />
      </div>
    );
  }

  return (
    <MantineProvider
      theme={appleMantineTheme}
      cssVariablesResolver={appleCssVariablesResolver}
      forceColorScheme={resolvedScheme}
    >
      {content}
    </MantineProvider>
  );
}
