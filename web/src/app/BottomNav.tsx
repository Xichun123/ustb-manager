import { getWorkspaceForRoute, WORKSPACES, type RouteKey } from "../lib/navigation";
import { cn } from "../lib/utils";
import { prefetchRoute } from "./routes";

export function BottomNav({
  route,
  authenticated = true,
  onNavigate,
}: {
  route: RouteKey;
  authenticated?: boolean;
  onNavigate: (route: RouteKey) => void;
}) {
  if (!authenticated) return null;
  const activeWorkspace = getWorkspaceForRoute(route);

  return (
    <nav
      aria-label="底部导航"
      className="apple-glass safe-bottom grid shrink-0 grid-cols-4 border-t border-[var(--border-subtle)] select-none md:hidden"
    >
      {WORKSPACES.map((ws) => {
        const Icon = ws.icon;
        const active = activeWorkspace?.id === ws.id;
        return (
          <button
            key={ws.id}
            type="button"
            aria-current={active ? "page" : undefined}
            onMouseEnter={() => prefetchRoute(ws.defaultRoute)}
            onFocus={() => prefetchRoute(ws.defaultRoute)}
            onClick={() => onNavigate(ws.defaultRoute)}
            className={cn(
              "group flex min-h-14 flex-col items-center justify-center gap-0.5 py-1 text-[12px] font-medium tracking-[0.02em] transition-colors duration-150 ease-out",
              active ? "font-semibold text-[var(--brand-ink)]" : "text-[var(--text-muted)]"
            )}
          >
            <span
              className={cn(
                "grid h-7 w-12 place-items-center rounded-full transition-colors duration-150 ease-out",
                active && "bg-[var(--brand-soft)]"
              )}
            >
              <Icon size={20} />
            </span>
            <span className="leading-tight">{ws.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
