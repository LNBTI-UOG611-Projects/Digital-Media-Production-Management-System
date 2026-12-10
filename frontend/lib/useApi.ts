"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError, apiGet, clearSession } from "@/lib/api";

export type ApiState<T> =
  | { status: "loading" }
  | { status: "error"; error: ApiError }
  | { status: "ready"; data: T };

/** Load a GET endpoint. Sends the user to /login if their session has ended. */
export function useApi<T>(path: string) {
  const router = useRouter();
  const [state, setState] = useState<ApiState<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiGet<T>(path)
      .then((data) => !cancelled && setState({ status: "ready", data }))
      .catch((err: unknown) => {
        if (cancelled) return;
        const error = err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again.");
        if (error.status === 401) {
          clearSession();
          router.replace("/login");
        }
        setState({ status: "error", error });
      });
    return () => {
      cancelled = true;
    };
  }, [path, attempt, router]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  /** Change the loaded data in place, e.g. after a save, without fetching again. */
  const setData = useCallback((update: (data: T) => T) => {
    setState((s) => (s.status === "ready" ? { status: "ready", data: update(s.data) } : s));
  }, []);

  return { state, retry, setData };
}
