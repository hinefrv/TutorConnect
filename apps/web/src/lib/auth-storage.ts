
import { API_URL } from "@/lib/config";
const ACCESS_TOKEN_KEY = "tbp_access_token";
const REFRESH_TOKEN_KEY = "tbp_refresh_token";
const AUTH_CHANGED_EVENT = "tbp_auth_changed";
const COOKIE_SESSION_TOKEN = "__cookie_session__";

function notifyAuthChanged() {
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}

export function saveTokens(tokens: { accessToken: string; refreshToken: string }) {
  const hasServerIssuedSession = Boolean(tokens.accessToken || tokens.refreshToken);
  if (!hasServerIssuedSession) return;

  // Tokens are set by the API as httpOnly cookies; localStorage is kept clear by design.
  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
  notifyAuthChanged();
}

export function getAccessToken() {
  return window.localStorage.getItem(ACCESS_TOKEN_KEY) || (hasCookieSession() ? COOKIE_SESSION_TOKEN : null);
}

export function getRefreshToken() {
  return window.localStorage.getItem(REFRESH_TOKEN_KEY);
}

/** Ends the session here and on the server. Await it before leaving the page. */
export async function clearTokens() {
  // Nothing to end: stay silent, so listeners cannot call back into this.
  if (!getAccessToken()) return;

  window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_TOKEN_KEY);
  // Drop the readable marker at once; only the server can drop the httpOnly cookies.
  document.cookie = "tbp_session=; Max-Age=0; Path=/; SameSite=Strict";
  notifyAuthChanged();

  await fetch(`${API_URL}/auth/logout`, {
    method: "POST",
    credentials: "include",
    keepalive: true,
    signal: AbortSignal.timeout(5000),
  }).catch(() => undefined);
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;

/** False when the server rejected the session; throws when it could not be asked. */
function refreshSession() {
  refreshing ??= fetch(`${API_URL}/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
    .then((response) => {
      if (response.status >= 500 || response.status === 429) throw new ApiError("Máy chủ đang bận. Bạn thử lại sau nhé.", response.status);
      return response.ok;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

/**
 * fetch for the API. Access tokens last 15 minutes, so a 401 refreshes the
 * session and repeats the request. Only a session the server rejects is ended.
 */
export async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(url, { ...init, credentials: "include" });
  // Signing in and out answers for itself; /auth/me is an ordinary request.
  if (response.status !== 401 || /\/auth\/(?!me$)/.test(url) || !hasCookieSession()) return response;

  const renewed = await refreshSession();
  const headers = new Headers(init.headers);
  // Refreshing issues a new CSRF cookie.
  if (headers.has("X-CSRF-Token")) headers.set("X-CSRF-Token", await ensureCsrfToken());
  // Repeated even after a refusal: another tab may have just renewed the session.
  const retried = await fetch(url, { ...init, headers, credentials: "include" });
  if (retried.status === 401 && !renewed) void clearTokens();
  return retried;
}

export function isCookieSessionToken(token: string | null | undefined) {
  return token === COOKIE_SESSION_TOKEN;
}

export function getCsrfTokenFromCookie() {
  return getCookie("tbp_csrf_token");
}

export async function ensureCsrfToken() {
  const current = getCsrfTokenFromCookie();
  if (current) return current;

  const response = await fetch(`${API_URL}/auth/csrf-token`, {
    credentials: "include",
  });
  const body = await response.json().catch(() => null);

  if (!response.ok || typeof body?.csrfToken !== "string") {
    throw new Error("Không thể tạo mã bảo vệ phiên.");
  }

  return body.csrfToken as string;
}

export async function applyAuthHeaders(headers: Headers, token?: string | null, method = "GET") {
  if (token && !isCookieSessionToken(token)) {
    headers.set("Authorization", `Bearer ${token}`);
    return;
  }

  if (method.toUpperCase() !== "GET" && method.toUpperCase() !== "HEAD") {
    headers.set("X-CSRF-Token", await ensureCsrfToken());
  }
}

export function subscribeToAuthChanges(callback: () => void) {
  window.addEventListener(AUTH_CHANGED_EVENT, callback);
  window.addEventListener("storage", callback);

  return () => {
    window.removeEventListener(AUTH_CHANGED_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function hasCookieSession() {
  return getCookie("tbp_session") === "1";
}

function getCookie(name: string) {
  const prefix = `${name}=`;
  return (
    document.cookie
      .split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(prefix))
      ?.slice(prefix.length) || null
  );
}
