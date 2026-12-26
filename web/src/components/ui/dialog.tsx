// Adapted from shadcn/ui Dialog and Sheet. See public/ui-licenses.txt.
import type { ComponentProps } from "react";
import { useRef } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cn } from "../../lib/utils";

export const Dialog = DialogPrimitive.Root;
export const DialogTitle = DialogPrimitive.Title;

export function DialogContent({ className, ...props }: ComponentProps<typeof DialogPrimitive.Content>) {
  // Callers open dialogs from many different rows, without a single DialogTrigger.
  const opener = useRef<HTMLElement | null>(null);
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        data-slot="dialog-overlay"
        className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[3px]"
      />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        aria-describedby={undefined}
        onOpenAutoFocus={() => {
          if (document.activeElement instanceof HTMLElement) opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
        }}
        className={cn(
          "fixed z-50 w-full max-w-md overflow-y-auto overscroll-contain rounded-2xl border bg-popover p-5 text-foreground shadow-[var(--shadow-modal)]",
          className
        )}
        {...props}
      />
    </DialogPrimitive.Portal>
  );
}
