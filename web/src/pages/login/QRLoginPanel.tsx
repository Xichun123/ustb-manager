import { IconRefresh } from "../../components/Icons";
import { Button } from "../../components/ui/button";
import type { QRChallenge } from "../../lib/transport";

export function QRLoginPanel({
  qr,
  statusText,
  loading,
  expired,
  onRefresh,
}: {
  qr: QRChallenge | null;
  statusText: string;
  loading: boolean;
  expired: boolean;
  onRefresh: () => void;
}) {
  return (
    <div className="flex flex-col items-center py-1">
      <div className="relative grid size-44 place-items-center overflow-hidden rounded-[20px] border border-[var(--border-subtle)] bg-white p-3">
        {qr?.qrImageBase64 ? (
          <img
            src={qr.qrImageBase64}
            alt="微信登录二维码"
            className={`size-full object-contain transition-opacity duration-150 ease-out ${
              expired ? "opacity-25" : "opacity-100"
            }`}
          />
        ) : (
          <span className="text-xs text-[#6e6e73]">{loading ? "加载中…" : "暂无二维码"}</span>
        )}
        {expired && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-[var(--bg-surface)]/92 px-4 text-center backdrop-blur-sm">
            <p className="text-sm font-semibold text-[var(--text-primary)]">二维码已过期</p>
            <Button size="sm" onClick={onRefresh} disabled={loading}>
              <IconRefresh size={14} className={loading ? "motion-safe:animate-spin" : ""} />
              刷新二维码
            </Button>
          </div>
        )}
      </div>

      <p role="status" className="mt-3 text-center text-sm font-medium text-[var(--text-primary)]">
        {statusText}
      </p>
      {!expired && (
        <Button variant="ghost" size="sm" onClick={onRefresh} disabled={loading} className="mt-1">
          <IconRefresh size={14} className={loading ? "motion-safe:animate-spin" : ""} />
          刷新二维码
        </Button>
      )}
    </div>
  );
}
