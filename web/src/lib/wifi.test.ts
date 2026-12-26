import { describe, expect, it } from "vitest";
import {
  canUseSavedPassword,
  computeQuotaProgress,
  formatFlow,
  formatMAC,
  formatMinutes,
  formatMoney,
  formatVendor,
  getRecentBillYears,
  isAccountStatusNormal,
} from "./wifi";

describe("wifi formatting helpers", () => {
  it("formats traffic flow across MB, GB, zero, negative, and non-finite bounds", () => {
    expect(formatFlow(0)).toBe("0.00 MB");
    expect(formatFlow(512.345)).toBe("512.35 MB");
    expect(formatFlow(1024)).toBe("1.00 GB");
    expect(formatFlow(2560)).toBe("2.50 GB");
    expect(formatFlow(-10)).toBe("0.00 MB");
    expect(formatFlow(Number.NaN)).toBe("0.00 MB");
    expect(formatFlow(undefined)).toBe("0.00 MB");
  });

  it("formats currency and duration safely", () => {
    expect(formatMoney(12.5)).toBe("12.50");
    expect(formatMoney(0)).toBe("0.00");
    expect(formatMoney(-3.2)).toBe("-3.20");
    expect(formatMoney(null)).toBe("0.00");
    expect(formatMoney(Number.POSITIVE_INFINITY)).toBe("0.00");

    expect(formatMinutes(0)).toBe("0 分钟");
    expect(formatMinutes(45)).toBe("45 分钟");
    expect(formatMinutes(60)).toBe("1 小时");
    expect(formatMinutes(125.9)).toBe("2 小时 5 分");
    expect(formatMinutes(-5)).toBe("0 分钟");
    expect(formatMinutes(undefined)).toBe("0 分钟");
  });

  it("normalizes MAC addresses and vendor labels", () => {
    expect(formatMAC("aa-11-bb-22-cc-33")).toBe("AA:11:BB:22:CC:33");
    expect(formatMAC("aabbccddeeff", "-")).toBe("AA-BB-CC-DD-EE-FF");
    expect(formatMAC("invalid-mac")).toBe("INVALID-MAC");
    expect(formatMAC("")).toBe("—");
    expect(formatMAC("   ")).toBe("—");

    expect(formatVendor("Apple MacOS Laptop")).toBe("Apple macOS Laptop");
    expect(formatVendor(undefined)).toBe("");
  });
});

describe("wifi bill years, quota, and status helpers", () => {
  it("builds recent bill years descending with safe count handling", () => {
    const ref = new Date(2026, 0, 15);
    expect(getRecentBillYears(ref)).toEqual([2026, 2025, 2024]);
    expect(getRecentBillYears(ref, 2)).toEqual([2026, 2025]);
    expect(getRecentBillYears(ref, 0)).toEqual([2026]);
  });

  it("computes quota progress and tight threshold accurately", () => {
    expect(computeQuotaProgress(500, undefined)).toEqual({
      usedMb: 500,
      availableMb: null,
      totalMb: null,
      percent: null,
      isTight: false,
    });
    expect(computeQuotaProgress(0, 0)).toEqual({
      usedMb: 0,
      availableMb: 0,
      totalMb: 0,
      percent: 0,
      isTight: false,
    });
    expect(computeQuotaProgress(850, 150)).toEqual({
      usedMb: 850,
      availableMb: 150,
      totalMb: 1000,
      percent: 85,
      isTight: true,
    });
    expect(computeQuotaProgress(200, 800)).toEqual({
      usedMb: 200,
      availableMb: 800,
      totalMb: 1000,
      percent: 20,
      isTight: false,
    });
  });

  it("evaluates account status and saved-password eligibility", () => {
    expect(isAccountStatusNormal({ isNormal: true, statusText: "停机" })).toBe(true);
    expect(isAccountStatusNormal({ isNormal: false, statusText: "正常" })).toBe(true);
    expect(isAccountStatusNormal({ isNormal: false, statusText: "欠费" })).toBe(false);
    expect(isAccountStatusNormal(null)).toBe(false);

    expect(canUseSavedPassword(true, "20240001", " 20240001 ", "")).toBe(true);
    expect(canUseSavedPassword(true, "20240001", "20240001", "newpass")).toBe(false);
    expect(canUseSavedPassword(true, "20240001", "20240002", "")).toBe(false);
    expect(canUseSavedPassword(false, "20240001", "20240001", "")).toBe(false);
  });
});
