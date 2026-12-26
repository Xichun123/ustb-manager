import { RefreshCw } from "lucide-react";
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
    <div className="flex flex-col items-center py-2">
      <div className="relative grid size-52 place-items-center overflow-hidden rounded-2xl border bg-white p-3 shadow-xs">
        {qr?.qrImageBase64 ? (
          <img
            src={qr.qrImageBase64}
            alt="微信登录二维码"
            className={`size-full object-contain transition-opacity duration-150 ${
              expired ? "opacity-25" : "opacity-100"
            }`}
          />
        ) : (
          <span className="text-xs text-slate-500">{loading ? "加载中…" : "暂无二维码"}</span>
        )}
        {expired && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-white/85 px-4 text-center backdrop-blur-[2px] dark:bg-slate-900/88">
            <p className="text-sm font-semibold text-foreground">二维码已过期</p>
            <Button size="sm" onClick={onRefresh} disabled={loading}>
              <RefreshCw size={14} className={loading ? "motion-safe:animate-spin" : ""} />
              刷新二维码
            </Button>
          </div>
        )}
      </div>

      <p role="status" className="mt-4 text-center text-sm font-medium">
        {statusText}
      </p>
      {!expired && (
        <Button variant="ghost" size="sm" onClick={onRefresh} disabled={loading} className="mt-2">
          <RefreshCw size={15} className={loading ? "motion-safe:animate-spin" : ""} />
          刷新二维码
        </Button>
      )}
    </div>
  );
}
