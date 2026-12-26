import { useEffect, useState } from "react";

export function msUntilNextMinute(nowMs: number = Date.now()): number {
  const remainder = nowMs % 60_000;
  return remainder === 0 ? 60_000 : 60_000 - remainder;
}

export interface ClockSchedulerOptions {
  onTick: (date: Date) => void;
  isHidden: () => boolean;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface ClockScheduler {
  start: () => void;
  onVisibilityChange: () => void;
  stop: () => void;
}

// Schedules minute-aligned ticks without an extra synchronous tick on mount,
// pauses while the document is hidden, and catches up immediately on resume.
export function createClockScheduler({
  onTick,
  isHidden,
  now = () => Date.now(),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}: ClockSchedulerOptions): ClockScheduler {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active = false;

  function cancelTimer() {
    if (timer !== undefined) {
      clearTimer(timer);
      timer = undefined;
    }
  }

  function scheduleNext() {
    cancelTimer();
    if (!active || isHidden()) return;
    timer = setTimer(() => {
      timer = undefined;
      if (!active || isHidden()) return;
      onTick(new Date(now()));
      scheduleNext();
    }, msUntilNextMinute(now()));
  }

  return {
    start() {
      active = true;
      scheduleNext();
    },
    onVisibilityChange() {
      if (!active) return;
      if (isHidden()) {
        cancelTimer();
        return;
      }
      onTick(new Date(now()));
      scheduleNext();
    },
    stop() {
      active = false;
      cancelTimer();
    },
  };
}

// Align countdowns to the minute and catch up immediately after the app resumes.
export function useClock(enabled = true): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!enabled) return;
    const scheduler = createClockScheduler({
      onTick: setNow,
      isHidden: () => typeof document !== "undefined" && document.hidden,
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (id) => window.clearTimeout(id as unknown as number),
    });
    scheduler.start();
    document.addEventListener("visibilitychange", scheduler.onVisibilityChange);
    return () => {
      scheduler.stop();
      document.removeEventListener("visibilitychange", scheduler.onVisibilityChange);
    };
  }, [enabled]);

  return now;
}
