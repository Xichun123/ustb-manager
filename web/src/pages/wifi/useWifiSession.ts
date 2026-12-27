import { useCallback, useEffect, useRef, useState } from "react";
import {
  api,
  getErrorMessage,
  isAbortError,
  isSessionExpiredError,
  type WifiDashboard,
  type WifiLoginChallenge,
  type WifiPortalStatus,
} from "../../lib/transport";
import { canUseSavedPassword, type WifiChannel } from "../../lib/wifi";

export function useWifiSession(defaultAccount = "") {
  const [portal, setPortal] = useState<WifiPortalStatus | null>(null);
  const [portalLoading, setPortalLoading] = useState(true);
  const [dash, setDash] = useState<(WifiDashboard & { offline?: boolean }) | null>(null);
  const [billYear, setBillYear] = useState(() => new Date().getFullYear());
  const [challenge, setChallenge] = useState<WifiLoginChallenge | null>(null);
  const [preferMode, setPreferMode] = useState<WifiChannel>("direct");
  const preferModeRef = useRef<WifiChannel>("direct");
  const [account, setAccount] = useState(defaultAccount);
  const [password, setPassword] = useState("");
  const [captcha, setCaptcha] = useState("");
  const [remember, setRemember] = useState(false);
  const [wifiSaved, setWifiSaved] = useState(false);
  const [savedAccount, setSavedAccount] = useState("");
  const [runtimeMode, setRuntimeMode] = useState<"client-direct" | "web-server" | "">("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [challengeLoading, setChallengeLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingUnbind, setPendingUnbind] = useState<{ mac: string; name?: string } | null>(null);
  const [unbinding, setUnbinding] = useState(false);

  const mountedRef = useRef(true);
  const portalSeq = useRef(0);
  const portalAbort = useRef<AbortController | null>(null);
  const challengeSeq = useRef(0);
  const challengeAbort = useRef<AbortController | null>(null);
  const dashboardSeq = useRef(0);
  const dashboardAbort = useRef<AbortController | null>(null);
  const billYearRef = useRef(billYear);
  billYearRef.current = billYear;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      portalSeq.current++;
      challengeSeq.current++;
      dashboardSeq.current++;
      portalAbort.current?.abort();
      challengeAbort.current?.abort();
      dashboardAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (defaultAccount) {
      setAccount((prev) => prev || defaultAccount);
    }
  }, [defaultAccount]);

  const loadPortal = useCallback(async () => {
    portalAbort.current?.abort();
    const controller = new AbortController();
    portalAbort.current = controller;
    const req = ++portalSeq.current;
    setPortalLoading(true);
    try {
      const st = await api.getWifiPortalStatus({ signal: controller.signal });
      if (!mountedRef.current || req !== portalSeq.current) return;
      setPortal(st);
      if (st.account) setAccount((prev) => prev || st.account || "");
    } catch (e) {
      if (!mountedRef.current || req !== portalSeq.current || isAbortError(e)) return;
      setPortal(null);
    } finally {
      if (mountedRef.current && req === portalSeq.current) setPortalLoading(false);
    }
  }, []);

  const loadCaptcha = useCallback(
    async (mode: WifiChannel, preserveError = false, prevToken = "") => {
      challengeAbort.current?.abort();
      const controller = new AbortController();
      challengeAbort.current = controller;
      const req = ++challengeSeq.current;
      if (!preserveError) setError(null);
      if (!prevToken) setChallenge(null);
      setChallengeLoading(true);
      try {
        const ch = await api.startWifiLogin(mode, {
          signal: controller.signal,
          prevToken,
        });
        if (!mountedRef.current || req !== challengeSeq.current) return;
        setChallenge(ch);
        setCaptcha("");
      } catch (e) {
        if (!mountedRef.current || req !== challengeSeq.current || isAbortError(e)) return;
        setChallenge(null);
        if (!preserveError) {
          setError(getErrorMessage(e, "无法连接校园网登录服务，请切换通道或重试"));
        }
      } finally {
        if (mountedRef.current && req === challengeSeq.current) setChallengeLoading(false);
      }
    },
    []
  );

  const loadDashboard = useCallback(
    async (
      yearOverride?: number,
      opts?: { modeOverride?: WifiChannel; keepExistingOnError?: boolean }
    ) => {
      dashboardAbort.current?.abort();
      const controller = new AbortController();
      dashboardAbort.current = controller;
      const req = ++dashboardSeq.current;
      const targetYear = yearOverride ?? billYearRef.current;
      const keepExisting = Boolean(opts?.keepExistingOnError);

      if (keepExisting) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const data = await api.getWifiDashboard(targetYear, { signal: controller.signal });
        if (!mountedRef.current || req !== dashboardSeq.current) return;
        setDash(data);
      } catch (e) {
        if (!mountedRef.current || req !== dashboardSeq.current || isAbortError(e)) return;
        const expired = isSessionExpiredError(e);
        if (!expired && keepExisting) {
          setError(getErrorMessage(e, "刷新校园网数据失败，请重试"));
          return;
        }
        setDash(null);
        const showErr = !expired;
        if (showErr) setError(getErrorMessage(e, "读取校园网状态失败，请重试"));
        setLoading(false);
        setRefreshing(false);
        void loadCaptcha(opts?.modeOverride ?? preferModeRef.current, showErr);
      } finally {
        if (mountedRef.current && req === dashboardSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [loadCaptcha]
  );

  useEffect(() => {
    let active = true;
    const authController = new AbortController();
    void loadPortal();
    void (async () => {
      let initialMode: WifiChannel = preferModeRef.current;
      try {
        const st = await api.getAuthStatus({ signal: authController.signal });
        if (!active || !mountedRef.current) return;
        const mode = st.mode === "client-direct" ? "client-direct" : "web-server";
        setRuntimeMode(mode);
        const saved = Boolean(st.wifiSaved);
        setWifiSaved(saved);
        setSavedAccount(saved ? st.wifiSavedAccount || "" : "");
        setRemember(saved || mode === "client-direct");
        if (saved && st.wifiSavedAccount) setAccount(st.wifiSavedAccount);
        if (st.wifiMode === "direct" || st.wifiMode === "webvpn") {
          initialMode = st.wifiMode;
          preferModeRef.current = st.wifiMode;
          setPreferMode(st.wifiMode);
        }
      } catch {
        // Ignore auth status probe failure; loadDashboard handles session state.
      }
      if (active && mountedRef.current) {
        await loadDashboard(billYearRef.current, { modeOverride: initialMode });
      }
    })();
    return () => {
      active = false;
      authController.abort();
    };
  }, [loadPortal, loadDashboard]);

  const changeMode = (mode: WifiChannel) => {
    if (submitting) return;
    preferModeRef.current = mode;
    setPreferMode(mode);
    void loadCaptcha(mode);
  };

  const login = async () => {
    const usingSaved = canUseSavedPassword(wifiSaved, savedAccount, account, password);
    if (!challenge || submitting || challengeLoading) return;
    if (!account.trim() || (!password && !usingSaved)) return;
    const attemptToken = challenge.token;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const auth = await api.verifyWifiLogin(
        attemptToken,
        account.trim(),
        password,
        captcha.trim(),
        remember
      );
      if (!mountedRef.current) return;
      setPassword("");
      const saved = Boolean(auth.wifiSaved);
      setWifiSaved(saved);
      setSavedAccount(saved ? auth.wifiSavedAccount || "" : "");
      setRemember(saved);
      await loadDashboard(billYearRef.current);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(getErrorMessage(e, "校园网登录失败，请检查账号或验证码"));
      void loadCaptcha(preferModeRef.current, true, attemptToken);
    } finally {
      if (mountedRef.current) setSubmitting(false);
    }
  };

  const forgetSaved = async () => {
    setError(null);
    setNotice(null);
    try {
      await api.forgetWifiCredentials();
      if (!mountedRef.current) return;
      setWifiSaved(false);
      setSavedAccount("");
      setRemember(false);
      setNotice("已清除记住的校园网密码");
    } catch (e) {
      if (mountedRef.current) setError(getErrorMessage(e, "清除记住的密码失败"));
    }
  };

  const confirmUnbind = async () => {
    if (!pendingUnbind || unbinding) return;
    const { mac } = pendingUnbind;
    setUnbinding(true);
    setError(null);
    setNotice(null);
    try {
      await api.unbindWifiMAC(mac);
      if (!mountedRef.current) return;
      setNotice(`已解绑设备 ${mac}`);
      await loadDashboard(billYearRef.current, { keepExistingOnError: true });
    } catch (e) {
      if (mountedRef.current) setError(getErrorMessage(e, "设备解绑失败，请稍后重试"));
    } finally {
      if (mountedRef.current) {
        setUnbinding(false);
        setPendingUnbind(null);
      }
    }
  };

  const logout = async () => {
    setNotice(null);
    setError(null);
    try {
      await api.logoutWifi();
      if (!mountedRef.current) return;
      setDash(null);
      void loadCaptcha(preferModeRef.current);
    } catch (cause) {
      if (mountedRef.current) setError(getErrorMessage(cause, "退出校园网失败"));
    }
  };

  const changeBillYear = (nextYear: number) => {
    setBillYear(nextYear);
    billYearRef.current = nextYear;
    void loadDashboard(nextYear, { keepExistingOnError: true });
  };

  return {
    portal,
    portalLoading,
    dash,
    billYear,
    challenge,
    preferMode,
    account,
    password,
    captcha,
    remember,
    wifiSaved,
    savedAccount,
    runtimeMode,
    loading,
    refreshing,
    challengeLoading,
    submitting,
    error,
    notice,
    pendingUnbind,
    unbinding,
    setAccount,
    setPassword,
    setCaptcha,
    setRemember,
    setPendingUnbind,
    loadPortal,
    refreshCaptcha: () =>
      loadCaptcha(
        preferModeRef.current,
        false,
        challenge?.captchaRequired ? challenge.token : ""
      ),
    refreshDashboard: () => loadDashboard(billYearRef.current, { keepExistingOnError: true }),
    changeMode,
    changeBillYear,
    login,
    forgetSaved,
    confirmUnbind,
    logout,
  };
}
