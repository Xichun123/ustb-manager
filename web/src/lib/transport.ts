import { isMyGo, type CallOptions, type Cancellable } from "mygo-runtime";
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

type IPCCall<T> = (opts?: CallOptions) => Promise<T>;

function ipc<A extends unknown[], R>(method: Cancellable<A, R>, ...args: A): IPCCall<R> {
  return (opts) => (opts ? method.with(opts)(...args) : method(...args));
}

async function withSignal<T>(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
  run: (signal?: AbortSignal) => Promise<T>,
  onError: (err: unknown) => never
): Promise<T> {
  if (externalSignal?.aborted) throw createAbortError();
  if (!externalSignal && timeoutMs <= 0) {
    try {
      return await run(undefined);
    } catch (err) {
      if (isAbortError(err)) throw createAbortError();
      return onError(err);
    }
  }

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
    return await run(controller.signal);
  } catch (err) {
    if (timedOut) throw timeoutError();
    if (externalSignal?.aborted || isAbortError(err)) throw createAbortError();
    return onError(err);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

function viaIPC<T>(
  fn: IPCCall<T>,
  options: RequestOptions | undefined,
  policy: Policy
): Promise<T> {
  return withSignal(
    options?.signal,
    options?.timeoutMs ?? 0,
    (signal) => fn(signal ? { signal } : undefined),
    (err) => {
      const apiErr = toApiError(err);
      reportUnauthorized(apiErr, policy);
      throw apiErr;
    }
  );
}

function viaHTTP<T>(
  route: HttpRoute,
  options: RequestOptions | undefined,
  policy: Policy
): Promise<T> {
  const timeoutMs =
    options?.timeoutMs ?? (policy.write ? DEFAULT_WRITE_TIMEOUT_MS : DEFAULT_READ_TIMEOUT_MS);
  return withSignal(
    options?.signal,
    timeoutMs,
    async (signal) => {
      const resp = await fetch(route.path, {
        credentials: "same-origin",
        cache: "no-store",
        ...route.init,
        signal,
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
        const body =
          typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
        const detail = String(
          body.detail ?? body.message ?? body.title ?? `请求失败 (${resp.status})`
        );
        const apiErr = new ApiError(detail, resp.status);
        reportUnauthorized(apiErr, policy);
        throw apiErr;
      }
      return parsed as T;
    },
    (err) => {
      throw toApiError(err, "网络连接失败，请稍后重试");
    }
  );
}

/** Dispatches one API call to the local Go core (MyGo IPC) or the web server (HTTP). */
async function call<T>(
  fn: IPCCall<T | null>,
  route: HttpRoute,
  options: RequestOptions | undefined,
  policy: Policy
): Promise<T> {
  if (!isMyGo()) return viaHTTP<T>(route, options, policy);
  const val = await viaIPC(fn, options, policy);
  if (val === null || val === undefined) throw new ApiError("本地核心返回了空响应");
  return val;
}

/** Same as `call` for operations that only acknowledge success. */
async function exec(
  fn: IPCCall<void>,
  route: HttpRoute,
  options: RequestOptions | undefined,
  policy: Policy
): Promise<void> {
  if (isMyGo()) {
    await viaIPC(fn, options, policy);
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
  isDirectClient: () => isMyGo(),

  // ---- Runtime & BYYT authentication ----
  getRuntimeInfo: (o?: O) =>
    call<RuntimeInfo>(ipc(AppService.getRuntimeInfo), get("/api/runtime"), o, PUBLIC),
  getAuthStatus: (o?: O) =>
    call<AuthStatus>(ipc(AppService.getAuthStatus), get("/api/auth/status"), o, PUBLIC),
  startQRLogin: (o?: O) =>
    call<QRChallenge>(ipc(AppService.startQRLogin), post("/api/auth/qr/start"), o, PUBLIC),
  pollQRLogin: (challengeId: string, o?: O) =>
    call<QRPollResult>(
      ipc(AppService.pollQRLogin, challengeId),
      post("/api/auth/qr/poll", { challengeId }),
      o,
      PUBLIC
    ),
  startSMSLogin: (o?: O) =>
    call<SMSChallenge>(ipc(AppService.startSMSLogin), post("/api/auth/sms/start"), o, PUBLIC),
  sendSMSCode: (challengeId: string, phone: string, x: number, y: number, o?: O) =>
    exec(
      ipc(AppService.sendSMSCode, challengeId, phone, x, y),
      post("/api/auth/sms/send", { challengeId, phone, x, y }),
      o,
      PUBLIC_WRITE
    ),
  verifySMSLogin: (challengeId: string, phone: string, smsCode: string, o?: O) =>
    resetsSession(
      call<AuthStatus>(
        ipc(AppService.verifySMSLogin, challengeId, phone, smsCode),
        post("/api/auth/sms/verify", { challengeId, phone, smsCode }),
        o,
        PUBLIC_WRITE
      )
    ),
  importByytCookies: (cookie: string, o?: O) =>
    resetsSession(
      call<AuthStatus>(
        ipc(AppService.importByytCookies, cookie),
        post("/api/auth/cookie", { cookie }),
        o,
        PUBLIC_WRITE
      )
    ),
  logoutByyt: (o?: O) =>
    resetsSession(exec(ipc(AppService.logoutByyt), post("/api/auth/logout"), o, PUBLIC_WRITE)),

  // ---- Academic reads ----
  getProfile: (o?: O) =>
    call<UserProfile>(ipc(AppService.getProfile), get("/api/profile"), o, READ),
  getTodaySnapshot: (o?: O) =>
    call<TodaySnapshot>(ipc(AppService.getTodaySnapshot), get("/api/academic/today-cache"), o, READ),
  getTerms: (o?: O) =>
    call<TermOption[]>(ipc(AppService.getTerms), get("/api/academic/terms"), o, READ),
  getAcademicContext: (date = "", o?: O) =>
    call<AcademicContext>(
      ipc(AppService.getAcademicContext, date),
      get("/api/academic/context", { date }),
      o,
      READ
    ),
  getCalendarMonth: (term: string, month: number, o?: O) =>
    call<CalendarMonth>(
      ipc(AppService.getCalendarMonth, term, month),
      get("/api/academic/calendar", { term, month }),
      o,
      READ
    ),
  getSchedule: (year: string, semester: string, week = 0, kind: ScheduleKind = "personal", o?: O) =>
    call<ScheduleResult>(
      ipc(AppService.getSchedule, year, semester, week, kind),
      get("/api/schedule", { year, semester, week, kind }),
      o,
      READ
    ),
  getGrades: (year = "", semester = "", keyword = "", page = 1, pageSize = 50, o?: O) =>
    call<GradePage>(
      ipc(AppService.getGrades, year, semester, keyword, page, pageSize),
      get("/api/grades", { year, semester, keyword, page, pageSize }),
      o,
      READ
    ),
  getGradeSummary: (o?: O) =>
    call<GradeSummary>(ipc(AppService.getGradeSummary), get("/api/grades/summary"), o, READ),
  getGradeComponents: (taskId: string, gradeId: string, o?: O) =>
    call<GradeComponent[]>(
      ipc(AppService.getGradeComponents, taskId, gradeId),
      get("/api/grades/components", { taskId, gradeId }),
      o,
      READ
    ),
  getExams: (year: string, semester: string, o?: O) =>
    call<ExamItem[]>(
      ipc(AppService.getExams, year, semester),
      get("/api/exams", { year, semester }),
      o,
      READ
    ),
  getNotices: (page = 1, pageSize = 20, o?: O) =>
    call<NoticePage>(
      ipc(AppService.getNotices, page, pageSize),
      get("/api/notices", { page, pageSize }),
      o,
      READ
    ),
  getNoticeArticle: (url: string, o?: O) =>
    call<NoticeArticle>(
      ipc(AppService.getNoticeArticle, url),
      get("/api/notices/article", { url }),
      o,
      READ
    ),
  getProgress: (cutoffTerm = "", o?: O) =>
    call<ProgressSnapshot>(
      ipc(AppService.getProgress, cutoffTerm),
      get("/api/progress", { cutoffTerm }),
      o,
      READ
    ),
  getProgressCourses: (query: ProgressCourseQuery, o?: O) =>
    call<ProgressCoursePage>(
      ipc(AppService.getProgressCourses, query),
      post("/api/progress/courses", query),
      o,
      READ
    ),
  getWarnings: (term = "", o?: O) =>
    call<AcademicWarning>(ipc(AppService.getWarnings, term), get("/api/warnings", { term }), o, READ),

  // ---- Course selection (writes: mandatory preflight on the server side, never retried) ----
  getSelectionContext: (o?: O) =>
    call<SelectionContext>(ipc(AppService.getSelectionContext), get("/api/selection/context"), o, READ),
  queryAvailableCourses: (q: SelectionQuery, o?: O) =>
    call<SelectionCoursePage>(
      ipc(AppService.queryAvailableCourses, q),
      post("/api/selection/courses", q),
      o,
      READ
    ),
  querySelectedCourses: (o?: O) =>
    call<SelectionCoursePage>(
      ipc(AppService.querySelectedCourses),
      get("/api/selection/selected"),
      o,
      READ
    ),
  queryCart: (methodCode: string, o?: O) =>
    call<SelectionCoursePage>(
      ipc(AppService.queryCart, methodCode),
      get("/api/selection/cart", { methodCode }),
      o,
      READ
    ),
  querySelectionLogs: (o?: O) =>
    call<SelectionLogItem[]>(ipc(AppService.querySelectionLogs), get("/api/selection/logs"), o, READ),
  preflightCourse: (methodCode: string, actionId: string, o?: O) =>
    call<PreflightResult>(
      ipc(AppService.preflightCourse, methodCode, actionId),
      post("/api/selection/preflight", { methodCode, actionId }),
      o,
      WRITE
    ),
  selectCourse: (methodCode: string, actionId: string, o?: O) =>
    call<SelectionActionResult>(
      ipc(AppService.selectCourse, methodCode, actionId),
      post("/api/selection/select", { methodCode, actionId }),
      o,
      WRITE
    ),
  addToCart: (methodCode: string, actionId: string, o?: O) =>
    call<SelectionActionResult>(
      ipc(AppService.addToCart, methodCode, actionId),
      post("/api/selection/cart/add", { methodCode, actionId }),
      o,
      WRITE
    ),
  dropCourse: (methodCode: string, actionId: string, o?: O) =>
    call<SelectionActionResult>(
      ipc(AppService.dropCourse, methodCode, actionId),
      post("/api/selection/drop", { methodCode, actionId }),
      o,
      WRITE
    ),
  removeFromCart: (methodCode: string, actionIds: string[], o?: O) =>
    call<SelectionActionResult>(
      ipc(AppService.removeFromCart, methodCode, actionIds),
      post("/api/selection/cart/remove", { methodCode, actionIds }),
      o,
      WRITE
    ),
  submitCart: (methodCode: string, o?: O) =>
    call<SelectionActionResult>(
      ipc(AppService.submitCart, methodCode),
      post("/api/selection/cart/submit", { methodCode }),
      o,
      WRITE
    ),

  // ---- Campus network (independent login; its 401s never sign out of BYYT) ----
  getWifiPortalStatus: (o?: O) =>
    call<WifiPortalStatus>(ipc(AppService.getWifiPortalStatus), get("/api/wifi/portal"), o, PUBLIC),
  startWifiLogin: (preferMode = "", o?: O & { prevToken?: string }) => {
    const prevToken = o?.prevToken?.trim() ?? "";
    return call<WifiLoginChallenge>(
      prevToken
        ? ipc(AppService.refreshWifiLogin, preferMode, prevToken)
        : ipc(AppService.startWifiLogin, preferMode),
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
      ipc(AppService.verifyWifiLogin, token, account, password, captchaCode, remember),
      post("/api/wifi/login/verify", { token, account, password, captchaCode, remember }),
      o,
      PUBLIC_WRITE
    ),
  logoutWifi: (o?: O) =>
    exec(ipc(AppService.logoutWifi), post("/api/wifi/logout"), o, PUBLIC_WRITE),
  forgetWifiCredentials: (o?: O) =>
    exec(
      ipc(AppService.forgetWifiCredentials),
      post("/api/wifi/credentials/forget"),
      o,
      PUBLIC_WRITE
    ),
  getWifiDashboard: (year = new Date().getFullYear(), o?: O) =>
    call<WifiDashboard>(
      ipc(AppService.getWifiDashboard, year),
      get("/api/wifi/dashboard", { year }),
      o,
      PUBLIC
    ),
  unbindWifiMAC: (mac: string, o?: O) =>
    exec(ipc(AppService.unbindWifiMAC, mac), post("/api/wifi/unbind", { mac }), o, PUBLIC_WRITE),

  // ---- Theme (persisted locally; the desktop core also applies it to native window chrome) ----
  async getTheme(): Promise<ThemeMode> {
    if (isMyGo()) {
      try {
        const val = await viaIPC(ipc(AppService.getTheme), undefined, PUBLIC);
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
    if (isMyGo()) {
      await viaIPC(ipc(AppService.setTheme, theme), undefined, PUBLIC);
    }
  },
};
