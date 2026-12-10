import axios, { AxiosError, InternalAxiosRequestConfig } from "axios";
import { getToken, clearAuth, getDeviceId } from "@/lib/auth";
import { showToast } from "@/lib/toast";
import { API_BASE } from "@/lib/config";
import { reportApiError } from "@/lib/monitor";

const BASE_URL = API_BASE;

export const api = axios.create({
  baseURL: BASE_URL,
  headers: { "Content-Type": "application/json" },
  timeout: 15_000,
});

// ── Request interceptor: attach Bearer token ────────────────────────────
api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    // Only skip auth header for the login endpoint
    const isLoginEndpoint = config.url === "/api/auth/login";
    // Lets the server recognise this browser and email a "new device" alert when it doesn't.
    // Not on register: an admin adding someone would otherwise tie the new account to the admin's browser.
    if (config.url === "/api/auth/login" || config.url === "/api/auth/login/verify") {
      const deviceId = getDeviceId();
      if (deviceId) config.headers.set("X-Device-Id", deviceId);
    }
    if (!isLoginEndpoint) {
      const token = getToken();
      if (token) {
        config.headers.set("Authorization", `Bearer ${token}`);
      }
    }
    return config;
  },
  (error) => Promise.reject(error),
);

// ── Response interceptor: handle 401 ────────────────────────────────────
api.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    const url = error.config?.url ?? "";
    const isAuthEndpoint = url.includes("/api/auth/");
    const isNonCriticalEndpoint = url.includes("/read") || url.includes("/presence");

    if (error.response?.status === 401 && !isAuthEndpoint && !isNonCriticalEndpoint) {
      console.warn("[api] 401 Unauthorized from core endpoint:", url);
      clearAuth();
      if (typeof window !== "undefined") {
        window.location.href = "/login";
      }
    }

    // Temporary password: the server refuses everything until a new one is chosen.
    const code = (error.response?.data as { code?: string } | undefined)?.code;
    if (error.response?.status === 403 && code === "PASSWORD_CHANGE_REQUIRED"
        && typeof window !== "undefined" && window.location.pathname !== "/change-password") {
      window.location.href = "/change-password";
    }

    // Rate limits and oversized uploads: tell the user instead of failing silently.
    const status = error.response?.status;
    // Server errors go to the error alerts (if they're turned on).
    if (status && status >= 500) reportApiError(error.config?.method, url, status);
    if ((status === 429 || status === 413) && !url.includes("/link-preview")) {
      showToast(apiErrorMessage(error) ?? (status === 429 ? "Slow down a little and try again." : "That file is too large."));
    }
    return Promise.reject(error);
  },
);

/** The server's error text (GlobalExceptionHandler puts it in `error`). */
export function apiErrorMessage(err: unknown): string | null {
  const data = (err as AxiosError<{ error?: string; message?: string }>)?.response?.data;
  return data?.error ?? data?.message ?? null;
}

// ── Convenience helpers ─────────────────────────────────────────────────
export const apiGet = <T>(url: string, params?: object) =>
  api.get<T>(url, { params }).then((r) => r.data);

export const apiPost = <T>(url: string, body?: unknown) =>
  api.post<T>(url, body).then((r) => r.data);

export const apiPostForm = <T>(url: string, form: FormData) =>
  api
    .post<T>(url, form, { headers: { "Content-Type": "multipart/form-data" } })
    .then((r) => r.data);

export const apiPut = <T>(url: string, body?: unknown) =>
  api.put<T>(url, body).then((r) => r.data);

export const apiDelete = <T>(url: string) =>
  api.delete<T>(url).then((r) => r.data);

/**
 * Send a chat message. If data-loss prevention flags it (HTTP 428), ask "send anyway?" and
 * re-send with dlpConfirmed. Returns null when the sender cancels.
 */
export async function postMessage<T>(url: string, body: object): Promise<T | null> {
  try {
    return await apiPost<T>(url, body);
  } catch (err) {
    if ((err as AxiosError)?.response?.status !== 428) throw err;
    if (!window.confirm(apiErrorMessage(err) ?? "This message may contain sensitive data. Send anyway?")) return null;
    return apiPost<T>(url, { ...body, dlpConfirmed: true });
  }
}

/**
 * True when the server gave no usable answer: no response at all (offline, timeout, or a proxy reply
 * the browser hides), or the proxy's 502/503/504 while the backend is starting or restarting.
 */
export function isServerUnreachable(err: unknown): boolean {
  if (!axios.isAxiosError(err)) return false;
  if (!err.response) return true;
  return err.response.status === 502 || err.response.status === 503 || err.response.status === 504;
}

/**
 * Run a request, retrying while the server is unreachable: after a deploy or restart the backend
 * can take up to a minute to answer. Gives up at once when the device itself is offline.
 */
export async function whileServerWakes<T>(fn: () => Promise<T>, onWaiting?: () => void, maxWaitMs = 75_000): Promise<T> {
  const start = Date.now();
  let delay = 2_000;
  for (;;) {
    try {
      return await fn();
    } catch (err) {
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      if (offline || !isServerUnreachable(err) || Date.now() - start + delay > maxWaitMs) throw err;
      onWaiting?.();
      await new Promise((r) => setTimeout(r, delay));
      delay = Math.min(delay * 1.6, 8_000);
    }
  }
}
