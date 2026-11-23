// Calls the Django API with the signed-in user's token. Use it from client components.
import { clearSession, readSession, updateSession } from "@/lib/session";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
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
  if (res.status === 403) throw new ApiError("You do not have permission to see this.", 403);
  if (!res.ok) throw new ApiError("Something went wrong. Please try again.", res.status);
  return res.json() as Promise<T>;
}

export const apiGet = <T,>(path: string) => request<T>(path);
