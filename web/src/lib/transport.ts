import {
  AppService,
  type AcademicContext,
  type AcademicWarning,
  type AuthStatus,
  type CalendarDay,
  type CalendarMonth,
  type CreditCategory,
  type ExamItem,
  type FilterOption,
  type GradeComponent,
  type GradeItem,
  type GradePage,
  type GradeSummary,
  type NoticeArticle,
  type NoticeItem,
  type NoticeLink,
  type NoticePage,
  type PreflightResult,
  type ProgressCourse,
  type ProgressCoursePage,
  type ProgressCourseQuery,
  type ProgressModule,
  type ProgressSnapshot,
  type QRChallenge,
  type QRPollResult,
  type RuntimeInfo,
  type SMSChallenge,
  type ScheduleCourse,
  type SchedulePeriod,
  type ScheduleResult,
  type SelectionActionResult,
  type SelectionAnnouncement,
  type SelectionContext,
  type SelectionCourse,
  type SelectionCoursePage,
  type SelectionLogItem,
  type SelectionMethod,
  type SelectionQuery,
  type SelectionTermInfo,
  type Term,
  type TermOption,
  type TodaySnapshot,
  type UserProfile,
  type UserRole,
  type WarningCourse,
  type WifiAccount,
  type WifiBoundDevice,
  type WifiDashboard,
  type WifiLoginChallenge,
  type WifiMonthlyBill,
  type WifiOnlineDevice,
  type WifiPaymentRecord,
  type WifiPortalStatus,
} from "./mygo";
import { clearSessionCache } from "./cache";

export type {
  AcademicContext,
  AcademicWarning,
  AuthStatus,
  CalendarDay,
  CalendarMonth,
  CreditCategory,
  ExamItem,
  FilterOption,
  GradeComponent,
  GradeItem,
  GradePage,
  GradeSummary,
  NoticeArticle,
  NoticeItem,
  NoticeLink,
  NoticePage,
  PreflightResult,
  ProgressCourse,
  ProgressCoursePage,
  ProgressCourseQuery,
  ProgressModule,
  ProgressSnapshot,
  QRChallenge,
  QRPollResult,
  RuntimeInfo,
  SMSChallenge,
  ScheduleCourse,
  SchedulePeriod,
  ScheduleResult,
  SelectionActionResult,
  SelectionAnnouncement,
  SelectionContext,
  SelectionCourse,
  SelectionCoursePage,
  SelectionLogItem,
  SelectionMethod,
  SelectionQuery,
  SelectionTermInfo,
  Term,
  TermOption,
  TodaySnapshot,
  UserProfile,
  UserRole,
  WarningCourse,
  WifiAccount,
  WifiBoundDevice,
  WifiDashboard,
  WifiLoginChallenge,
  WifiMonthlyBill,
  WifiOnlineDevice,
  WifiPaymentRecord,
  WifiPortalStatus,
};

export type ScheduleKind = "personal" | "recommended" | "cart";
export type ThemeMode = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "ustb_theme_pref";
const DEFAULT_READ_TIMEOUT_MS = 15_000;
const DEFAULT_WRITE_TIMEOUT_MS = 30_000;

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

interface InternalCallOptions {
  isWrite?: boolean;
  notifyUnauthorized?: boolean;
}

export class ApiError extends Error {
  status?: number;
  isSessionExpired: boolean;
  isTimeout: boolean;
  isAborted: boolean;

  constructor(
    message: string,
    status?: number,
    opts?: { isTimeout?: boolean; isAborted?: boolean }
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.isTimeout = Boolean(opts?.isTimeout);
    this.isAborted = Boolean(opts?.isAborted);
    this.isSessionExpired =
      status === 401 ||
      message.includes("登录已失效") ||
      message.includes("请重新登录");
  }
}

export function isSessionExpiredError(err: unknown): boolean {
  if (err instanceof ApiError) return err.isSessionExpired;
  if (typeof err === "object" && err !== null) {
    const candidate = err as { isSessionExpired?: unknown; status?: unknown };
    if (candidate.isSessionExpired === true) return true;
    if (candidate.status === 401) return true;
  }
  return false;
}

export function isAbortError(err: unknown): boolean {
  if (err instanceof ApiError) return err.isAborted;
  if (typeof err === "object" && err !== null) {
    const name = (err as { name?: unknown }).name;
    return name === "AbortError";
  }
  return false;
}

export function getErrorMessage(err: unknown, fallback = "请求失败，请稍后重试"): string {
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (typeof err === "object" && err !== null) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) return msg.trim();
  }
  if (typeof err === "string" && err.trim()) return err.trim();
  return fallback;
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = null;
    }
  };
}

function notifyIfUnauthorized(err: unknown, shouldNotify: boolean): void {
  if (shouldNotify && isSessionExpiredError(err)) {
    clearSessionCache();
    unauthorizedHandler?.();
  }
}

function createAbortError(): Error {
  if (typeof DOMException !== "undefined") {
    return new DOMException("The operation was aborted.", "AbortError");
  }
  const err = new Error("The operation was aborted.");
  err.name = "AbortError";
  return err;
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

function safeStorageGet(key: string): string | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore restricted privacy storage errors.
  }
}

export function applyThemeToDocument(mode: ThemeMode): boolean {
  if (typeof document === "undefined") return false;
  const prefersDark =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = mode === "dark" || (mode === "system" && prefersDark);
  const root = document.documentElement;
  root.classList.toggle("dark", isDark);
  root.style.colorScheme = isDark ? "dark" : "light";

  const metas = document.querySelectorAll('meta[name="theme-color"]');
  metas.forEach((meta) => {
    if (mode === "system") {
      const media = meta.getAttribute("media") ?? "";
      if (media.includes("dark")) {
        meta.setAttribute("content", "#0e1522");
      } else {
        meta.setAttribute("content", "#f3f6fb");
      }
    } else {
      meta.setAttribute("content", isDark ? "#0e1522" : "#f3f6fb");
    }
  });
  return isDark;
}

async function raceIPC<T>(
  promise: Promise<T>,
  options?: RequestOptions
): Promise<T> {
  const signal = options?.signal;
  const timeoutMs = options?.timeoutMs;
  if (signal?.aborted) {
    throw createAbortError();
  }
  if (!signal && (!timeoutMs || timeoutMs <= 0)) {
    return promise;
  }
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(createAbortError());
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    if (timeoutMs && timeoutMs > 0) {
      timer = setTimeout(() => {
        cleanup();
        reject(new ApiError("请求超时，请检查网络后重试", 408, { isTimeout: true }));
      }, timeoutMs);
    }
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (err) => {
        cleanup();
        reject(err);
      }
    );
  });
}

async function wrapIPC<T>(
  fn: () => Promise<T | null>,
  options?: RequestOptions,
  internal: InternalCallOptions = {}
): Promise<T> {
  const shouldNotify = internal.notifyUnauthorized ?? true;
  try {
    if (options?.signal?.aborted) {
      throw createAbortError();
    }
    const val = await raceIPC(fn(), options);
    if (val === null || val === undefined) {
      throw new ApiError("本地核心返回了空响应");
    }
    return val;
  } catch (err) {
    if (isAbortError(err)) throw err;
    const apiErr =
      err instanceof ApiError ? err : new ApiError(getErrorMessage(err));
    notifyIfUnauthorized(apiErr, shouldNotify);
    throw apiErr;
  }
}

async function wrapIPCVoid(
  fn: () => Promise<void>,
  options?: RequestOptions,
  internal: InternalCallOptions = {}
): Promise<void> {
  const shouldNotify = internal.notifyUnauthorized ?? true;
  try {
    if (options?.signal?.aborted) {
      throw createAbortError();
    }
    await raceIPC(fn(), options);
  } catch (err) {
    if (isAbortError(err)) throw err;
    const apiErr =
      err instanceof ApiError ? err : new ApiError(getErrorMessage(err));
    notifyIfUnauthorized(apiErr, shouldNotify);
    throw apiErr;
  }
}

async function httpRequest<T>(
  path: string,
  init?: RequestInit,
  options?: RequestOptions,
  internal: InternalCallOptions = {}
): Promise<T> {
  const shouldNotify = internal.notifyUnauthorized ?? true;
  const externalSignal = options?.signal ?? init?.signal ?? undefined;
  if (externalSignal?.aborted) {
    throw createAbortError();
  }

  const timeoutMs =
    options?.timeoutMs ??
    (internal.isWrite ? DEFAULT_WRITE_TIMEOUT_MS : DEFAULT_READ_TIMEOUT_MS);

  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  try {
    const resp = await fetch(path, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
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
      const apiErr = new ApiError(detail, resp.status);
      notifyIfUnauthorized(apiErr, shouldNotify);
      throw apiErr;
    }
    return parsed as T;
  } catch (err) {
    if (timedOut) {
      throw new ApiError("请求超时，请检查网络后重试", 408, { isTimeout: true });
    }
    if (externalSignal?.aborted || isAbortError(err)) {
      throw createAbortError();
    }
    if (err instanceof ApiError) throw err;
    throw new ApiError(getErrorMessage(err, "网络连接失败，请稍后重试"));
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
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

const NO_UNAUTH_NOTIFY: InternalCallOptions = { notifyUnauthorized: false };
const WRITE_NO_RETRY: InternalCallOptions = { isWrite: true, notifyUnauthorized: true };
const WIFI_WRITE_NO_RETRY: InternalCallOptions = { isWrite: true, notifyUnauthorized: false };

export const api = {
  isDirectClient: () => detectMyGoRuntime(),

  getRuntimeInfo(options?: RequestOptions): Promise<RuntimeInfo> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getRuntimeInfo(), options, NO_UNAUTH_NOTIFY);
    }
    return httpRequest<RuntimeInfo>("/api/runtime", undefined, options, NO_UNAUTH_NOTIFY);
  },

  getAuthStatus(options?: RequestOptions): Promise<AuthStatus> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getAuthStatus(), options, NO_UNAUTH_NOTIFY);
    }
    return httpRequest<AuthStatus>("/api/auth/status", undefined, options, NO_UNAUTH_NOTIFY);
  },

  startQRLogin(options?: RequestOptions): Promise<QRChallenge> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.startQRLogin(), options, NO_UNAUTH_NOTIFY);
    }
    return httpRequest<QRChallenge>(
      "/api/auth/qr/start",
      { method: "POST" },
      options,
      NO_UNAUTH_NOTIFY
    );
  },

  pollQRLogin(challengeId: string, options?: RequestOptions): Promise<QRPollResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.pollQRLogin(challengeId), options, NO_UNAUTH_NOTIFY);
    }
    return httpRequest<QRPollResult>(
      "/api/auth/qr/poll",
      {
        method: "POST",
        body: JSON.stringify({ challengeId }),
      },
      options,
      NO_UNAUTH_NOTIFY
    );
  },

  startSMSLogin(options?: RequestOptions): Promise<SMSChallenge> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.startSMSLogin(), options, NO_UNAUTH_NOTIFY);
    }
    return httpRequest<SMSChallenge>(
      "/api/auth/sms/start",
      { method: "POST" },
      options,
      NO_UNAUTH_NOTIFY
    );
  },

  async sendSMSCode(
    challengeId: string,
    phone: string,
    x: number,
    y: number,
    options?: RequestOptions
  ): Promise<void> {
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(
        () => AppService.sendSMSCode(challengeId, phone, x, y),
        options,
        WIFI_WRITE_NO_RETRY
      );
      return;
    }
    await httpRequest(
      "/api/auth/sms/send",
      {
        method: "POST",
        body: JSON.stringify({ challengeId, phone, x, y }),
      },
      options,
      WIFI_WRITE_NO_RETRY
    );
  },

  async verifySMSLogin(
    challengeId: string,
    phone: string,
    smsCode: string,
    options?: RequestOptions
  ): Promise<AuthStatus> {
    const res = detectMyGoRuntime()
      ? await wrapIPC(
          () => AppService.verifySMSLogin(challengeId, phone, smsCode),
          options,
          WIFI_WRITE_NO_RETRY
        )
      : await httpRequest<AuthStatus>(
          "/api/auth/sms/verify",
          {
            method: "POST",
            body: JSON.stringify({ challengeId, phone, smsCode }),
          },
          options,
          WIFI_WRITE_NO_RETRY
        );
    clearSessionCache();
    return res;
  },

  async importByytCookies(cookie: string, options?: RequestOptions): Promise<AuthStatus> {
    const res = detectMyGoRuntime()
      ? await wrapIPC(() => AppService.importByytCookies(cookie), options, WIFI_WRITE_NO_RETRY)
      : await httpRequest<AuthStatus>(
          "/api/auth/cookie",
          {
            method: "POST",
            body: JSON.stringify({ cookie }),
          },
          options,
          WIFI_WRITE_NO_RETRY
        );
    clearSessionCache();
    return res;
  },

  async logoutByyt(options?: RequestOptions): Promise<void> {
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(() => AppService.logoutByyt(), options, WIFI_WRITE_NO_RETRY);
    } else {
      await httpRequest(
        "/api/auth/logout",
        { method: "POST" },
        options,
        WIFI_WRITE_NO_RETRY
      );
    }
    clearSessionCache();
  },

  getProfile(options?: RequestOptions): Promise<UserProfile> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getProfile(), options);
    }
    return httpRequest<UserProfile>("/api/profile", undefined, options);
  },

  getTodaySnapshot(options?: RequestOptions): Promise<TodaySnapshot> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getTodaySnapshot(), options);
    }
    return httpRequest<TodaySnapshot>(
      "/api/academic/today-cache",
      { cache: "no-store" },
      options
    );
  },

  getTerms(options?: RequestOptions): Promise<TermOption[]> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getTerms(), options);
    }
    return httpRequest<TermOption[]>("/api/academic/terms", undefined, options);
  },

  getAcademicContext(date = "", options?: RequestOptions): Promise<AcademicContext> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getAcademicContext(date), options);
    }
    return httpRequest<AcademicContext>(
      `/api/academic/context${buildQuery({ date })}`,
      undefined,
      options
    );
  },

  getCalendarMonth(
    term: string,
    month: number,
    options?: RequestOptions
  ): Promise<CalendarMonth> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getCalendarMonth(term, month), options);
    }
    return httpRequest<CalendarMonth>(
      `/api/academic/calendar${buildQuery({ term, month })}`,
      undefined,
      options
    );
  },

  getSchedule(
    year: string,
    semester: string,
    week = 0,
    kind: ScheduleKind = "personal",
    options?: RequestOptions
  ): Promise<ScheduleResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getSchedule(year, semester, week, kind), options);
    }
    return httpRequest<ScheduleResult>(
      `/api/schedule${buildQuery({ year, semester, week, kind })}`,
      undefined,
      options
    );
  },

  getGrades(
    year = "",
    semester = "",
    keyword = "",
    page = 1,
    pageSize = 50,
    options?: RequestOptions
  ): Promise<GradePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(
        () => AppService.getGrades(year, semester, keyword, page, pageSize),
        options
      );
    }
    return httpRequest<GradePage>(
      `/api/grades${buildQuery({ year, semester, keyword, page, pageSize })}`,
      undefined,
      options
    );
  },

  getGradeSummary(options?: RequestOptions): Promise<GradeSummary> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getGradeSummary(), options);
    }
    return httpRequest<GradeSummary>("/api/grades/summary", undefined, options);
  },

  getGradeComponents(
    taskId: string,
    gradeId: string,
    options?: RequestOptions
  ): Promise<GradeComponent[]> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getGradeComponents(taskId, gradeId), options);
    }
    return httpRequest<GradeComponent[]>(
      `/api/grades/components${buildQuery({ taskId, gradeId })}`,
      undefined,
      options
    );
  },

  getExams(year: string, semester: string, options?: RequestOptions): Promise<ExamItem[]> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getExams(year, semester), options);
    }
    return httpRequest<ExamItem[]>(
      `/api/exams${buildQuery({ year, semester })}`,
      undefined,
      options
    );
  },

  getNotices(page = 1, pageSize = 20, options?: RequestOptions): Promise<NoticePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getNotices(page, pageSize), options);
    }
    return httpRequest<NoticePage>(
      `/api/notices${buildQuery({ page, pageSize })}`,
      undefined,
      options
    );
  },

  getNoticeArticle(url: string, options?: RequestOptions): Promise<NoticeArticle> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getNoticeArticle(url), options);
    }
    return httpRequest<NoticeArticle>(
      `/api/notices/article${buildQuery({ url })}`,
      undefined,
      options
    );
  },

  getProgress(cutoffTerm = "", options?: RequestOptions): Promise<ProgressSnapshot> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getProgress(cutoffTerm), options);
    }
    return httpRequest<ProgressSnapshot>(
      `/api/progress${buildQuery({ cutoffTerm })}`,
      undefined,
      options
    );
  },

  getProgressCourses(
    query: ProgressCourseQuery,
    options?: RequestOptions
  ): Promise<ProgressCoursePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getProgressCourses(query), options);
    }
    return httpRequest<ProgressCoursePage>(
      "/api/progress/courses",
      {
        method: "POST",
        body: JSON.stringify(query),
      },
      options
    );
  },

  getWarnings(term = "", options?: RequestOptions): Promise<AcademicWarning> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getWarnings(term), options);
    }
    return httpRequest<AcademicWarning>(
      `/api/warnings${buildQuery({ term })}`,
      undefined,
      options
    );
  },

  getSelectionContext(options?: RequestOptions): Promise<SelectionContext> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getSelectionContext(), options);
    }
    return httpRequest<SelectionContext>("/api/selection/context", undefined, options);
  },

  queryAvailableCourses(
    q: SelectionQuery,
    options?: RequestOptions
  ): Promise<SelectionCoursePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.queryAvailableCourses(q), options);
    }
    return httpRequest<SelectionCoursePage>(
      "/api/selection/courses",
      {
        method: "POST",
        body: JSON.stringify(q),
      },
      options
    );
  },

  querySelectedCourses(options?: RequestOptions): Promise<SelectionCoursePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.querySelectedCourses(), options);
    }
    return httpRequest<SelectionCoursePage>("/api/selection/selected", undefined, options);
  },

  queryCart(methodCode: string, options?: RequestOptions): Promise<SelectionCoursePage> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.queryCart(methodCode), options);
    }
    return httpRequest<SelectionCoursePage>(
      `/api/selection/cart${buildQuery({ methodCode })}`,
      undefined,
      options
    );
  },

  querySelectionLogs(options?: RequestOptions): Promise<SelectionLogItem[]> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.querySelectionLogs(), options);
    }
    return httpRequest<SelectionLogItem[]>("/api/selection/logs", undefined, options);
  },

  preflightCourse(
    methodCode: string,
    actionId: string,
    options?: RequestOptions
  ): Promise<PreflightResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(
        () => AppService.preflightCourse(methodCode, actionId),
        options,
        WRITE_NO_RETRY
      );
    }
    return httpRequest<PreflightResult>(
      "/api/selection/preflight",
      {
        method: "POST",
        body: JSON.stringify({ methodCode, actionId }),
      },
      options,
      WRITE_NO_RETRY
    );
  },

  selectCourse(
    methodCode: string,
    actionId: string,
    options?: RequestOptions
  ): Promise<SelectionActionResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(
        () => AppService.selectCourse(methodCode, actionId),
        options,
        WRITE_NO_RETRY
      );
    }
    return httpRequest<SelectionActionResult>(
      "/api/selection/select",
      {
        method: "POST",
        body: JSON.stringify({ methodCode, actionId }),
      },
      options,
      WRITE_NO_RETRY
    );
  },

  addToCart(
    methodCode: string,
    actionId: string,
    options?: RequestOptions
  ): Promise<SelectionActionResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(
        () => AppService.addToCart(methodCode, actionId),
        options,
        WRITE_NO_RETRY
      );
    }
    return httpRequest<SelectionActionResult>(
      "/api/selection/cart/add",
      {
        method: "POST",
        body: JSON.stringify({ methodCode, actionId }),
      },
      options,
      WRITE_NO_RETRY
    );
  },

  dropCourse(
    methodCode: string,
    actionId: string,
    options?: RequestOptions
  ): Promise<SelectionActionResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(
        () => AppService.dropCourse(methodCode, actionId),
        options,
        WRITE_NO_RETRY
      );
    }
    return httpRequest<SelectionActionResult>(
      "/api/selection/drop",
      {
        method: "POST",
        body: JSON.stringify({ methodCode, actionId }),
      },
      options,
      WRITE_NO_RETRY
    );
  },

  removeFromCart(
    methodCode: string,
    actionIds: string[],
    options?: RequestOptions
  ): Promise<SelectionActionResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(
        () => AppService.removeFromCart(methodCode, actionIds),
        options,
        WRITE_NO_RETRY
      );
    }
    return httpRequest<SelectionActionResult>(
      "/api/selection/cart/remove",
      {
        method: "POST",
        body: JSON.stringify({ methodCode, actionIds }),
      },
      options,
      WRITE_NO_RETRY
    );
  },

  submitCart(methodCode: string, options?: RequestOptions): Promise<SelectionActionResult> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.submitCart(methodCode), options, WRITE_NO_RETRY);
    }
    return httpRequest<SelectionActionResult>(
      "/api/selection/cart/submit",
      {
        method: "POST",
        body: JSON.stringify({ methodCode }),
      },
      options,
      WRITE_NO_RETRY
    );
  },

  getWifiPortalStatus(options?: RequestOptions): Promise<WifiPortalStatus> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getWifiPortalStatus(), options, NO_UNAUTH_NOTIFY);
    }
    return httpRequest<WifiPortalStatus>("/api/wifi/portal", undefined, options, NO_UNAUTH_NOTIFY);
  },

  startWifiLogin(preferMode = "", options?: RequestOptions): Promise<WifiLoginChallenge> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.startWifiLogin(preferMode), options, NO_UNAUTH_NOTIFY);
    }
    return httpRequest<WifiLoginChallenge>(
      "/api/wifi/login/start",
      {
        method: "POST",
        body: JSON.stringify({ preferMode }),
      },
      options,
      NO_UNAUTH_NOTIFY
    );
  },

  verifyWifiLogin(
    token: string,
    account: string,
    password: string,
    captchaCode: string,
    remember = false,
    options?: RequestOptions
  ): Promise<AuthStatus> {
    if (detectMyGoRuntime()) {
      return wrapIPC(
        () => AppService.verifyWifiLogin(token, account, password, captchaCode, remember),
        options,
        WIFI_WRITE_NO_RETRY
      );
    }
    return httpRequest<AuthStatus>(
      "/api/wifi/login/verify",
      {
        method: "POST",
        body: JSON.stringify({ token, account, password, captchaCode, remember }),
      },
      options,
      WIFI_WRITE_NO_RETRY
    );
  },

  async logoutWifi(options?: RequestOptions): Promise<void> {
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(() => AppService.logoutWifi(), options, WIFI_WRITE_NO_RETRY);
      return;
    }
    await httpRequest("/api/wifi/logout", { method: "POST" }, options, WIFI_WRITE_NO_RETRY);
  },

  async forgetWifiCredentials(options?: RequestOptions): Promise<void> {
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(
        () => AppService.forgetWifiCredentials(),
        options,
        WIFI_WRITE_NO_RETRY
      );
      return;
    }
    await httpRequest(
      "/api/wifi/credentials/forget",
      { method: "POST" },
      options,
      WIFI_WRITE_NO_RETRY
    );
  },

  getWifiDashboard(
    year = new Date().getFullYear(),
    options?: RequestOptions
  ): Promise<WifiDashboard> {
    if (detectMyGoRuntime()) {
      return wrapIPC(() => AppService.getWifiDashboard(year), options, NO_UNAUTH_NOTIFY);
    }
    return httpRequest<WifiDashboard>(
      `/api/wifi/dashboard${buildQuery({ year })}`,
      undefined,
      options,
      NO_UNAUTH_NOTIFY
    );
  },

  async unbindWifiMAC(mac: string, options?: RequestOptions): Promise<void> {
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(() => AppService.unbindWifiMAC(mac), options, WIFI_WRITE_NO_RETRY);
      return;
    }
    await httpRequest(
      "/api/wifi/unbind",
      {
        method: "POST",
        body: JSON.stringify({ mac }),
      },
      options,
      WIFI_WRITE_NO_RETRY
    );
  },

  async getTheme(): Promise<ThemeMode> {
    if (detectMyGoRuntime()) {
      try {
        const val = await wrapIPC(() => AppService.getTheme(), undefined, NO_UNAUTH_NOTIFY);
        if (val === "light" || val === "dark" || val === "system") return val;
      } catch {
        // Fall back to local storage or system preference.
      }
    }
    const stored = safeStorageGet(THEME_STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
    return "system";
  },

  async setTheme(theme: ThemeMode): Promise<void> {
    safeStorageSet(THEME_STORAGE_KEY, theme);
    if (detectMyGoRuntime()) {
      await wrapIPCVoid(() => AppService.setTheme(theme), undefined, NO_UNAUTH_NOTIFY);
    }
  },
};
