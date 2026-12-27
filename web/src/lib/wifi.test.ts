import { describe, expect, it } from "vitest";
import { canUseSavedPassword, computeQuotaProgress } from "./wifi";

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
});
