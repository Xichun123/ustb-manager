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
import { clearSessionCache } from "./cache";

export type * from "./mygo";

export type ScheduleKind = "personal" | "recommended" | "cart";
export type ThemeMode = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "ustb_theme_pref";
const DEFAULT_READ_TIMEOUT_MS = 15_000;
const DEFAULT_WRITE_TIMEOUT_MS = 30_000;

export interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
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
    // Local IPC errors only carry the message, so the session-expired wording is part of the contract.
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
    return candidate.isSessionExpired === true || candidate.status === 401;
  }
  return false;
}

export function isAbortError(err: unknown): boolean {
  if (err instanceof ApiError) return err.isAborted;
  if (typeof err === "object" && err !== null) {
    return (err as { name?: unknown }).name === "AbortError";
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

function createAbortError(): Error {
  return new DOMException("The operation was aborted.", "AbortError");
}

function timeoutError(): ApiError {
  return new ApiError("请求超时，请检查网络后重试", 408, { isTimeout: true });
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
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Privacy modes may forbid storage; the preference then lasts for this page only.
  }
}

function isThemeMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

export function applyThemeToDocument(mode: ThemeMode): boolean {
  if (typeof document === "undefined") return false;
  const prefersDark =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches;
  const isDark = mode === "dark" || (mode === "system" && prefersDark);
  const root = document.documentElement;
  root.classList.toggle("dark", isDark);
  root.style.colorScheme = isDark ? "dark" : "light";
  root.setAttribute("data-mantine-color-scheme", isDark ? "dark" : "light");

  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    const dark =
      mode === "system" ? (meta.getAttribute("media") ?? "").includes("dark") : isDark;
    meta.setAttribute("content", dark ? "#000000" : "#f5f5f7");
  });
  return isDark;
}

/**
 * Call policy shared by both transports:
 * - `write` calls get the longer timeout and are never retried by anyone;
 * - `notifyUnauthorized` signs the user out of BYYT on 401 (disabled for login and campus network calls,
 *   whose 401s mean something else).
 */
interface Policy {
  write?: boolean;
  notifyUnauthorized?: boolean;
}

const READ: Policy = { notifyUnauthorized: true };
const PUBLIC: Policy = { notifyUnauthorized: false };
const WRITE: Policy = { write: true, notifyUnauthorized: true };
const PUBLIC_WRITE: Policy = { write: true, notifyUnauthorized: false };

interface HttpRoute {
  path: string;
  init?: RequestInit;
}

type QueryValue = string | number | undefined;

function get(path: string, query: Record<string, QueryValue> = {}): HttpRoute {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== "" && v !== 0) q.set(k, String(v));
  }
  const s = q.toString();
  return { path: s ? `${path}?${s}` : path };
}

function post(path: string, body?: unknown): HttpRoute {
  return {
    path,
    init: { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) },
  };
}

function toApiError(err: unknown, fallback?: string): ApiError {
  return err instanceof ApiError ? err : new ApiError(getErrorMessage(err, fallback));
}

function reportUnauthorized(err: ApiError, policy: Policy): void {
  if (policy.notifyUnauthorized && err.isSessionExpired) {
    clearSessionCache();
    unauthorizedHandler?.();
  }
}

/** Races a local IPC promise against the caller's abort signal and optional timeout. */
function raceIPC<T>(promise: Promise<T>, options?: RequestOptions): Promise<T> {
  const signal = options?.signal;
  const timeoutMs = options?.timeoutMs ?? 0;
  if (!signal && timeoutMs <= 0) return promise;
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
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        cleanup();
        reject(timeoutError());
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

async function viaIPC<T>(
  fn: () => Promise<T>,
  options: RequestOptions | undefined,
  policy: Policy
): Promise<T> {
  try {
    return await raceIPC(fn(), options);
  } catch (err) {
    if (isAbortError(err)) throw err;
    const apiErr = toApiError(err);
    reportUnauthorized(apiErr, policy);
    throw apiErr;
  }
}

async function viaHTTP<T>(
  route: HttpRoute,
  options: RequestOptions | undefined,
  policy: Policy
): Promise<T> {
  const externalSignal = options?.signal;
  const timeoutMs =
    options?.timeoutMs ?? (policy.write ? DEFAULT_WRITE_TIMEOUT_MS : DEFAULT_READ_TIMEOUT_MS);

  const controller = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs)
      : undefined;

  try {
    const resp = await fetch(route.path, {
      credentials: "same-origin",
      cache: "no-store",
      ...route.init,
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
    });
    const text = await resp.text();
    let parsed: unknown;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    if (!resp.ok) {
      const body = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
      const detail = String(body.detail ?? body.message ?? body.title ?? `请求失败 (${resp.status})`);
      const apiErr = new ApiError(detail, resp.status);
      reportUnauthorized(apiErr, policy);
      throw apiErr;
    }
    return parsed as T;
  } catch (err) {
    if (timedOut) throw timeoutError();
    if (externalSignal?.aborted || isAbortError(err)) throw createAbortError();
    throw toApiError(err, "网络连接失败，请稍后重试");
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

/** Dispatches one API call to the local Go core (MyGo IPC) or the web server (HTTP). */
async function call<T>(
  ipc: () => Promise<T | null>,
  route: HttpRoute,
  options: RequestOptions | undefined,
  policy: Policy
): Promise<T> {
  if (options?.signal?.aborted) throw createAbortError();
  if (!detectMyGoRuntime()) return viaHTTP<T>(route, options, policy);
  const val = await viaIPC(ipc, options, policy);
  if (val === null || val === undefined) throw new ApiError("本地核心返回了空响应");
  return val;
}

/** Same as `call` for operations that only acknowledge success. */
async function exec(
  ipc: () => Promise<void>,
  route: HttpRoute,
  options: RequestOptions | undefined,
  policy: Policy
): Promise<void> {
  if (options?.signal?.aborted) throw createAbortError();
  if (detectMyGoRuntime()) {
    await viaIPC(ipc, options, policy);
  } else {
    await viaHTTP<unknown>(route, options, policy);
  }
}

/** Login and logout change the signed-in account, so cached per-session data is dropped afterwards. */
async function resetsSession<T>(pending: Promise<T>): Promise<T> {
  const res = await pending;
  clearSessionCache();
  return res;
}

type O = RequestOptions | undefined;

export const api = {
  isDirectClient: () => detectMyGoRuntime(),

  // ---- Runtime & BYYT authentication ----
  getRuntimeInfo: (o?: O) =>
    call<RuntimeInfo>(() => AppService.getRuntimeInfo(), get("/api/runtime"), o, PUBLIC),
  getAuthStatus: (o?: O) =>
    call<AuthStatus>(() => AppService.getAuthStatus(), get("/api/auth/status"), o, PUBLIC),
  startQRLogin: (o?: O) =>
    call<QRChallenge>(() => AppService.startQRLogin(), post("/api/auth/qr/start"), o, PUBLIC),
  pollQRLogin: (challengeId: string, o?: O) =>
    call<QRPollResult>(
      () => AppService.pollQRLogin(challengeId),
      post("/api/auth/qr/poll", { challengeId }),
      o,
      PUBLIC
    ),
  startSMSLogin: (o?: O) =>
    call<SMSChallenge>(() => AppService.startSMSLogin(), post("/api/auth/sms/start"), o, PUBLIC),
  sendSMSCode: (challengeId: string, phone: string, x: number, y: number, o?: O) =>
    exec(
      () => AppService.sendSMSCode(challengeId, phone, x, y),
      post("/api/auth/sms/send", { challengeId, phone, x, y }),
      o,
      PUBLIC_WRITE
    ),
  verifySMSLogin: (challengeId: string, phone: string, smsCode: string, o?: O) =>
    resetsSession(
      call<AuthStatus>(
        () => AppService.verifySMSLogin(challengeId, phone, smsCode),
        post("/api/auth/sms/verify", { challengeId, phone, smsCode }),
        o,
        PUBLIC_WRITE
      )
    ),
  importByytCookies: (cookie: string, o?: O) =>
    resetsSession(
      call<AuthStatus>(
        () => AppService.importByytCookies(cookie),
        post("/api/auth/cookie", { cookie }),
        o,
        PUBLIC_WRITE
      )
    ),
  logoutByyt: (o?: O) =>
    resetsSession(exec(() => AppService.logoutByyt(), post("/api/auth/logout"), o, PUBLIC_WRITE)),

  // ---- Academic reads ----
  getProfile: (o?: O) =>
    call<UserProfile>(() => AppService.getProfile(), get("/api/profile"), o, READ),
  getTodaySnapshot: (o?: O) =>
    call<TodaySnapshot>(() => AppService.getTodaySnapshot(), get("/api/academic/today-cache"), o, READ),
  getTerms: (o?: O) =>
    call<TermOption[]>(() => AppService.getTerms(), get("/api/academic/terms"), o, READ),
  getAcademicContext: (date = "", o?: O) =>
    call<AcademicContext>(
      () => AppService.getAcademicContext(date),
      get("/api/academic/context", { date }),
      o,
      READ
    ),
  getCalendarMonth: (term: string, month: number, o?: O) =>
    call<CalendarMonth>(
      () => AppService.getCalendarMonth(term, month),
      get("/api/academic/calendar", { term, month }),
      o,
      READ
    ),
  getSchedule: (year: string, semester: string, week = 0, kind: ScheduleKind = "personal", o?: O) =>
    call<ScheduleResult>(
      () => AppService.getSchedule(year, semester, week, kind),
      get("/api/schedule", { year, semester, week, kind }),
      o,
      READ
    ),
  getGrades: (year = "", semester = "", keyword = "", page = 1, pageSize = 50, o?: O) =>
    call<GradePage>(
      () => AppService.getGrades(year, semester, keyword, page, pageSize),
      get("/api/grades", { year, semester, keyword, page, pageSize }),
      o,
      READ
    ),
  getGradeSummary: (o?: O) =>
    call<GradeSummary>(() => AppService.getGradeSummary(), get("/api/grades/summary"), o, READ),
  getGradeComponents: (taskId: string, gradeId: string, o?: O) =>
    call<GradeComponent[]>(
      () => AppService.getGradeComponents(taskId, gradeId),
      get("/api/grades/components", { taskId, gradeId }),
      o,
      READ
    ),
  getExams: (year: string, semester: string, o?: O) =>
    call<ExamItem[]>(
      () => AppService.getExams(year, semester),
      get("/api/exams", { year, semester }),
      o,
      READ
    ),
  getNotices: (page = 1, pageSize = 20, o?: O) =>
    call<NoticePage>(
      () => AppService.getNotices(page, pageSize),
      get("/api/notices", { page, pageSize }),
      o,
      READ
    ),
  getNoticeArticle: (url: string, o?: O) =>
    call<NoticeArticle>(
      () => AppService.getNoticeArticle(url),
      get("/api/notices/article", { url }),
      o,
      READ
    ),
  getProgress: (cutoffTerm = "", o?: O) =>
    call<ProgressSnapshot>(
      () => AppService.getProgress(cutoffTerm),
      get("/api/progress", { cutoffTerm }),
      o,
      READ
    ),
  getProgressCourses: (query: ProgressCourseQuery, o?: O) =>
    call<ProgressCoursePage>(
      () => AppService.getProgressCourses(query),
      post("/api/progress/courses", query),
      o,
      READ
    ),
  getWarnings: (term = "", o?: O) =>
    call<AcademicWarning>(() => AppService.getWarnings(term), get("/api/warnings", { term }), o, READ),

  // ---- Course selection (writes: mandatory preflight on the server side, never retried) ----
  getSelectionContext: (o?: O) =>
    call<SelectionContext>(() => AppService.getSelectionContext(), get("/api/selection/context"), o, READ),
  queryAvailableCourses: (q: SelectionQuery, o?: O) =>
    call<SelectionCoursePage>(
      () => AppService.queryAvailableCourses(q),
      post("/api/selection/courses", q),
      o,
      READ
    ),
  querySelectedCourses: (o?: O) =>
    call<SelectionCoursePage>(
      () => AppService.querySelectedCourses(),
      get("/api/selection/selected"),
      o,
      READ
    ),
  queryCart: (methodCode: string, o?: O) =>
    call<SelectionCoursePage>(
      () => AppService.queryCart(methodCode),
      get("/api/selection/cart", { methodCode }),
      o,
      READ
    ),
  querySelectionLogs: (o?: O) =>
    call<SelectionLogItem[]>(() => AppService.querySelectionLogs(), get("/api/selection/logs"), o, READ),
  preflightCourse: (methodCode: string, actionId: string, o?: O) =>
    call<PreflightResult>(
      () => AppService.preflightCourse(methodCode, actionId),
      post("/api/selection/preflight", { methodCode, actionId }),
      o,
      WRITE
    ),
  selectCourse: (methodCode: string, actionId: string, o?: O) =>
    call<SelectionActionResult>(
      () => AppService.selectCourse(methodCode, actionId),
      post("/api/selection/select", { methodCode, actionId }),
      o,
      WRITE
    ),
  addToCart: (methodCode: string, actionId: string, o?: O) =>
    call<SelectionActionResult>(
      () => AppService.addToCart(methodCode, actionId),
      post("/api/selection/cart/add", { methodCode, actionId }),
      o,
      WRITE
    ),
  dropCourse: (methodCode: string, actionId: string, o?: O) =>
    call<SelectionActionResult>(
      () => AppService.dropCourse(methodCode, actionId),
      post("/api/selection/drop", { methodCode, actionId }),
      o,
      WRITE
    ),
  removeFromCart: (methodCode: string, actionIds: string[], o?: O) =>
    call<SelectionActionResult>(
      () => AppService.removeFromCart(methodCode, actionIds),
      post("/api/selection/cart/remove", { methodCode, actionIds }),
      o,
      WRITE
    ),
  submitCart: (methodCode: string, o?: O) =>
    call<SelectionActionResult>(
      () => AppService.submitCart(methodCode),
      post("/api/selection/cart/submit", { methodCode }),
      o,
      WRITE
    ),

  // ---- Campus network (independent login; its 401s never sign out of BYYT) ----
  getWifiPortalStatus: (o?: O) =>
    call<WifiPortalStatus>(() => AppService.getWifiPortalStatus(), get("/api/wifi/portal"), o, PUBLIC),
  startWifiLogin: (preferMode = "", o?: O & { prevToken?: string }) => {
    const prevToken = o?.prevToken?.trim() ?? "";
    return call<WifiLoginChallenge>(
      () =>
        prevToken
          ? AppService.refreshWifiLogin(preferMode, prevToken)
          : AppService.startWifiLogin(preferMode),
      post(
        "/api/wifi/login/start",
        prevToken ? { preferMode, prevToken } : { preferMode }
      ),
      o,
      PUBLIC
    );
  },
  verifyWifiLogin: (
    token: string,
    account: string,
    password: string,
    captchaCode: string,
    remember = false,
    o?: O
  ) =>
    call<AuthStatus>(
      () => AppService.verifyWifiLogin(token, account, password, captchaCode, remember),
      post("/api/wifi/login/verify", { token, account, password, captchaCode, remember }),
      o,
      PUBLIC_WRITE
    ),
  logoutWifi: (o?: O) =>
    exec(() => AppService.logoutWifi(), post("/api/wifi/logout"), o, PUBLIC_WRITE),
  forgetWifiCredentials: (o?: O) =>
    exec(
      () => AppService.forgetWifiCredentials(),
      post("/api/wifi/credentials/forget"),
      o,
      PUBLIC_WRITE
    ),
  getWifiDashboard: (year = new Date().getFullYear(), o?: O) =>
    call<WifiDashboard>(
      () => AppService.getWifiDashboard(year),
      get("/api/wifi/dashboard", { year }),
      o,
      PUBLIC
    ),
  unbindWifiMAC: (mac: string, o?: O) =>
    exec(() => AppService.unbindWifiMAC(mac), post("/api/wifi/unbind", { mac }), o, PUBLIC_WRITE),

  // ---- Theme (persisted locally; the desktop core also applies it to native window chrome) ----
  async getTheme(): Promise<ThemeMode> {
    if (detectMyGoRuntime()) {
      try {
        const val = await viaIPC(() => AppService.getTheme(), undefined, PUBLIC);
        if (isThemeMode(val)) return val;
      } catch {
        // The local preference below still reflects the last choice.
      }
    }
    const stored = safeStorageGet(THEME_STORAGE_KEY);
    return isThemeMode(stored) ? stored : "system";
  },

  async setTheme(theme: ThemeMode): Promise<void> {
    safeStorageSet(THEME_STORAGE_KEY, theme);
    if (detectMyGoRuntime()) {
      await viaIPC(() => AppService.setTheme(theme), undefined, PUBLIC);
    }
  },
};
