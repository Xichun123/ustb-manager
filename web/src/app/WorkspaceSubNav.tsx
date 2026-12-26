import { getWorkspaceForRoute, type RouteKey } from "../lib/navigation";
import { prefetchRoute } from "./routes";

export function WorkspaceSubNav({
  route,
  authenticated,
  onNavigate,
}: {
  route: RouteKey;
  authenticated: boolean;
  onNavigate: (route: RouteKey) => void;
}) {
  if (!authenticated) return null;
  const workspace = getWorkspaceForRoute(route);
  if (!workspace || workspace.routes.length <= 1) return null;

  return (
    <nav
      aria-label={`${workspace.label}子视图`}
      className="mb-3.5 flex items-center justify-start overflow-x-auto pb-0.5 sm:mb-5"
    >
      <div className="apple-pills max-w-full">
        {workspace.routes.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-current={route === item.key ? "page" : undefined}
            onMouseEnter={() => prefetchRoute(item.key)}
            onFocus={() => prefetchRoute(item.key)}
            onClick={() => onNavigate(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>
    </nav>
  );
}
