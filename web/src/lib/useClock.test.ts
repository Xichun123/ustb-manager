import { afterEach, describe, expect, it, vi } from "vitest";
import { createClockScheduler, msUntilNextMinute } from "./useClock";

afterEach(() => {
  vi.useRealTimers();
});

describe("useClock scheduler", () => {
  it("computes exact delay until the next minute boundary", () => {
    expect(msUntilNextMinute(Date.UTC(2026, 11, 26, 8, 15, 0, 0))).toBe(60_000);
    expect(msUntilNextMinute(Date.UTC(2026, 11, 26, 8, 15, 20, 250))).toBe(39_750);
    expect(msUntilNextMinute(Date.UTC(2026, 11, 26, 8, 15, 59, 999))).toBe(1);
  });

  it("does not trigger an extra synchronous tick on start and aligns ticks to minute boundaries", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 26, 8, 15, 20, 0));

    const ticks: number[] = [];
    const scheduler = createClockScheduler({
      onTick: (date) => ticks.push(date.getMinutes()),
      isHidden: () => false,
    });

    scheduler.start();
    expect(ticks).toEqual([]);

    vi.advanceTimersByTime(39_999);
    expect(ticks).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(ticks).toEqual([16]);

    vi.advanceTimersByTime(60_000);
    expect(ticks).toEqual([16, 17]);

    scheduler.stop();
    vi.advanceTimersByTime(120_000);
    expect(ticks).toEqual([16, 17]);
  });

  it("pauses while hidden and catches up immediately when returning to foreground", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 26, 9, 0, 10, 0));

    let hidden = false;
    const ticks: string[] = [];
    const scheduler = createClockScheduler({
      onTick: (date) => ticks.push(`${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`),
      isHidden: () => hidden,
    });

    scheduler.start();
    hidden = true;
    scheduler.onVisibilityChange();

    // Advance 5 minutes while hidden: zero background ticks should run.
    vi.advanceTimersByTime(5 * 60_000);
    expect(ticks).toEqual([]);

    // Resume visibility: immediate catch-up tick + resumed minute schedule.
    hidden = false;
    scheduler.onVisibilityChange();
    expect(ticks).toEqual(["9:05"]);

    vi.advanceTimersByTime(50_000);
    expect(ticks).toEqual(["9:05", "9:06"]);

    scheduler.stop();
  });
});
