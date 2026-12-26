import type { WifiAccount } from "./transport";

export type WifiChannel = "direct" | "webvpn";

export function formatFlow(mb?: number | null): string {
  const val = typeof mb === "number" && Number.isFinite(mb) ? Math.max(0, mb) : 0;
  if (val >= 1024) return `${(val / 1024).toFixed(2)} GB`;
  return `${val.toFixed(2)} MB`;
}

export function formatMoney(amount?: number | null): string {
  const val = typeof amount === "number" && Number.isFinite(amount) ? amount : 0;
  return val.toFixed(2);
}

export function formatMinutes(mins?: number | null): string {
  const val =
    typeof mins === "number" && Number.isFinite(mins) ? Math.max(0, Math.floor(mins)) : 0;
  if (val >= 60) {
    const h = Math.floor(val / 60);
    const m = val % 60;
    return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
  }
  return `${val} 分钟`;
}

export function formatMAC(raw?: string, sep = ":"): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "—";
  const cleaned = trimmed.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (cleaned.length === 12) {
    return cleaned.match(/.{1,2}/g)?.join(sep) ?? trimmed.toUpperCase();
  }
  return trimmed.toUpperCase();
}

export function formatVendor(vendor?: string): string {
  if (!vendor) return "";
  return vendor.replace(/\bMacOS\b/g, "macOS");
}

export function getRecentBillYears(now: Date = new Date(), count = 3): number[] {
  const safeCount = Math.max(1, Math.floor(count));
  const currentYear = now.getFullYear();
  return Array.from({ length: safeCount }, (_, idx) => currentYear - idx);
}

export interface QuotaProgress {
  usedMb: number;
  availableMb: number | null;
  totalMb: number | null;
  percent: number | null;
  isTight: boolean;
}

export function computeQuotaProgress(
  usedFlowMb?: number | null,
  availableFlowMb?: number | null
): QuotaProgress {
  const usedMb =
    typeof usedFlowMb === "number" && Number.isFinite(usedFlowMb)
      ? Math.max(0, usedFlowMb)
      : 0;
  const availableMb =
    typeof availableFlowMb === "number" && Number.isFinite(availableFlowMb)
      ? Math.max(0, availableFlowMb)
      : null;

  if (availableMb === null) {
    return { usedMb, availableMb: null, totalMb: null, percent: null, isTight: false };
  }

  const totalMb = usedMb + availableMb;
  if (totalMb <= 0) {
    return { usedMb, availableMb, totalMb: 0, percent: 0, isTight: false };
  }

  const ratio = usedMb / totalMb;
  return {
    usedMb,
    availableMb,
    totalMb,
    percent: Math.min(100, Math.round(ratio * 100)),
    isTight: ratio >= 0.85,
  };
}

export function isAccountStatusNormal(
  account?: Pick<WifiAccount, "isNormal" | "statusText"> | null
): boolean {
  if (!account) return false;
  return account.isNormal === true || account.statusText?.trim() === "正常";
}

export function canUseSavedPassword(
  wifiSaved: boolean,
  savedAccount: string,
  currentAccount: string,
  typedPassword: string
): boolean {
  return (
    wifiSaved &&
    savedAccount.trim() !== "" &&
    currentAccount.trim() === savedAccount.trim() &&
    typedPassword === ""
  );
}
