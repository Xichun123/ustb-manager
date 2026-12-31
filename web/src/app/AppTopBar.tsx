import { SegmentedControl, Tooltip } from "@mantine/core";
import type { AuthStatus, ThemeMode } from "../lib/transport";
import {
  getWorkspaceForRoute,
  WORKSPACES,
  type RouteKey,
  type WorkspaceId,
} from "../lib/navigation";
import { cn } from "../lib/utils";
import { IconCommand } from "../components/Icons";
import { Button } from "../components/ui/button";
import { prefetchRoute } from "./routes";
import { ThemeMenu } from "./ThemeMenu";

export function AppTopBar({
  route,
  onNavigate,
  theme,
  onThemeChange,
  auth,
  onOpenQuickJump,
}: {
  route: RouteKey;
  onNavigate: (route: RouteKey) => void;
  theme: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  auth: AuthStatus | null;
  onOpenQuickJump: () => void;
}) {
  const authenticated = Boolean(auth?.authenticated);
  const activeWorkspace = getWorkspaceForRoute(route);
  const avatarText = auth?.studentName?.slice(0, 1) || "我";

  const handleWorkspaceChange = (nextId: string) => {
    const target = WORKSPACES.find((ws) => ws.id === (nextId as WorkspaceId));
    if (!target) return;
    if (activeWorkspace?.id === target.id) return;
    onNavigate(target.defaultRoute);
  };

  const appearanceMenu = <ThemeMenu theme={theme} onThemeChange={onThemeChange} />;

  const avatarButton = authenticated ? (
    <Tooltip label={auth?.studentName ? `${auth.studentName} · 我的` : "我的"} position="bottom">
      <button
        type="button"
        aria-label="我的"
        aria-current={route === "profile" ? "page" : undefined}
        onMouseEnter={() => prefetchRoute("profile")}
        onFocus={() => prefetchRoute("profile")}
        onClick={() => onNavigate("profile")}
        className="group grid size-11 shrink-0 place-items-center rounded-full md:size-8"
      >
        <span
          className={cn(
            "grid size-9 place-items-center rounded-full text-xs font-semibold transition-[background-color,color,filter] duration-150 ease-out md:size-8",
            route === "profile"
              ? "bg-[var(--brand-solid)] text-white"
              : "bg-[var(--brand-soft)] text-[var(--brand-ink)] group-hover:brightness-95 dark:group-hover:brightness-110"
          )}
        >
          {avatarText}
        </span>
      </button>
    </Tooltip>
  ) : (
    <Button variant="secondary" size="sm" onClick={() => onNavigate("today")}>
      登录教务
    </Button>
  );

  return (
    <header className="apple-glass app-drag-region safe-top sticky top-0 z-30 shrink-0 border-b border-[var(--border-subtle)] select-none">
      {/* Desktop 56px liquid-glass frosted navigation bar */}
      <div className="mx-auto hidden h-14 max-w-[76rem] grid-cols-[auto_1fr_auto] items-center gap-4 px-6 md:grid lg:grid-cols-[1fr_auto_1fr] lg:px-8">
        <div
          className="flex items-center"
          style={{
            paddingLeft:
              "max(0px, calc(var(--mygo-titlebar-inset-left, 0px) - max(0px, (100vw - 76rem) / 2) - 0.5rem))",
          }}
        >
          <button
            type="button"
            onClick={() => onNavigate(authenticated ? "today" : "wifi")}
            className="group inline-flex items-center gap-2.5 rounded-xl py-1 pr-2 text-left transition-opacity duration-150 ease-out hover:opacity-85"
          >
            <img
              src="/icon-192.png"
              alt=""
              width={28}
              height={28}
              className="size-7 rounded-lg shadow-[0_1px_3px_rgba(0,0,0,0.12)] ring-1 ring-black/6 dark:ring-white/12"
            />
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              北科教务
            </span>
          </button>
        </div>

        <nav aria-label="主导航" className="flex justify-center">
          {authenticated && (
            <SegmentedControl
              aria-label="工作区切换"
              size="sm"
              radius={999}
              withItemsBorders={false}
              value={activeWorkspace?.id ?? ""}
              onChange={handleWorkspaceChange}
              data={WORKSPACES.map((ws) => ({
                value: ws.id,
                label: (
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5"
                    onMouseEnter={() => prefetchRoute(ws.defaultRoute)}
                  >
                    {ws.label}
                  </span>
                ),
              }))}
              styles={{
                root: { minWidth: "18.5rem" },
                label: { paddingBlock: "5px", fontSize: "13px" },
              }}
            />
          )}
        </nav>

        <div
          className="flex items-center justify-end gap-1.5"
          style={{
            paddingRight:
              "max(0px, calc(var(--mygo-titlebar-inset-right, 0px) - max(0px, (100vw - 76rem) / 2) - 0.5rem))",
          }}
        >
          {authenticated && (
            <Tooltip label="快速跳转 (⌘K)" position="bottom">
              <button
                type="button"
                aria-label="快速跳转"
                onClick={onOpenQuickJump}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-2.5 text-xs font-medium text-[var(--text-muted)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors duration-150 ease-out hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <IconCommand size={13} />
                <span className="text-[11px] tracking-[0.05em]">K</span>
              </button>
            </Tooltip>
          )}
          {appearanceMenu}
          <div className="ml-1">{avatarButton}</div>
        </div>
      </div>

      {/* Mobile compact frosted top chrome */}
      <div className="flex h-14 items-center justify-between gap-3 px-4 md:hidden">
        <button
          type="button"
          onClick={() => onNavigate(authenticated ? "today" : "wifi")}
          style={{ paddingLeft: "max(0px, calc(var(--mygo-titlebar-inset-left, 0px) - 0.25rem))" }}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl pr-1 text-left transition-opacity duration-150 ease-out hover:opacity-85"
        >
          <img
            src="/icon-192.png"
            alt=""
            width={24}
            height={24}
            className="size-6 rounded-lg shadow-xs ring-1 ring-black/6 dark:ring-white/12"
          />
          <span className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            北科教务
          </span>
        </button>

        <div
          className="flex items-center gap-2"
          style={{ paddingRight: "max(0px, calc(var(--mygo-titlebar-inset-right, 0px) - 0.25rem))" }}
        >
          {appearanceMenu}
          {avatarButton}
        </div>
      </div>
    </header>
  );
}
