import { ActionIcon, Menu } from "@mantine/core";
import { appearances } from "../lib/navigation";
import type { ThemeMode } from "../lib/transport";
import { cn } from "../lib/utils";
import { IconCheck } from "../components/Icons";

export interface ThemeMenuProps {
  theme: ThemeMode;
  onThemeChange: (mode: ThemeMode) => void;
  triggerVariant?: "ghost" | "frosted";
  desktopSize?: number;
}

export function ThemeMenu({
  theme,
  onThemeChange,
  triggerVariant = "ghost",
  desktopSize = 34,
}: ThemeMenuProps) {
  const currentAppearance = appearances.find((item) => item.key === theme) ?? appearances[0];
  const AppearanceIcon = currentAppearance.icon;

  return (
    <Menu position="bottom-end" width={164} radius={16} shadow="lg" offset={8}>
      <Menu.Target>
        <ActionIcon
          variant={triggerVariant === "frosted" ? "default" : "subtle"}
          color={triggerVariant === "frosted" ? undefined : "gray"}
          size={desktopSize}
          radius={999}
          aria-label={`切换外观，当前${currentAppearance.label}`}
          className={cn(
            "transition-colors duration-150 ease-out max-md:size-11 max-md:min-h-11 max-md:min-w-11",
            triggerVariant === "frosted"
              ? "border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 text-[var(--text-secondary)] backdrop-blur-md hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          )}
        >
          <AppearanceIcon size={17} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown className="p-1.5">
        <Menu.Label className="px-2.5 py-1 text-[11px] font-medium tracking-[0.02em] text-[var(--text-muted)]">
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
                active ? <IconCheck size={14} className="text-[var(--brand-ink)]" /> : null
              }
              className={cn(
                "rounded-lg text-[13px] font-medium max-md:min-h-11",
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
}
