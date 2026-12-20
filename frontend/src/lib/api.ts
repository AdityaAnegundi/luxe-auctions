import type { TokenResponse } from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");
const WS_BASE = (import.meta.env.VITE_WS_BASE_URL || "").replace(/\/+$/, "");

export function resolveApiUrl(path: string, apiBase = API_BASE): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const cleanBase = apiBase.replace(/\/+$/, "");
  return cleanBase ? `${cleanBase}${normalized}` : normalized;
}

export function resolveWsUrl(
  path: string,
  options: {
    wsBase?: string;
    apiBase?: string;
    protocol?: string;
    host?: string;
  } = {},
): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const cleanWs = (options.wsBase ?? WS_BASE).replace(/\/+$/, "");
  if (cleanWs) {
    const wsRoot = cleanWs.replace(/^http(s?):\/\//i, (_, s) => (s ? "wss://" : "ws://"));
    return `${wsRoot}${normalized}`;
  }
  const cleanApi = (options.apiBase ?? API_BASE).replace(/\/+$/, "");
  if (cleanApi) {
    const wsRoot = cleanApi.replace(/^http(s?):\/\//i, (_, s) => (s ? "wss://" : "ws://"));
    return `${wsRoot}${normalized}`;
  }
  const protocol =
    options.protocol ?? (typeof window !== "undefined" ? window.location.protocol : "http:");
  const host =
    options.host ?? (typeof window !== "undefined" ? window.location.host : "localhost:5173");
  const proto = protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${host}${normalized}`;
}

export function buildApiUrl(path: string): string {
  return resolveApiUrl(path, API_BASE);
}

export class ApiError extends Error {
  status: number;
  code: string;
  extra: Record<string, unknown>;

  constructor(status: number, message: string, code = "error", extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;
let onSessionExpired: (() => void) | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function setSessionExpiredHandler(cb: () => void): void {
  onSessionExpired = cb;
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const resp = await fetch(buildApiUrl("/api/v1/auth/refresh"), {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!resp.ok) {
        accessToken = null;
        return null;
      }
      const data: TokenResponse = await resp.json();
      accessToken = data.access_token;
      return data.access_token;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  retryOn401 = true,
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (accessToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const resp = await fetch(buildApiUrl(path), {
    ...options,
    headers,
    credentials: "include",
  });

  if (resp.status === 401 && retryOn401 && !path.includes("/auth/login") && !path.includes("/auth/refresh")) {
    const renewed = await refreshAccessToken();
    if (renewed) {
      headers.set("Authorization", `Bearer ${renewed}`);
      return apiRequest<T>(path, { ...options, headers }, false);
    }
    if (onSessionExpired) onSessionExpired();
  }

  if (resp.status === 204) return undefined as unknown as T;

  let json: Record<string, unknown> | null = null;
  const text = await resp.text();
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { detail: text };
    }
  }

  if (!resp.ok) {
    const detail = (json?.detail as string) || `Request failed (${resp.status})`;
    const code = (json?.code as string) || "http_error";
    throw new ApiError(resp.status, detail, code, json || {});
  }
  return json as T;
}

export function buildWsUrl(path: string): string {
  return resolveWsUrl(path, { wsBase: WS_BASE, apiBase: API_BASE });
}
