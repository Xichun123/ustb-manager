import { lazy } from "react";
import type { RouteKey } from "../lib/navigation";

const loadLoginPage = () => import("../pages/LoginPage").then((m) => ({ default: m.LoginPage }));
const loadSchedulePage = () =>
  import("../pages/SchedulePage").then((m) => ({ default: m.SchedulePage }));
const loadGradesPage = () => import("../pages/GradesPage").then((m) => ({ default: m.GradesPage }));
const loadWifiPage = () => import("../pages/WifiPage").then((m) => ({ default: m.WifiPage }));
const loadProfilePage = () =>
  import("../pages/ProfilePage").then((m) => ({ default: m.ProfilePage }));
const loadExamsPage = () => import("../pages/ExamsPage").then((m) => ({ default: m.ExamsPage }));
const loadNoticesPage = () =>
  import("../pages/NoticesPage").then((m) => ({ default: m.NoticesPage }));
const loadCalendarPage = () =>
  import("../pages/CalendarPage").then((m) => ({ default: m.CalendarPage }));
const loadProgressPage = () =>
  import("../pages/ProgressPage").then((m) => ({ default: m.ProgressPage }));
const loadSelectionPage = () =>
  import("../pages/SelectionPage").then((m) => ({ default: m.SelectionPage }));

export const LoginPage = lazy(loadLoginPage);
export const SchedulePage = lazy(loadSchedulePage);
export const GradesPage = lazy(loadGradesPage);
export const WifiPage = lazy(loadWifiPage);
export const ProfilePage = lazy(loadProfilePage);
export const ExamsPage = lazy(loadExamsPage);
export const NoticesPage = lazy(loadNoticesPage);
export const CalendarPage = lazy(loadCalendarPage);
export const ProgressPage = lazy(loadProgressPage);
export const SelectionPage = lazy(loadSelectionPage);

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

// Warms a route's chunk on hover/focus so navigation renders without a fallback flash.
export function prefetchRoute(route: RouteKey) {
  if (prefetchedRoutes.has(route)) return;
  const loader = ROUTE_LOADERS[route];
  if (!loader) return;
  prefetchedRoutes.add(route);
  void loader().catch(() => {
    prefetchedRoutes.delete(route);
  });
}
