import { useCallback, useEffect, useState } from "react";
import { isMyGo, onPreferences, preferences, type ThemePreferences } from "mygo-runtime";
import { api, applyThemeToDocument, THEME_STORAGE_KEY, type ThemeMode } from "../lib/transport";

function readInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "system";
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark" || saved === "system") return saved;
  } catch {
    // ignore storage access issues
  }
  return "system";
}

function resolveScheme(mode: ThemeMode): "light" | "dark" {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

// Persisted appearance preference, kept in sync with OS scheme, document classes & MantineProvider.
export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [resolvedScheme, setResolvedScheme] = useState<"light" | "dark">(() =>
    resolveScheme(readInitialTheme())
  );

  useEffect(() => {
    let active = true;
    void api.getTheme().then((t) => {
      if (!active) return;
      setTheme(t);
      const isDark = applyThemeToDocument(t);
      setResolvedScheme(isDark ? "dark" : "light");
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isMyGo()) return;
    const applyDesktopPreferences = (prefs: ThemePreferences | undefined) => {
      document.documentElement.toggleAttribute(
        "data-reduce-transparency",
        Boolean(prefs?.reduceTransparency)
      );
    };
    applyDesktopPreferences(preferences());
    return onPreferences(applyDesktopPreferences);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const listener = () => {
      if (theme === "system") {
        const isDark = applyThemeToDocument("system");
        setResolvedScheme(isDark ? "dark" : "light");
      }
    };
    mq?.addEventListener?.("change", listener);
    return () => mq?.removeEventListener?.("change", listener);
  }, [theme]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      const next = event.newValue;
      if (next === "system" || next === "light" || next === "dark") {
        setTheme(next);
        const isDark = applyThemeToDocument(next);
        setResolvedScheme(isDark ? "dark" : "light");
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const changeTheme = useCallback((next: ThemeMode) => {
    setTheme(next);
    const isDark = applyThemeToDocument(next);
    setResolvedScheme(isDark ? "dark" : "light");
    void api.setTheme(next);
  }, []);

  return { theme, resolvedScheme, changeTheme };
}
