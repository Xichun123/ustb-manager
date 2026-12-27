import { useEffect, useState } from "react";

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
