import { ActionIcon, Menu, SegmentedControl, Tooltip } from "@mantine/core";
import { Check, Command } from "lucide-react";
import type { AuthStatus, ThemeMode } from "../lib/transport";
import {
  appearances,
  getWorkspaceForRoute,
  WORKSPACES,
  type RouteKey,
  type WorkspaceId,
} from "../lib/navigation";
import { cn } from "../lib/utils";
import { Button } from "../components/ui/button";
import { prefetchRoute } from "./routes";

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
  const currentAppearance = appearances.find((item) => item.key === theme) ?? appearances[0];
  const AppearanceIcon = currentAppearance.icon;
  const avatarText = auth?.studentName?.slice(0, 1) || "我";

  const handleWorkspaceChange = (nextId: string) => {
    const target = WORKSPACES.find((ws) => ws.id === (nextId as WorkspaceId));
    if (!target) return;
    if (activeWorkspace?.id === target.id) return;
    onNavigate(target.defaultRoute);
  };

  const appearanceMenu = (
    <Menu position="bottom-end" width={164} radius={14} shadow="lg" offset={8}>
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          size={34}
          radius={999}
          aria-label={`切换外观，当前${currentAppearance.label}`}
          className="text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <AppearanceIcon size={17} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="p-1.5">
        <Menu.Label className="px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]">
          外观
        </Menu.Label>
        {appearances.map(({ key, label, icon: Icon }) => {
          const active = theme === key;
          return (
            <Menu.Item
              key={key}
              onClick={() => onThemeChange(key)}
              leftSection={<Icon size={15} />}
              rightSection={
                active ? <Check size={14} className="text-[var(--brand-ink)]" /> : null
              }
              className={cn(
                "rounded-lg text-[13px] font-medium",
                active
                  ? "bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                  : "text-[var(--text-primary)]"
              )}
            >
              {label}
            </Menu.Item>
          );
        })}
      </Menu.Dropdown>
    </Menu>
  );

  const avatarButton = authenticated ? (
    <Tooltip label={auth?.studentName ? `${auth.studentName} · 我的` : "我的"} position="bottom">
      <button
        type="button"
        aria-label="我的"
        aria-current={route === "profile" ? "page" : undefined}
        onMouseEnter={() => prefetchRoute("profile")}
        onFocus={() => prefetchRoute("profile")}
        onClick={() => onNavigate("profile")}
        className={cn(
          "grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold transition-all duration-150",
          route === "profile"
            ? "bg-[var(--brand)] text-white ring-2 ring-[var(--brand-soft-border)] ring-offset-2 ring-offset-[var(--bg-canvas)]"
            : "bg-[var(--brand-soft)] text-[var(--brand-ink)] hover:brightness-95 dark:hover:brightness-110"
        )}
      >
        {avatarText}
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
      <div className="mx-auto hidden h-14 max-w-[76rem] grid-cols-[1fr_auto_1fr] items-center gap-4 px-6 md:grid lg:px-8">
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
            className="group inline-flex items-center gap-2.5 rounded-xl py-1 pr-2 text-left transition-opacity hover:opacity-85"
          >
            <img
              src="/icon-192.png"
              alt=""
              width={28}
              height={28}
              className="size-7 rounded-[8px] shadow-[0_1px_3px_rgba(0,0,0,0.12)] ring-1 ring-black/6 dark:ring-white/12"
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

        <div className="flex items-center justify-end gap-1.5">
          {authenticated && (
            <Tooltip label="快速跳转 (⌘K)" position="bottom">
              <button
                type="button"
                aria-label="快速跳转"
                onClick={onOpenQuickJump}
                className="inline-flex h-8.5 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-2.5 text-xs font-medium text-[var(--text-muted)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                <Command size={13} />
                <span className="font-sans text-[11px] tracking-tight">K</span>
              </button>
            </Tooltip>
          )}
          {appearanceMenu}
          <div className="ml-1">{avatarButton}</div>
        </div>
      </div>

      {/* Mobile compact frosted top chrome */}
      <div className="flex h-[52px] items-center justify-between gap-3 px-4 md:hidden">
        <button
          type="button"
          onClick={() => onNavigate(authenticated ? "today" : "wifi")}
          style={{ paddingLeft: "var(--mygo-titlebar-inset-left, 0px)" }}
          className="inline-flex items-center gap-2 text-left"
        >
          <img
            src="/icon-192.png"
            alt=""
            width={24}
            height={24}
            className="size-6 rounded-[7px] shadow-xs ring-1 ring-black/6 dark:ring-white/12"
          />
          <span className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            北科教务
          </span>
        </button>

        <div className="flex items-center gap-1.5">
          {appearanceMenu}
          {avatarButton}
        </div>
      </div>
    </header>
  );
}
