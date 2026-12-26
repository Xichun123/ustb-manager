// Adapted from shadcn/ui Button. See public/ui-licenses.txt.
import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../../lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-[.65rem] text-sm font-medium transition-[background-color,color,border-color,box-shadow] duration-150 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-xs hover:bg-[var(--brand-hover)]",
        destructive: "bg-rose-700 text-white hover:bg-rose-800",
        outline: "border border-input bg-card text-foreground shadow-xs hover:bg-accent",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[var(--brand-soft-border)] dark:hover:bg-[#2b4a74]",
        ghost: "text-muted-foreground hover:bg-accent hover:text-foreground",
        link: "text-secondary-foreground underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-10 px-4 py-2",
        sm: "min-h-9 gap-1.5 px-3 text-xs",
        lg: "min-h-11 px-5 py-2.5 font-semibold",
        icon: "size-10",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
);

type ButtonProps = ComponentProps<"button"> & VariantProps<typeof buttonVariants>;

export function Button({ className, type = "button", variant, size, ...props }: ButtonProps) {
  return (
    <button
      type={type}
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
