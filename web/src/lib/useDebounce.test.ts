import { afterEach, describe, expect, it, vi } from "vitest";
import { createDebouncer } from "./useDebounce";

afterEach(() => {
  vi.useRealTimers();
});

describe("useDebounce debouncer", () => {
  it("collapses rapid updates into a single emission after delay", () => {
    vi.useFakeTimers();
    const emitted: string[] = [];
    const debouncer = createDebouncer("", 280, (val) => emitted.push(val));

    debouncer.update("a");
    vi.advanceTimersByTime(100);
    debouncer.update("ab");
    vi.advanceTimersByTime(100);
    debouncer.update("abc");
    vi.advanceTimersByTime(279);
    expect(emitted).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(emitted).toEqual(["abc"]);
  });

  it("holds updates during IME composition and emits once composition ends", () => {
    vi.useFakeTimers();
    const emitted: string[] = [];
    const debouncer = createDebouncer("", 250, (val) => emitted.push(val));

    debouncer.update("suan", true);
    vi.advanceTimersByTime(500);
    expect(emitted).toEqual([]);

    debouncer.update("suanfa", true);
    vi.advanceTimersByTime(500);
    expect(emitted).toEqual([]);

    debouncer.update("算法", false);
    vi.advanceTimersByTime(250);
    expect(emitted).toEqual(["算法"]);
  });

  it("skips duplicate values, supports zero delay, and cleans up on cancel", () => {
    vi.useFakeTimers();
    const emitted: string[] = [];
    const debouncer = createDebouncer("init", 200, (val) => emitted.push(val));

    debouncer.update("init");
    vi.advanceTimersByTime(300);
    expect(emitted).toEqual([]);

    debouncer.update("pending");
    debouncer.cancel();
    vi.advanceTimersByTime(300);
    expect(emitted).toEqual([]);

    const immediate: string[] = [];
    const zero = createDebouncer("", 0, (val) => immediate.push(val));
    zero.update("now");
    expect(immediate).toEqual(["now"]);
  });
});
