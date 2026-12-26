import { useCallback, useEffect, useState } from "react";
import { api, applyThemeToDocument, THEME_STORAGE_KEY, type ThemeMode } from "../lib/transport";

// Persisted appearance preference, kept in sync with the OS scheme and other tabs.
export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>("system");

  useEffect(() => {
    let active = true;
    void api.getTheme().then((t) => {
      if (!active) return;
      setTheme(t);
      applyThemeToDocument(t);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    const listener = () => {
      if (theme === "system") applyThemeToDocument("system");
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
        applyThemeToDocument(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const changeTheme = useCallback((next: ThemeMode) => {
    setTheme(next);
    applyThemeToDocument(next);
    void api.setTheme(next);
  }, []);

  return { theme, changeTheme };
}
