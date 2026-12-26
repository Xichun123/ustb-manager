import { useCallback, useEffect, useState } from "react";
import { api, type AuthStatus } from "../lib/transport";
import { clearSessionCache } from "../lib/cache";

// Restores the sign-in state on launch and exposes refresh / local sign-out transitions.
export function useAuthSession() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const refreshAuth = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const st = await api.getAuthStatus();
      setAuth((prev) => {
        if (prev?.studentId && prev.studentId !== st.studentId) {
          clearSessionCache();
        }
        return st;
      });
    } catch {
      setAuth({
        authenticated: false,
        wifiAuthenticated: false,
        wifiSaved: false,
        mode: "web-server",
      });
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth();
  }, [refreshAuth]);

  // The school session expired: drop the student identity but keep runtime/WiFi status.
  const markSignedOut = useCallback(() => {
    setAuth((prev) =>
      prev
        ? { ...prev, authenticated: false, studentId: undefined, studentName: undefined }
        : null
    );
  }, []);

  return { auth, checkingAuth, refreshAuth, markSignedOut };
}
