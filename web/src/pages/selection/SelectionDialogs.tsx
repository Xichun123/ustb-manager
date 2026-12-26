import type { Course } from "../../lib/selection";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Modal } from "../../components/UI";
import { DialogTitle } from "../../components/ui/dialog";
import type { SelectionConfirmation } from "./useSelectionActions";

export function SelectionDialogs({
  confirmation,
  cartBusy,
  pendingDrop,
  dropping,
  onCancelDrop,
  onConfirmDrop,
}: {
  confirmation: SelectionConfirmation | null;
  cartBusy: string;
  pendingDrop: Course | null;
  dropping: boolean;
  onCancelDrop: () => void;
  onConfirmDrop: () => void;
}) {
  return (
    <>
      {confirmation && (
        <ConfirmDialog
          title={confirmation.title}
          description={confirmation.detail}
          note="提交前将检查时间冲突，提交失败后不会自动重试。"
          confirmLabel="确认并预检"
          cancelLabel="取消"
          onCancel={() => confirmation.finish(false)}
          onConfirm={() => confirmation.finish(true)}
        />
      )}

      {cartBusy && (
        <Modal busy onClose={() => {}} className="w-full max-w-md space-y-4">
          <DialogTitle className="font-semibold">购物车</DialogTitle>
          <p role="status" className="text-sm text-[var(--brand-ink)]">
            {cartBusy}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            请勿重复提交。操作失败后不会自动重试。
          </p>
        </Modal>
      )}

      {pendingDrop && (
        <ConfirmDialog
          title="确认退选课程"
          description="退课操作将直接提交至教务系统且不会自动重试。"
          showCloseButton
          detail={
            <div>
              <div className="font-semibold text-[var(--text-primary)]">
                {pendingDrop.courseName}
              </div>
              <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
                {[
                  pendingDrop.courseCode,
                  pendingDrop.scheduleTime,
                  pendingDrop.scheduleLocation,
                  `${pendingDrop.credits.toFixed(1)} 学分`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          }
          variant="destructive"
          confirmLabel="确认退课"
          busyLabel="正在退课…"
          busy={dropping}
          onCancel={onCancelDrop}
          onConfirm={onConfirmDrop}
        />
      )}
    </>
  );
}
