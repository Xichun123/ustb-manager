import { describe, expect, it, vi } from "vitest";
import { createSessionCache } from "./cache";

describe("sessionCache", () => {
  it("caches values until TTL expires and supports prefix invalidation", async () => {
    let clock = 1_000;
    const cache = createSessionCache(() => clock);
    const loader = vi.fn(async () => "v1");

    await expect(cache.getOrLoad("terms:all", 5_000, loader)).resolves.toBe("v1");
    await expect(cache.getOrLoad("terms:all", 5_000, loader)).resolves.toBe("v1");
    expect(loader).toHaveBeenCalledTimes(1);
    expect(cache.size()).toBe(1);

    clock += 5_000;
    expect(cache.get("terms:all")).toBeUndefined();
    expect(cache.size()).toBe(0);

    cache.set("terms:a", 1, 10_000);
    cache.set("terms:b", 2, 10_000);
    cache.set("academic:ctx", 3, 10_000);
    cache.invalidate("terms:");
    expect(cache.get("terms:a")).toBeUndefined();
    expect(cache.get("terms:b")).toBeUndefined();
    expect(cache.get("academic:ctx")).toBe(3);
  });

  it("deduplicates concurrent in-flight requests and isolates caller aborts", async () => {
    const cache = createSessionCache();
    let resolveLoader!: (value: string) => void;
    const loader = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolveLoader = resolve;
        })
    );

    const abortController = new AbortController();
    const p1 = cache.getOrLoad("ctx", 60_000, loader, { signal: abortController.signal });
    const p2 = cache.getOrLoad("ctx", 60_000, loader);
    expect(loader).toHaveBeenCalledTimes(1);

    abortController.abort();
    await expect(p1).rejects.toMatchObject({ name: "AbortError" });

    resolveLoader("fresh");
    await expect(p2).resolves.toBe("fresh");
    expect(cache.get("ctx")).toBe("fresh");
  });

  it("drops stale in-flight writes after clearAll or invalidate", async () => {
    const cache = createSessionCache();
    let resolveFirst!: (value: string) => void;
    const first = cache.getOrLoad(
      "profile",
      60_000,
      () =>
        new Promise<string>((resolve) => {
          resolveFirst = resolve;
        })
    );

    cache.clearAll();
    resolveFirst("old-account-profile");
    await expect(first).resolves.toBe("old-account-profile");
    expect(cache.get("profile")).toBeUndefined();
  });

  it("supports force refresh and does not cache rejected promises", async () => {
    const cache = createSessionCache();
    const failing = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce("ok");

    await expect(cache.getOrLoad("k", 60_000, failing)).rejects.toThrow("boom");
    await expect(cache.getOrLoad("k", 60_000, failing)).resolves.toBe("ok");
    expect(failing).toHaveBeenCalledTimes(2);

    const forced = vi.fn().mockResolvedValue("refreshed");
    await expect(cache.getOrLoad("k", 60_000, forced, { force: true })).resolves.toBe("refreshed");
    expect(cache.get("k")).toBe("refreshed");
  });
});
