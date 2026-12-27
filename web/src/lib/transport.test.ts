import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionCache } from "./cache";
import {
  api,
  ApiError,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  setUnauthorizedHandler,
} from "./transport";

afterEach(() => {
  setUnauthorizedHandler(null);
  sessionCache.clearAll();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("transport runtime detection & errors", () => {
  it("uses official mygo-runtime detection", () => {
    expect(api.isDirectClient()).toBe(false);
    vi.stubGlobal("mygo", { callWith: vi.fn() });
    expect(api.isDirectClient()).toBe(true);
  });

  it("classifies 401, abort, timeout, and extracts error messages safely", () => {
    expect(isSessionExpiredError(new ApiError("Unauthorized", 401))).toBe(true);
    expect(isSessionExpiredError(new ApiError("登录已失效，请重新登录"))).toBe(true);
    expect(isSessionExpiredError({ isSessionExpired: true })).toBe(true);
    expect(isSessionExpiredError(new ApiError("网络波动", 503))).toBe(false);
    expect(isSessionExpiredError(null)).toBe(false);

    const abortErr = new Error("aborted");
    abortErr.name = "AbortError";
    expect(isAbortError(abortErr)).toBe(true);
    expect(isAbortError(new ApiError("aborted", undefined, { isAborted: true }))).toBe(true);
    expect(isAbortError(new ApiError("other"))).toBe(false);

    expect(getErrorMessage(new Error("具体报错"))).toBe("具体报错");
    expect(getErrorMessage({ message: "对象消息" })).toBe("对象消息");
    expect(getErrorMessage("", "默认提示")).toBe("默认提示");
    expect(getErrorMessage(null, "兜底")).toBe("兜底");
  });
});

describe("transport MyGo IPC native cancellation & session errors", () => {
  it("forwards AbortSignal to mygo callWith on caller abort and timeout", async () => {
    vi.useFakeTimers();
    const callWith = vi.fn((_method: string, _args: unknown[], opts?: { signal?: AbortSignal }) => {
      return new Promise((_resolve, reject) => {
        opts?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    });
    vi.stubGlobal("mygo", { callWith });

    const controller = new AbortController();
    const aborted = api.getGrades("", "", "算法", 1, 50, { signal: controller.signal });
    controller.abort();
    await expect(aborted).rejects.toSatisfy(isAbortError);
    expect(callWith).toHaveBeenCalledWith(
      "AppService.GetGrades",
      ["", "", "算法", 1, 50],
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(callWith.mock.calls[0][2]?.signal?.aborted).toBe(true);

    const timedOut = api.submitCart("bx-b-b", { timeoutMs: 250 });
    const expectation = expect(timedOut).rejects.toMatchObject({ status: 408, isTimeout: true });
    await vi.advanceTimersByTimeAsync(260);
    await expectation;
    expect(callWith).toHaveBeenCalledTimes(2);
    expect(callWith.mock.calls[1][2]?.signal?.aborted).toBe(true);
  });

  it("clears session cache and notifies unauthorized handler on IPC session expiry", async () => {
    vi.stubGlobal("mygo", {
      callWith: vi.fn().mockRejectedValue(new Error("登录已失效，请重新登录")),
    });
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    sessionCache.set("terms", [{ code: "2026-2027-1" }], 60_000);

    await expect(api.getTerms()).rejects.toMatchObject({ isSessionExpired: true });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(sessionCache.size()).toBe(0);
  });
});

describe("transport HTTP behavior, unauthorized hook, abort, and timeout", () => {
  function stubBrowserEnv(fetchImpl: typeof fetch) {
    vi.stubGlobal("window", {
      location: { protocol: "https:", hostname: "ustb.example.com" },
    });
    vi.stubGlobal("fetch", fetchImpl);
  }

  it("sends cache: no-store, fires unauthorized handler on BYYT 401, and clears session cache", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ detail: "登录已失效" }), { status: 401 })
    );
    stubBrowserEnv(fetchMock);
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    sessionCache.set("terms", [{ code: "2026-2027-1" }], 60_000);

    await expect(api.getTerms()).rejects.toMatchObject({
      status: 401,
      isSessionExpired: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.cache).toBe("no-store");
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(sessionCache.size()).toBe(0);
  });

  it("does not trigger BYYT unauthorized handler on WiFi 401 or auth status 401", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ detail: "请登录校园网" }), { status: 401 })
    );
    stubBrowserEnv(fetchMock);
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);

    await expect(api.getWifiDashboard(2026)).rejects.toMatchObject({ status: 401 });
    await expect(api.getAuthStatus()).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("supports caller AbortSignal cancellation and fails fast without retries", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    });
    stubBrowserEnv(fetchMock);

    const req = api.getGrades("", "", "算法", 1, 50, { signal: controller.signal });
    controller.abort();
    await expect(req).rejects.toSatisfy(isAbortError);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Pre-aborted signal should not invoke fetch at all.
    await expect(
      api.getTerms({ signal: controller.signal })
    ).rejects.toSatisfy(isAbortError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("times out stalled requests with ApiError(408, isTimeout) and never retries writes", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<typeof fetch>().mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    });
    stubBrowserEnv(fetchMock);

    const pending = api.submitCart("bx-b-b", { timeoutMs: 250 });
    const expectation = expect(pending).rejects.toMatchObject({
      status: 408,
      isTimeout: true,
    });
    await vi.advanceTimersByTimeAsync(260);
    await expectation;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
