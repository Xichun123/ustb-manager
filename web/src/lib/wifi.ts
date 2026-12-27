import type {
  WifiAccount,
  WifiBoundDevice,
  WifiOnlineDevice,
} from "./transport";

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

export function formatDeviceName(rawName?: string): string {
  const trimmed = (rawName ?? "").trim();
  if (!trimmed) return "已绑定设备";
  const stripped = trimmed.replace(/^#+/, "").trim();
  const lower = stripped.toLowerCase();
  if (!lower || lower === "unknown") return "已绑定设备";
  if (lower === "pc" || lower === "desktop") return "电脑";
  if (lower === "mobile terminal" || lower === "mobile" || lower === "phone") {
    return "移动设备";
  }
  if (lower === "pad" || lower === "tablet") return "平板设备";
  return formatVendor(stripped);
}

export type WifiDeviceKind = "laptop" | "mobile" | "tablet";

export function inferDeviceKind(name?: string, meta?: string): WifiDeviceKind {
  const hay = `${name ?? ""} ${meta ?? ""}`.toLowerCase();
  if (/\b(ipad|tablet)\b|平板/.test(hay)) return "tablet";
  if (/\b(iphone|android|ios|mobile|phone)\b|移动设备|手机/.test(hay)) return "mobile";
  return "laptop";
}

export interface MergedWifiDevice {
  key: string;
  mac: string;
  rawBoundMac?: string;
  name: string;
  kind: WifiDeviceKind;
  bound: boolean;
  online: boolean;
  ip?: string;
  usedMb?: number;
  loginTime?: string;
  meta?: string;
  lastSeen?: string;
}

function cleanDeviceVendorMeta(
  vendor: string | undefined,
  name: string,
  hasOnlineLoginTime: boolean
): { meta: string; lastSeen: string } {
  if (!vendor) return { meta: "", lastSeen: "" };
  const parts = formatVendor(vendor)
    .split("·")
    .map((p) => p.trim())
    .filter(Boolean);
  const metaParts: string[] = [];
  let lastSeen = "";
  const lowerName = name.toLowerCase();
  for (const part of parts) {
    if (part === "在线") continue;
    if (part.startsWith("最近登录")) {
      if (!hasOnlineLoginTime) lastSeen = part;
      continue;
    }
    if (part.toLowerCase() === lowerName) continue;
    metaParts.push(part);
  }
  return { meta: metaParts.join(" · "), lastSeen };
}

/**
 * Merges live online sessions with bound MAC records by normalized MAC address
 * so each physical device appears once (online devices first), eliminating
 * split-column duplication and inconsistent MAC separators.
 */
export function mergeWifiDevices(
  onlineDevices: WifiOnlineDevice[],
  boundDevices: WifiBoundDevice[]
): MergedWifiDevice[] {
  const boundByMac = new Map<string, WifiBoundDevice>();
  for (const b of boundDevices) {
    const norm = formatMAC(b.mac, "-");
    if (norm && norm !== "—" && !boundByMac.has(norm)) {
      boundByMac.set(norm, b);
    }
  }

  const matchedBoundMacs = new Set<string>();
  const onlineMerged: MergedWifiDevice[] = [];

  for (let i = 0; i < onlineDevices.length; i++) {
    const o = onlineDevices[i];
    const norm = formatMAC(o.mac, "-");
    const bound = norm !== "—" ? boundByMac.get(norm) : undefined;
    if (bound) matchedBoundMacs.add(norm);

    const name = bound ? formatDeviceName(bound.name) : "在线设备";
    const { meta, lastSeen } = cleanDeviceVendorMeta(
      bound?.vendor,
      name,
      Boolean(o.loginTime)
    );
    onlineMerged.push({
      key: `online-${norm}-${o.ip || i}`,
      mac: bound?.mac || norm,
      rawBoundMac: bound?.mac,
      name,
      kind: inferDeviceKind(name, bound?.vendor),
      bound: Boolean(bound),
      online: true,
      ip: o.ip || undefined,
      usedMb: o.usedMb,
      loginTime: o.loginTime || undefined,
      meta: meta || undefined,
      lastSeen: lastSeen || undefined,
    });
  }

  const offlineMerged: MergedWifiDevice[] = [];
  for (const b of boundDevices) {
    const norm = formatMAC(b.mac, "-");
    if (matchedBoundMacs.has(norm)) continue;
    const name = formatDeviceName(b.name);
    const { meta, lastSeen } = cleanDeviceVendorMeta(b.vendor, name, false);
    offlineMerged.push({
      key: `bound-${norm || b.mac}`,
      mac: b.mac || norm,
      rawBoundMac: b.mac,
      name,
      kind: inferDeviceKind(name, b.vendor),
      bound: true,
      online: false,
      meta: meta || undefined,
      lastSeen: lastSeen || undefined,
    });
  }

  return [...onlineMerged, ...offlineMerged];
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
