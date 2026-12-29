import { useEffect, useMemo, useRef, useState } from "react";
import { Modal as MantineModal } from "@mantine/core";
import { appearances, primaryNav, services, type RouteKey } from "../lib/navigation";
import type { ThemeMode } from "../lib/transport";
import { cn } from "../lib/utils";
import { IconCheck, IconRefresh, IconSearch } from "./Icons";

export interface QuickJumpAction {
  id: string;
  group: string;
  label: string;
  keywords?: string;
  active?: boolean;
  onSelect: () => void;
}

export interface QuickJumpProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  currentRoute: RouteKey;
  theme: ThemeMode;
  onNavigate: (route: RouteKey) => void;
  onThemeChange: (mode: ThemeMode) => void;
  onRefresh?: () => void;
  extraActions?: QuickJumpAction[];
}

const ROUTE_KEYWORDS: Record<RouteKey, string> = {
  today: "jinri shouye home today 首页 今天 课程",
  schedule: "kebiao schedule timetable 周课表 教室 日历",
  grades: "chengji grades score 学分 单科 成绩",
  wifi: "xiaoyuanwang wifi net 校园网 余额 流量 设备",
  profile: "wode profile settings 个人 档案 退出",
  exams: "kaoshi exams 考试 考场 座位",
  selection: "xuanke selection 选课 购物车 退课",
  calendar: "xiaoli calendar 校历 教学周 日期",
  progress: "peiyang progress 培养方案 学分归属 警示",
  notices: "tongzhi notices 通知 公告 教务处",
};

const THEME_KEYWORDS: Record<ThemeMode, string> = {
  system: "system auto gensui 外观 主题 自动",
  light: "light qianse 白天 亮色 浅色 外观 主题",
  dark: "dark shense 夜间 暗色 深色 外观 主题",
};

export function QuickJump({
  open: controlledOpen,
  onOpenChange,
  currentRoute,
  theme,
  onNavigate,
  onThemeChange,
  onRefresh,
  extraActions = [],
}: QuickJumpProps) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    onOpenChange?.(next);
    if (controlledOpen === undefined) setUncontrolledOpen(next);
  };

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, controlledOpen, onOpenChange]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  const actions = useMemo<QuickJumpAction[]>(() => {
    const navItems: QuickJumpAction[] = [...primaryNav, ...services].map((item) => ({
      id: `route:${item.key}`,
      group: "前往页面",
      label: item.label,
      keywords: ROUTE_KEYWORDS[item.key],
      active: currentRoute === item.key,
      onSelect: () => onNavigate(item.key),
    }));

    const themeItems: QuickJumpAction[] = appearances.map((item) => ({
      id: `theme:${item.key}`,
      group: "外观主题",
      label: `切换外观：${item.label}`,
      keywords: THEME_KEYWORDS[item.key],
      active: theme === item.key,
      onSelect: () => onThemeChange(item.key),
    }));

    const utilityItems: QuickJumpAction[] = onRefresh
      ? [
          {
            id: "action:refresh",
            group: "快捷操作",
            label: "刷新当前页面",
            keywords: "refresh reload shuaxin 更新 同步",
            onSelect: onRefresh,
          },
        ]
      : [];

    return [...navItems, ...utilityItems, ...extraActions, ...themeItems];
  }, [currentRoute, theme, onNavigate, onThemeChange, onRefresh, extraActions]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((item) => {
      const haystack = `${item.label} ${item.group} ${item.keywords ?? ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [actions, query]);

  const clampedIndex =
    filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;
  const activeOptionId = filtered[clampedIndex]
    ? `quick-jump-opt-${clampedIndex}`
    : undefined;

  useEffect(() => {
    if (!open || !activeOptionId || !listRef.current) return;
    const node = listRef.current.querySelector<HTMLElement>(`#${CSS.escape(activeOptionId)}`);
    node?.scrollIntoView({ block: "nearest" });
  }, [open, activeOptionId]);

  const grouped = useMemo(() => {
    const map = new Map<string, { item: QuickJumpAction; flatIndex: number }[]>();
    filtered.forEach((item, flatIndex) => {
      const list = map.get(item.group) ?? [];
      list.push({ item, flatIndex });
      map.set(item.group, list);
    });
    return Array.from(map.entries());
  }, [filtered]);

  const runItem = (item: QuickJumpAction) => {
    setOpen(false);
    item.onSelect();
  };

  const iconFor = (id: string) => {
    if (id === "action:refresh") return <IconRefresh size={16} className="shrink-0" />;
    const navMatch = [...primaryNav, ...services].find((item) => `route:${item.key}` === id);
    if (navMatch) return <navMatch.icon size={16} className="shrink-0" />;
    const themeMatch = appearances.find((item) => `theme:${item.key}` === id);
    if (themeMatch) return <themeMatch.icon size={16} className="shrink-0" />;
    return null;
  };

  return (
    <MantineModal.Root
      opened={open}
      onClose={() => setOpen(false)}
      size={540}
      radius={20}
      yOffset="12dvh"
      transitionProps={{ duration: 150, transition: "pop", timingFunction: "ease-out" }}
    >
      <MantineModal.Overlay backgroundOpacity={0.32} blur={10} />
      <MantineModal.Content classNames={{ content: "overflow-hidden p-0!" }}>
        <MantineModal.Title className="sr-only">快速跳转与操作</MantineModal.Title>
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-3.5">
          <IconSearch size={18} className="shrink-0 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls="quick-jump-listbox"
            aria-activedescendant={activeOptionId}
            aria-label="搜索页面或快捷操作"
            placeholder="跳转页面、切换外观或执行操作…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                if (filtered.length > 0) {
                  setActiveIndex((i) => (i + 1) % filtered.length);
                }
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                if (filtered.length > 0) {
                  setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
                }
              } else if (e.key === "Enter" && filtered[clampedIndex]) {
                e.preventDefault();
                runItem(filtered[clampedIndex]);
              }
            }}
            className="min-h-11 min-w-0 flex-1 bg-transparent text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none md:min-h-8"
          />
          <kbd className="hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)] sm:inline">
            Esc
          </kbd>
        </div>

        <div
          ref={listRef}
          id="quick-jump-listbox"
          role="listbox"
          aria-label="快捷跳转列表"
          className="max-h-[min(56dvh,23rem)] overflow-y-auto overscroll-contain p-2"
        >
          {grouped.length === 0 ? (
            <p className="py-10 text-center text-sm text-[var(--text-muted)]">
              没有匹配的页面或操作
            </p>
          ) : (
            grouped.map(([group, entries]) => (
              <div key={group} className="mb-2 last:mb-0">
                <div className="px-3 py-1.5 text-[11px] font-semibold tracking-wide text-[var(--text-muted)]">
                  {group}
                </div>
                <div className="space-y-0.5">
                  {entries.map(({ item, flatIndex }) => {
                    const selected = flatIndex === clampedIndex;
                    return (
                      <button
                        key={item.id}
                        id={`quick-jump-opt-${flatIndex}`}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onMouseEnter={() => setActiveIndex(flatIndex)}
                        onClick={() => runItem(item)}
                        className={cn(
                          "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors duration-150 ease-out md:min-h-10",
                          selected
                            ? "bg-[var(--brand-soft)] font-semibold text-[var(--brand-ink)]"
                            : "text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                        )}
                      >
                        <span
                          className={
                            selected
                              ? "text-[var(--brand-ink)]"
                              : "text-[var(--text-secondary)]"
                          }
                        >
                          {iconFor(item.id)}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {item.active && (
                          <IconCheck
                            size={15}
                            className="shrink-0 text-[var(--brand-ink)]"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </MantineModal.Content>
    </MantineModal.Root>
  );
}
