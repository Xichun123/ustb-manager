import { describe, expect, it } from "vitest";
import {
  canUseSavedPassword,
  computeQuotaProgress,
  formatDeviceName,
  mergeWifiDevices,
} from "./wifi";

describe("wifi quota and saved-password helpers", () => {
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

  it("allows saved-password relogin only for the matching remembered account with empty input", () => {
    expect(canUseSavedPassword(true, "20240001", " 20240001 ", "")).toBe(true);
    expect(canUseSavedPassword(true, "20240001", "20240001", "newpass")).toBe(false);
    expect(canUseSavedPassword(true, "20240001", "20240002", "")).toBe(false);
    expect(canUseSavedPassword(false, "20240001", "20240001", "")).toBe(false);
  });

  it("cleans Dr.COM raw device labels and merges online + bound devices by MAC", () => {
    expect(formatDeviceName("#PC")).toBe("电脑");
    expect(formatDeviceName("#mobile terminal")).toBe("移动设备");
    expect(formatDeviceName("MacBook Pro")).toBe("MacBook Pro");

    const merged = mergeWifiDevices(
      [
        {
          ip: "10.0.0.10",
          mac: "AA11BB22CC33",
          usedMb: 2816,
          loginTime: "2026-12-17 22:17:03",
        },
        {
          ip: "10.0.0.20",
          mac: "11:22:33:44:55:66",
          usedMb: 512,
          loginTime: "2026-12-17 23:00:00",
        },
      ],
      [
        {
          mac: "AA-11-BB-22-CC-33",
          name: "MacBook Pro",
          vendor: "在线 · MacOS · 最近登录 2026-12-17 22:17:03",
        },
        {
          mac: "AA-BB-CC-DD-EE-FF",
          name: "#mobile terminal",
          vendor: "最近登录 2026-12-16 10:00:00",
        },
      ]
    );

    expect(merged).toHaveLength(3);
    expect(merged[0]).toMatchObject({
      mac: "AA-11-BB-22-CC-33",
      name: "MacBook Pro",
      kind: "laptop",
      bound: true,
      online: true,
      ip: "10.0.0.10",
      usedMb: 2816,
      meta: "macOS",
    });
    expect(merged[1]).toMatchObject({
      mac: "11-22-33-44-55-66",
      name: "在线设备",
      bound: false,
      online: true,
      ip: "10.0.0.20",
    });
    expect(merged[2]).toMatchObject({
      mac: "AA-BB-CC-DD-EE-FF",
      name: "移动设备",
      kind: "mobile",
      bound: true,
      online: false,
      lastSeen: "最近登录 2026-12-16 10:00:00",
    });
  });
});
