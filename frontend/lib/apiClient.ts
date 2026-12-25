// Calls the Django API with the signed-in user's token. Use it from client components.
// Any role can use these: apiGet / apiPost / apiPatch / apiDelete. Errors are thrown as ApiError,
// whose message is ready to show to the user and whose .fields holds per-field messages from the server.
// In components, prefer the useApi / useAction hooks in "@/lib/useApiClient".
import { clearSession, readSession, updateSession } from "@/lib/session";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";

/** Field name -> messages, as Django REST Framework sends them for a 400 response. */
export type FieldErrors = Record<string, string[]>;

export class ApiError extends Error {
  status: number;
  fields: FieldErrors;
  constructor(message: string, status: number, fields: FieldErrors = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}
 
/** Turn a DRF error body ({"detail": "..."} or {"field": ["..."]}) into one readable message plus per-field messages. */
function readErrors(body: unknown): { message: string; fields: FieldErrors } | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Array.isArray(body) && body.length ? { message: body.map(String).join(" "), fields: {} } : null;
  }
  const fields: FieldErrors = {};
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    const list = Array.isArray(value) ? value : [value];
    fields[key] = list.filter((v) => v !== null && v !== undefined).map((v) => (typeof v === "string" ? v : JSON.stringify(v)));
  }
  const message = Object.values(fields).flat().join(" ");
  return message ? { message, fields } : null;
}

async function request<T>(path: string, init: RequestInit = {}, canRetry = true): Promise<T> {
  const session = readSession();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(session ? { Authorization: `Bearer ${session.access}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError("Cannot reach the server. Please try again later.", 0);
  }

  if (res.status === 401 && canRetry && session?.refresh) {
    // The access token has expired: get a new one with the refresh token, then try once more.
    const refreshed = await fetch(`${API_URL}/auth/token/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh: session.refresh }),
    }).catch(() => null);
    if (refreshed?.ok) {
      const { access } = (await refreshed.json()) as { access: string };
      updateSession({ access });
      return request<T>(path, init, false);
    }
    clearSession();
    // A full page load on purpose: it clears every bit of signed-in state.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login";
    throw new ApiError("Your session has expired. Please sign in again.", 401);
  }
  if (!res.ok) {
    const parsed = readErrors(await res.json().catch(() => null));
    if (res.status === 400 && parsed) throw new ApiError(parsed.message, 400, parsed.fields);
    if (res.status === 403) throw new ApiError(parsed?.message || "You do not have permission to do this.", 403);
    if (res.status === 404) throw new ApiError(parsed?.message || "This could not be found.", 404);
    throw new ApiError("Something went wrong. Please try again.", res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** Extra request headers, e.g. { "X-Chat-Token": token } for a guest's chatbot session. */
export type ExtraHeaders = Record<string, string>;

const send = <T,>(method: string, path: string, body?: unknown, headers?: ExtraHeaders) =>
  request<T>(path, { method, ...(headers ? { headers } : {}), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export const apiGet = <T,>(path: string, headers?: ExtraHeaders) => request<T>(path, headers ? { headers } : {});
export const apiPost = <T = unknown,>(path: string, body?: unknown, headers?: ExtraHeaders) => send<T>("POST", path, body ?? {}, headers);
export const apiPatch = <T = unknown,>(path: string, body?: unknown) => send<T>("PATCH", path, body ?? {});
export const apiDelete = (path: string) => send<void>("DELETE", path);
