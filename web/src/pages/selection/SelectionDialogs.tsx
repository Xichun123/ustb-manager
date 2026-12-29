import { Loader } from "@mantine/core";
import type { Course } from "../../lib/selection";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { Modal, ModalTitle, ProgressBar } from "../../components/UI";
import type { CartBusyProgress, SelectionConfirmation } from "./useSelectionActions";

export function SelectionDialogs({
  confirmation,
  cartBusy,
  cartProgress,
  pendingDrop,
  dropping,
  onCancelDrop,
  onConfirmDrop,
}: {
  confirmation: SelectionConfirmation | null;
  cartBusy: string;
  cartProgress: CartBusyProgress | null;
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
          detail={
            confirmation.items && confirmation.items.length > 0 ? (
              <div className="space-y-2.5">
                <ul className="max-h-52 divide-y divide-[var(--border-subtle)] overflow-y-auto pr-0.5">
                  {confirmation.items.map((item, idx) => {
                    const meta = [item.scheduleTime, item.scheduleLocation]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <li
                        key={`${item.courseCode ?? item.courseName}-${idx}`}
                        className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-[var(--text-primary)] wrap-anywhere">
                            {item.courseName}
                          </div>
                          {meta && (
                            <div className="mt-0.5 text-xs text-[var(--text-muted)] wrap-anywhere">
                              {meta}
                            </div>
                          )}
                        </div>
                        {item.credits != null && (
                          <span className="shrink-0 text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                            {item.credits.toFixed(1)} 学分
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                  <span>共 {confirmation.items.length} 门课程</span>
                  {confirmation.totalCredits != null && (
                    <span>合计 {confirmation.totalCredits.toFixed(1)} 学分</span>
                  )}
                </div>
              </div>
            ) : undefined
          }
          note="提交前将检查时间冲突，提交失败后不会自动重试。"
          confirmLabel="确认并预检"
          cancelLabel="取消"
          onCancel={() => confirmation.finish(false)}
          onConfirm={() => confirmation.finish(true)}
        />
      )}

      {cartBusy && (
        <Modal busy onClose={() => {}} size={420} className="space-y-3.5">
          <ModalTitle>购物车</ModalTitle>
          <div role="status" className="flex items-center gap-2.5">
            <Loader size={16} color="appleBlue" aria-hidden="true" className="shrink-0" />
            <p className="min-w-0 text-sm font-medium text-[var(--brand-ink)] wrap-anywhere">
              {cartBusy}
            </p>
          </div>
          {cartProgress && cartProgress.total > 0 && (
            <ProgressBar
              value={cartProgress.current}
              max={cartProgress.total}
              tone="brand"
              size="sm"
              label="购物车预检进度"
            />
          )}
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
              <div className="font-semibold text-[var(--text-primary)] wrap-anywhere">
                {pendingDrop.courseName}
              </div>
              <p className="mt-1.5 text-xs text-[var(--text-secondary)] wrap-anywhere">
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
