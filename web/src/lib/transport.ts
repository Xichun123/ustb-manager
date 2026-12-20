import {
  AppService,
  type AcademicContext,
  type AcademicWarning,
  type AuthStatus,
  type CalendarMonth,
  type ExamItem,
  type GradeComponent,
  type GradePage,
  type GradeSummary,
  type NoticeArticle,
  type NoticePage,
  type PreflightResult,
  type ProgressCoursePage,
  type ProgressCourseQuery,
  type ProgressSnapshot,
  type QRChallenge,
  type QRPollResult,
  type RuntimeInfo,
  type SMSChallenge,
  type ScheduleCourse,
  type ScheduleResult,
  type SelectionActionResult,
  type SelectionContext,
  type SelectionCoursePage,
  type SelectionLogItem,
  type SelectionQuery,
  type TermOption,
  type TodaySnapshot,
  type UserProfile,
  type WifiDashboard,
  type WifiLoginChallenge,
  type WifiPortalStatus,
} from "./mygo";

export type {
  AcademicContext,
  AcademicWarning,
  AuthStatus,
  CalendarMonth,
  ExamItem,
  GradeComponent,
  GradePage,
  GradeSummary,
  NoticeArticle,
  NoticePage,
  PreflightResult,
  ProgressCoursePage,
  ProgressCourseQuery,
  ProgressSnapshot,
  QRChallenge,
  QRPollResult,
  RuntimeInfo,
  SMSChallenge,
  ScheduleCourse,
  ScheduleResult,
  SelectionActionResult,
  SelectionContext,
  SelectionCoursePage,
  SelectionLogItem,
  SelectionQuery,
  TermOption,
  TodaySnapshot,
  UserProfile,
  WifiDashboard,
  WifiLoginChallenge,
  WifiPortalStatus,
};

export type ScheduleKind = "personal" | "recommended" | "cart";
export type ThemeMode = "system" | "light" | "dark";

export class ApiError extends Error {
  status?: number;
  isSessionExpired: boolean;

  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.isSessionExpired =
      status === 401 ||
      message.includes("登录已失效") ||
      message.includes("请重新登录");
  }
}

export function detectMyGoRuntime(win: Window = window): boolean {
  const w = win as unknown as Record<string, unknown>;
  const webkit = w.webkit as { messageHandlers?: { mygo?: unknown } } | undefined;
  const chrome = w.chrome as { webview?: unknown } | undefined;
  return (
    typeof w.__mygo !== "undefined" ||
    typeof w.mygoAndroid !== "undefined" ||
    typeof webkit?.messageHandlers?.mygo !== "undefined" ||
    typeof chrome?.webview !== "undefined" ||
    win.location.protocol === "mygo:" ||
    win.location.hostname === "mygo.localhost"
  );
}

async function wrapIPC<T>(fn: () => Promise<T | null>): Promise<T> {
  try {
    const val = await fn();
    if (val === null || val === undefined) {
      throw new ApiError("本地核心返回了空响应");
    }
    return val;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new ApiError(msg);
  }
}

async function wrapIPCVoid(fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new ApiError(msg);
  }
}

async function httpRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(path, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  const text = await resp.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  if (!resp.ok) {
    const detail =
      typeof parsed === "object" && parsed !== null
        ? String(
            (parsed as Record<string, unknown>).detail ??
              (parsed as Record<string, unknown>).message ??
              (parsed as Record<string, unknown>).title ??
              `请求失败 (${resp.status})`
          )
        : `请求失败 (${resp.status})`;
    throw new ApiError(detail, resp.status);
  }
  return parsed as T;
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "" && v !== 0) {
      q.set(k, String(v));
    }
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

const THEME_STORAGE_KEY = "ustb_theme_pref";

export const api = {
  isDirectClient: () => detectMyGoRuntime(),

  getRuntimeInfo(): Promise<RuntimeInfo> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getRuntimeInfo());
    }
    return httpRequest<RuntimeInfo>("/api/runtime");
  },

  getAuthStatus(): Promise<AuthStatus> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getAuthStatus());
    }
    return httpRequest<AuthStatus>("/api/auth/status");
  },

  startQRLogin(): Promise<QRChallenge> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.startQRLogin());
    }
    return httpRequest<QRChallenge>("/api/auth/qr/start", { method: "POST" });
  },

  pollQRLogin(challengeId: string): Promise<QRPollResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.pollQRLogin(challengeId));
    }
    return httpRequest<QRPollResult>("/api/auth/qr/poll", {
      method: "POST",
      body: JSON.stringify({ challengeId }),
    });
  },

  startSMSLogin(): Promise<SMSChallenge> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.startSMSLogin());
    }
    return httpRequest<SMSChallenge>("/api/auth/sms/start", { method: "POST" });
  },

  async sendSMSCode(challengeId: string, phone: string, x: number, y: number): Promise<void> {
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(() => AppService.sendSMSCode(challengeId, phone, x, y));
      return;
    }
    await httpRequest("/api/auth/sms/send", {
      method: "POST",
      body: JSON.stringify({ challengeId, phone, x, y }),
    });
  },

  verifySMSLogin(challengeId: string, phone: string, smsCode: string): Promise<AuthStatus> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.verifySMSLogin(challengeId, phone, smsCode));
    }
    return httpRequest<AuthStatus>("/api/auth/sms/verify", {
      method: "POST",
      body: JSON.stringify({ challengeId, phone, smsCode }),
    });
  },

  importByytCookies(cookie: string): Promise<AuthStatus> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.importByytCookies(cookie));
    }
    return httpRequest<AuthStatus>("/api/auth/cookie", {
      method: "POST",
      body: JSON.stringify({ cookie }),
    });
  },

  async logoutByyt(): Promise<void> {
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(() => AppService.logoutByyt());
      return;
    }
    await httpRequest("/api/auth/logout", { method: "POST" });
  },

  getProfile(): Promise<UserProfile> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getProfile());
    }
    return httpRequest<UserProfile>("/api/profile");
  },

  getTodaySnapshot(): Promise<TodaySnapshot> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getTodaySnapshot());
    }
    return httpRequest<TodaySnapshot>("/api/academic/today-cache", { cache: "no-store" });
  },

  getTerms(): Promise<TermOption[]> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getTerms());
    }
    return httpRequest<TermOption[]>("/api/academic/terms");
  },

  getAcademicContext(date = ""): Promise<AcademicContext> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getAcademicContext(date));
    }
    return httpRequest<AcademicContext>(`/api/academic/context${buildQuery({ date })}`);
  },

  getCalendarMonth(term: string, month: number): Promise<CalendarMonth> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getCalendarMonth(term, month));
    }
    return httpRequest<CalendarMonth>(`/api/academic/calendar${buildQuery({ term, month })}`);
  },

  getSchedule(year: string, semester: string, week = 0, kind: ScheduleKind = "personal"): Promise<ScheduleResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getSchedule(year, semester, week, kind));
    }
    return httpRequest<ScheduleResult>(`/api/schedule${buildQuery({ year, semester, week, kind })}`);
  },

  getGrades(year = "", semester = "", keyword = "", page = 1, pageSize = 50): Promise<GradePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getGrades(year, semester, keyword, page, pageSize));
    }
    return httpRequest<GradePage>(
      `/api/grades${buildQuery({ year, semester, keyword, page, pageSize })}`
    );
  },

  getGradeSummary(): Promise<GradeSummary> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getGradeSummary());
    }
    return httpRequest<GradeSummary>("/api/grades/summary");
  },

  getGradeComponents(taskId: string, gradeId: string): Promise<GradeComponent[]> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getGradeComponents(taskId, gradeId));
    }
    return httpRequest<GradeComponent[]>(
      `/api/grades/components${buildQuery({ taskId, gradeId })}`
    );
  },

  getExams(year: string, semester: string): Promise<ExamItem[]> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getExams(year, semester));
    }
    return httpRequest<ExamItem[]>(`/api/exams${buildQuery({ year, semester })}`);
  },

  getNotices(page = 1, pageSize = 20): Promise<NoticePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getNotices(page, pageSize));
    }
    return httpRequest<NoticePage>(`/api/notices${buildQuery({ page, pageSize })}`);
  },

  getNoticeArticle(url: string): Promise<NoticeArticle> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getNoticeArticle(url));
    }
    return httpRequest<NoticeArticle>(`/api/notices/article${buildQuery({ url })}`);
  },

  getProgress(cutoffTerm = ""): Promise<ProgressSnapshot> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getProgress(cutoffTerm));
    }
    return httpRequest<ProgressSnapshot>(`/api/progress${buildQuery({ cutoffTerm })}`);
  },

  getProgressCourses(query: ProgressCourseQuery): Promise<ProgressCoursePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getProgressCourses(query));
    }
    return httpRequest<ProgressCoursePage>("/api/progress/courses", {
      method: "POST",
      body: JSON.stringify(query),
    });
  },

  getWarnings(term = ""): Promise<AcademicWarning> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getWarnings(term));
    }
    return httpRequest<AcademicWarning>(`/api/warnings${buildQuery({ term })}`);
  },

  getSelectionContext(): Promise<SelectionContext> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getSelectionContext());
    }
    return httpRequest<SelectionContext>("/api/selection/context");
  },

  queryAvailableCourses(q: SelectionQuery): Promise<SelectionCoursePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.queryAvailableCourses(q));
    }
    return httpRequest<SelectionCoursePage>("/api/selection/courses", {
      method: "POST",
      body: JSON.stringify(q),
    });
  },

  querySelectedCourses(): Promise<SelectionCoursePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.querySelectedCourses());
    }
    return httpRequest<SelectionCoursePage>("/api/selection/selected");
  },

  queryCart(methodCode: string): Promise<SelectionCoursePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.queryCart(methodCode));
    }
    return httpRequest<SelectionCoursePage>(`/api/selection/cart${buildQuery({ methodCode })}`);
  },

  querySelectionLogs(): Promise<SelectionLogItem[]> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.querySelectionLogs());
    }
    return httpRequest<SelectionLogItem[]>("/api/selection/logs");
  },

  preflightCourse(methodCode: string, actionId: string): Promise<PreflightResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.preflightCourse(methodCode, actionId));
    }
    return httpRequest<PreflightResult>("/api/selection/preflight", {
      method: "POST",
      body: JSON.stringify({ methodCode, actionId }),
    });
  },

  selectCourse(methodCode: string, actionId: string): Promise<SelectionActionResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.selectCourse(methodCode, actionId));
    }
    return httpRequest<SelectionActionResult>("/api/selection/select", {
      method: "POST",
      body: JSON.stringify({ methodCode, actionId }),
    });
  },

  addToCart(methodCode: string, actionId: string): Promise<SelectionActionResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.addToCart(methodCode, actionId));
    }
    return httpRequest<SelectionActionResult>("/api/selection/cart/add", {
      method: "POST",
      body: JSON.stringify({ methodCode, actionId }),
    });
  },

  dropCourse(methodCode: string, actionId: string): Promise<SelectionActionResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.dropCourse(methodCode, actionId));
    }
    return httpRequest<SelectionActionResult>("/api/selection/drop", {
      method: "POST",
      body: JSON.stringify({ methodCode, actionId }),
    });
  },

  removeFromCart(methodCode: string, actionIds: string[]): Promise<SelectionActionResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.removeFromCart(methodCode, actionIds));
    }
    return httpRequest<SelectionActionResult>("/api/selection/cart/remove", {
      method: "POST",
      body: JSON.stringify({ methodCode, actionIds }),
    });
  },

  submitCart(methodCode: string): Promise<SelectionActionResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.submitCart(methodCode));
    }
    return httpRequest<SelectionActionResult>("/api/selection/cart/submit", {
      method: "POST",
      body: JSON.stringify({ methodCode }),
    });
  },

  getWifiPortalStatus(): Promise<WifiPortalStatus> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getWifiPortalStatus());
    }
    return httpRequest<WifiPortalStatus>("/api/wifi/portal");
  },

  startWifiLogin(preferMode = ""): Promise<WifiLoginChallenge> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.startWifiLogin(preferMode));
    }
    return httpRequest<WifiLoginChallenge>("/api/wifi/login/start", {
      method: "POST",
      body: JSON.stringify({ preferMode }),
    });
  },

  verifyWifiLogin(
    token: string,
    account: string,
    password: string,
    captchaCode: string,
    remember = false
  ): Promise<AuthStatus> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() =>
        AppService.verifyWifiLogin(token, account, password, captchaCode, remember)
      );
    }
    return httpRequest<AuthStatus>("/api/wifi/login/verify", {
      method: "POST",
      body: JSON.stringify({ token, account, password, captchaCode, remember }),
    });
  },

  async logoutWifi(): Promise<void> {
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(() => AppService.logoutWifi());
      return;
    }
    await httpRequest("/api/wifi/logout", { method: "POST" });
  },

  async forgetWifiCredentials(): Promise<void> {
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(() => AppService.forgetWifiCredentials());
      return;
    }
    await httpRequest("/api/wifi/credentials/forget", { method: "POST" });
  },

  getWifiDashboard(year = new Date().getFullYear()): Promise<WifiDashboard> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getWifiDashboard(year));
    }
    return httpRequest<WifiDashboard>(`/api/wifi/dashboard${buildQuery({ year })}`);
  },

  async unbindWifiMAC(mac: string): Promise<void> {
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(() => AppService.unbindWifiMAC(mac));
      return;
    }
    await httpRequest("/api/wifi/unbind", {
      method: "POST",
      body: JSON.stringify({ mac }),
    });
  },

  async getTheme(): Promise<ThemeMode> {
    if (detectMyGoRuntime()) {
      const val = await wrapIPC(() => AppService.getTheme());
      if (val === "light" || val === "dark" || val === "system") return val;
    }
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
    return "system";
  },

  async setTheme(theme: ThemeMode): Promise<void> {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(() => AppService.setTheme(theme));
    }
  },
};
