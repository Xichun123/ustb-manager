import {
  Bell,
  BookOpenCheck,
  CalendarDays,
  ChartNoAxesColumn,
  ClipboardCheck,
  House,
  ListChecks,
  Monitor,
  Moon,
  Sun,
  Table2,
  UserRound,
  Wifi,
} from "lucide-react";

export const primaryNav = [
  { key: "today", label: "今日", icon: House },
  { key: "schedule", label: "课表", icon: Table2 },
  { key: "grades", label: "成绩", icon: ChartNoAxesColumn },
  { key: "wifi", label: "校园网", icon: Wifi },
  { key: "profile", label: "我的", icon: UserRound },
] as const;

export const services = [
  { key: "exams", label: "考试安排", icon: ClipboardCheck },
  { key: "selection", label: "选课中心", icon: ListChecks },
  { key: "calendar", label: "月度校历", icon: CalendarDays },
  { key: "progress", label: "培养方案", icon: BookOpenCheck },
  { key: "notices", label: "通知公告", icon: Bell },
] as const;

export const appearances = [
  { key: "system", label: "跟随系统", icon: Monitor },
  { key: "light", label: "浅色", icon: Sun },
  { key: "dark", label: "深色", icon: Moon },
] as const;

export type RouteKey = (typeof primaryNav)[number]["key"] | (typeof services)[number]["key"];

const ROUTE_SET = new Set<string>([
  ...primaryNav.map((item) => item.key),
  ...services.map((item) => item.key),
]);

export function isRouteKey(value: string): value is RouteKey {
  return ROUTE_SET.has(value);
}

export function parseRouteHash(hash: string): RouteKey | null {
  const cleaned = hash.replace(/^#\/?/, "").split("?")[0]?.trim() ?? "";
  return isRouteKey(cleaned) ? cleaned : null;
}

export function readInitialRoute(): RouteKey {
  if (typeof window === "undefined") return "today";
  return parseRouteHash(window.location.hash) ?? "today";
}

export function formatRouteHash(route: RouteKey): string {
  return `#${route}`;
}
