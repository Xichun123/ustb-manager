import type { AuthStatus, ThemeMode } from "../lib/transport";
import { primaryNav, services, type RouteKey } from "../lib/navigation";
import { cn } from "../lib/utils";
import { AppearancePicker } from "./AppearancePicker";
import { prefetchRoute } from "./routes";

type NavItem = (typeof primaryNav | typeof services)[number];

export function AppSidebar({
  route,
  onNavigate,
  theme,
  onThemeChange,
  auth,
}: {
  route: RouteKey;
  onNavigate: (route: RouteKey) => void;
  theme: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  auth: AuthStatus | null;
}) {
  const sidebarLink = ({ key, label, icon: Icon }: NavItem) => (
    <button
      key={key}
      type="button"
      aria-current={route === key ? "page" : undefined}
      onMouseEnter={() => prefetchRoute(key)}
      onFocus={() => prefetchRoute(key)}
      onClick={() => onNavigate(key)}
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
        <AppearancePicker mode={theme} onChange={onThemeChange} />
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
            onClick={() => onNavigate("profile")}
            className="text-xs font-medium text-[var(--text-secondary)] after:absolute after:inset-0 after:rounded-xl lg:ml-auto lg:shrink-0"
          >
            我的
          </button>
        </div>
      </div>
    </aside>
  );
}
