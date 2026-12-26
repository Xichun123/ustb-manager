import type { ReactNode } from "react";
import { DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { ErrorBanner, Modal, ModalCloseButton } from "./UI";

export interface ConfirmDialogProps {
  title: string;
  description?: ReactNode;
  detail?: ReactNode;
  note?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  busyLabel?: string;
  variant?: "default" | "destructive";
  busy?: boolean;
  error?: string | null;
  showCloseButton?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  description,
  detail,
  note,
  confirmLabel = "确认",
  cancelLabel = "取消",
  busyLabel = "处理中…",
  variant = "default",
  busy = false,
  error,
  showCloseButton = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      busy={busy}
      onClose={() => {
        if (!busy) onCancel();
      }}
      className="w-full max-w-md space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <DialogTitle className="text-lg font-semibold leading-snug text-[var(--text-primary)]">
            {title}
          </DialogTitle>
          {description && (
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
              {description}
            </p>
          )}
        </div>
        {showCloseButton && (
          <ModalCloseButton
            onClick={() => {
              if (!busy) onCancel();
            }}
          />
        )}
      </div>

      {detail && (
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 px-3.5 py-3 text-sm">
          {detail}
        </div>
      )}

      {note && <p className="text-xs leading-relaxed text-[var(--text-muted)]">{note}</p>}
      {error && <ErrorBanner message={error} />}

      <div className="grid grid-cols-2 gap-3 pt-0.5">
        <Button variant="outline" size="lg" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button variant={variant} size="lg" disabled={busy} onClick={onConfirm}>
          {busy ? busyLabel : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
