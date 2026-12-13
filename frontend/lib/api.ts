// Signed-in requests to the Django API.
// Reads the session saved by lib/auth.ts, sends the access token, and refreshes it once when it has expired.

import type { Session } from "@/lib/auth";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";
const KEY = "lova_session";

/** Thrown for any failed request. status is 0 when the server could not be reached.
 *  fields holds the server's message for each rejected field (on a 400), e.g. { name: "Enter a name." } */
export class ApiError extends Error {
  status: number;
  fields: Record<string, string>;
  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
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

type Method = "GET" | "POST" | "PATCH" | "DELETE";

/** The first message in a DRF error value: "text", ["text"], or nested {field: ["text"]} from a nested serializer. */
function firstMessage(val: unknown): string {
  if (Array.isArray(val)) return val.length ? firstMessage(val[0]) : "";
  if (val && typeof val === "object") return firstMessage(Object.values(val)[0]);
  return String(val);
}

/** Turn an error body into a message and per-field messages. DRF sends {detail} or {field: [messages]}. */
async function readError(res: Response): Promise<ApiError> {
  const body: Record<string, unknown> = await res.json().catch(() => ({}));
  const fields: Record<string, string> = {};
  for (const [key, val] of Object.entries(body)) {
    if (key !== "detail") fields[key] = firstMessage(val);
  }
  const detail = typeof body.detail === "string" ? body.detail : undefined;
  const message =
    detail ??
    (res.status === 400 ? fields.non_field_errors ?? "Please fix the highlighted fields." : undefined) ??
    MESSAGES[res.status] ??
    "Something went wrong. Please try again.";
  return new ApiError(res.status, message, fields);
}

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const session = getSession();
  if (!session) throw new ApiError(401, MESSAGES[401]);

  // FormData (file uploads) is sent as-is: the browser sets the multipart Content-Type itself.
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const send = (token: string) =>
    fetch(`${API_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body !== undefined && !isForm ? { "Content-Type": "application/json" } : {}),
      },
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    }).catch(() => {
      throw new ApiError(0, "Cannot reach the server. Please try again later.");
    });

  let res = await send(session.access);
  if (res.status === 401) {
    const access = await refreshAccess(session);
    if (access) res = await send(access);
  }
  if (!res.ok) throw await readError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const apiGet = <T>(path: string) => request<T>("GET", path);
export const apiPost = <T>(path: string, body: unknown) => request<T>("POST", path, body);
export const apiPatch = <T>(path: string, body: unknown) => request<T>("PATCH", path, body);
export const apiDelete = (path: string) => request<void>("DELETE", path);
/** POST a file upload. Build the FormData with the field names the endpoint expects. */
export const apiUpload = <T>(path: string, form: FormData) => request<T>("POST", path, form);
