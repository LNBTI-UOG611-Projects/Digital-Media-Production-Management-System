// Signed-in requests to the Django API.
// Reads the session saved by lib/auth.ts, sends the access token, and refreshes it once when it has expired.

import type { Session } from "@/lib/auth";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";
const KEY = "lova_session";

/** Thrown for any failed request. status is 0 when the server could not be reached. */
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The storage that holds the session: localStorage if "remember me" was ticked, otherwise sessionStorage. */
function sessionStore(): Storage | null {
  if (typeof window === "undefined") return null;
  if (window.localStorage.getItem(KEY)) return window.localStorage;
  if (window.sessionStorage.getItem(KEY)) return window.sessionStorage;
  return null;
}

export function getSession(): Session | null {
  const raw = sessionStore()?.getItem(KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Session;
  } catch {
    return null;
  }
}

export function clearSession() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(KEY);
  window.sessionStorage.removeItem(KEY);
}

/** Swap the refresh token for a new access token. Returns null if the refresh token is no longer valid. */
async function refreshAccess(session: Session): Promise<string | null> {
  const res = await fetch(`${API_URL}/auth/token/refresh/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh: session.refresh }),
  }).catch(() => null);
  if (!res?.ok) return null;
  const { access } = (await res.json()) as { access: string };
  sessionStore()?.setItem(KEY, JSON.stringify({ ...session, access }));
  return access;
}

const MESSAGES: Record<number, string> = {
  401: "Your session has ended. Please sign in again.",
  403: "You do not have access to this page.",
  404: "We could not find what you were looking for.",
};

export async function apiGet<T>(path: string): Promise<T> {
  const session = getSession();
  if (!session) throw new ApiError(401, MESSAGES[401]);

  const send = (token: string) =>
    fetch(`${API_URL}${path}`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => {
      throw new ApiError(0, "Cannot reach the server. Please try again later.");
    });

  let res = await send(session.access);
  if (res.status === 401) {
    const access = await refreshAccess(session);
    if (access) res = await send(access);
  }
  if (!res.ok) throw new ApiError(res.status, MESSAGES[res.status] ?? "Something went wrong. Please try again.");
  return (await res.json()) as T;
}
