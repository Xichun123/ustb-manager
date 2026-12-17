import { describe, expect, it } from "vitest";
import { ApiError, detectMyGoRuntime } from "./transport";

describe("transport runtime detection & errors", () => {
  it("detects standard browser environment as non-MyGo", () => {
    const fakeWin = {
      location: { protocol: "https:", hostname: "ustb.example.com" },
    } as unknown as Window;
    expect(detectMyGoRuntime(fakeWin)).toBe(false);
  });

  it("detects MyGo custom scheme and Android bridge", () => {
    const mygoWin = {
      location: { protocol: "mygo:", hostname: "localhost" },
    } as unknown as Window;
    expect(detectMyGoRuntime(mygoWin)).toBe(true);

    const androidWin = {
      mygoAndroid: {},
      location: { protocol: "https:", hostname: "mygo.localhost" },
    } as unknown as Window;
    expect(detectMyGoRuntime(androidWin)).toBe(true);
  });

  it("classifies 401 and Chinese session-expired messages", () => {
    expect(new ApiError("Unauthorized", 401).isSessionExpired).toBe(true);
    expect(new ApiError("登录已失效，请重新登录").isSessionExpired).toBe(true);
    expect(new ApiError("网络波动", 503).isSessionExpired).toBe(false);
  });
});
