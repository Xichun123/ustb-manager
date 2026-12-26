import { primaryNav, type RouteKey } from "../lib/navigation";
import { prefetchRoute } from "./routes";

export function BottomNav({
  route,
  onNavigate,
}: {
  route: RouteKey;
  onNavigate: (route: RouteKey) => void;
}) {
  return (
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
          onClick={() => onNavigate(key)}
          className="group flex min-h-[62px] flex-col items-center justify-center gap-1 pt-1 text-xs font-medium text-muted-foreground aria-[current=page]:font-semibold aria-[current=page]:text-secondary-foreground"
        >
          <span className="grid h-7 w-12 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-secondary">
            <Icon size={21} />
          </span>
          <span className="leading-tight">{label}</span>
        </button>
      ))}
    </nav>
  );
}
