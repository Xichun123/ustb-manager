import { useEffect, useState } from "react";

export interface Debouncer<T> {
  update: (value: T, paused?: boolean) => void;
  cancel: () => void;
}

export function createDebouncer<T>(
  initialValue: T,
  delayMs: number,
  onEmit: (value: T) => void,
  setTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout> = (fn, ms) =>
    setTimeout(fn, ms),
  clearTimer: (id: ReturnType<typeof setTimeout>) => void = (id) => clearTimeout(id)
): Debouncer<T> {
  let committed = initialValue;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancel() {
    if (timer !== undefined) {
      clearTimer(timer);
      timer = undefined;
    }
  }

  return {
    update(value: T, paused = false) {
      cancel();
      if (paused) return;
      if (Object.is(value, committed)) return;
      if (delayMs <= 0) {
        committed = value;
        onEmit(value);
        return;
      }
      timer = setTimer(() => {
        timer = undefined;
        committed = value;
        onEmit(value);
      }, delayMs);
    },
    cancel,
  };
}

// Debounces rapid input changes while holding updates during IME composition.
export function useDebouncedValue<T>(
  value: T,
  delayMs = 280,
  composing = false
): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    if (composing) return;
    if (Object.is(value, debounced)) return;
    if (delayMs <= 0) {
      setDebounced(value);
      return;
    }
    const timer = setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs, composing, debounced]);

  return debounced;
}

export function useCompositionState() {
  const [composing, setComposing] = useState(false);
  return {
    composing,
    compositionProps: {
      onCompositionStart: () => setComposing(true),
      onCompositionEnd: () => setComposing(false),
    },
  };
}
