// Signed-in requests to the Django API. Adds the access token, refreshes it once when it has
// expired, and signs the user out when the refresh token has expired too.

import { clearSession, getSession, type Session } from "./auth";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";

/** A failed request. `fields` holds DRF's per-field messages, e.g. { to_date: "..." }. */
export class ApiError extends Error {
  status: number;
  fields: Record<string, string>;
  constructor(message: string, status: number, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

/** Thrown when there is no session or it can no longer be refreshed. */
export class SignedOutError extends ApiError {
  constructor() {
    super("Your session has ended. Please sign in again.", 401);
  }
}

function storeAccess(access: string) {
  for (const store of [window.localStorage, window.sessionStorage]) {
    const raw = store.getItem("lova_session");
    if (raw) store.setItem("lova_session", JSON.stringify({ ...(JSON.parse(raw) as Session), access }));
  }
}

let refreshing: Promise<string | null> | null = null;
function refreshAccess(refresh: string): Promise<string | null> {
  // Several requests can expire at once: share one refresh call between them.
  refreshing ??= fetch(`${API_URL}/auth/token/refresh/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refresh }),
  })
    .then(async (res) => (res.ok ? ((await res.json()) as { access: string }).access : null))
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

function flatten(body: unknown): Record<string, string> {
  const fields: Record<string, string> = {};
  if (body && typeof body === "object") {
    for (const [k, v] of Object.entries(body)) fields[k] = Array.isArray(v) ? String(v[0]) : String(v);
  }
  return fields;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const session = getSession();
  if (!session) throw new SignedOutError();

  const send = (token: string) =>
    fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body !== undefined && { "Content-Type": "application/json" }),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });

  let res: Response;
  try {
    res = await send(session.access);
    if (res.status === 401) {
      const access = await refreshAccess(session.refresh);
      if (!access) {
        clearSession();
        throw new SignedOutError();
      }
      storeAccess(access);
      res = await send(access);
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError("Cannot reach the server. Check that the backend is running.", 0);
  }

  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (res.ok) return body as T;

  const fields = flatten(body);
  const message =
    fields.detail ??
    (res.status === 400 ? "Please fix the highlighted fields." : res.status === 403 ? "You do not have access to this." : "Something went wrong. Please try again.");
  throw new ApiError(message, res.status, fields);
}
