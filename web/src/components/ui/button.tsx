import type { ComponentProps } from "react";
import { ActionIcon, Button as MantineButton } from "@mantine/core";
import { cn } from "../../lib/utils";

export type ButtonVariant = "default" | "destructive" | "outline" | "secondary" | "ghost" | "link";
export type ButtonSize = "default" | "sm" | "lg" | "icon";

export interface ButtonProps extends Omit<ComponentProps<"button">, "color"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const MANTINE_VARIANT_MAP: Record<
  ButtonVariant,
  { variant: "filled" | "default" | "light" | "subtle" | "transparent"; color?: string }
> = {
  default: { variant: "filled", color: "appleBlue" },
  destructive: { variant: "filled", color: "red" },
  outline: { variant: "default" },
  secondary: { variant: "light", color: "appleBlue" },
  ghost: { variant: "subtle", color: "gray" },
  link: { variant: "transparent", color: "appleBlue" },
};

export function Button({
  className,
  type = "button",
  variant = "default",
  size = "default",
  children,
  ...props
}: ButtonProps) {
  const mapped = MANTINE_VARIANT_MAP[variant];

  if (size === "icon") {
    return (
      <ActionIcon
        type={type}
        variant={mapped.variant}
        color={mapped.color}
        size={38}
        radius="lg"
        className={cn(
          "transition-[background-color,color,border-color,transform] duration-150 ease-out max-md:size-11 max-md:min-h-11 max-md:min-w-11",
          variant === "outline" &&
            "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
          variant === "ghost" &&
            "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
          className
        )}
        {...props}
      >
        {children}
      </ActionIcon>
    );
  }

  const sizeClass =
    size === "sm"
      ? "min-h-8.5 px-3 text-xs max-md:h-auto max-md:min-h-11 max-md:px-3.5"
      : size === "lg"
        ? "min-h-11 px-5 text-sm font-semibold"
        : "min-h-9.5 px-4 text-sm max-md:h-auto max-md:min-h-11";

  return (
    <MantineButton
      type={type}
      variant={mapped.variant}
      color={mapped.color}
      size={size === "sm" ? "xs" : size === "lg" ? "md" : "sm"}
      radius="lg"
      className={cn(
        "shrink-0 transition-[background-color,color,border-color,transform] duration-150 ease-out",
        sizeClass,
        variant === "outline" &&
          "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.03)] hover:bg-[var(--bg-hover)]",
        variant === "ghost" &&
          "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]",
        variant === "link" && "px-1 font-medium text-[var(--brand-ink)] hover:underline",
        className
      )}
      styles={{
        label: { gap: "0.4rem", display: "inline-flex", alignItems: "center" },
      }}
      {...props}
    >
      {children}
    </MantineButton>
  );
}
