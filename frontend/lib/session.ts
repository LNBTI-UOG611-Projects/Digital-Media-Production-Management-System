"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { Session } from "@/lib/auth";

const KEY = "lova_session";

function readRaw(): string {
  try {
    return window.localStorage.getItem(KEY) ?? window.sessionStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function readSession(): Session | null {
  const raw = readRaw();
  try {
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

/** Change part of the saved session (for example a new access token) in the place it is stored. */
export function updateSession(patch: Partial<Session>) {
  for (const store of [window.localStorage, window.sessionStorage]) {
    const raw = store.getItem(KEY);
    if (raw) store.setItem(KEY, JSON.stringify({ ...JSON.parse(raw), ...patch }));
  }
}

export function clearSession() {
  window.localStorage.removeItem(KEY);
  window.sessionStorage.removeItem(KEY);
}

const subscribe = () => () => {};

/** undefined while loading, null when signed out, otherwise the session. */
export function useSession(): Session | null | undefined {
  const raw = useSyncExternalStore<string | undefined>(subscribe, readRaw, () => undefined);
  return useMemo(() => {
    if (raw === undefined) return undefined;
    if (raw === "") return null;
    try {
      return JSON.parse(raw) as Session;
    } catch {
      return null;
    }
  }, [raw]);
}
