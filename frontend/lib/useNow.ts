"use client";

import { useSyncExternalStore } from "react";

// The current time, refreshed every minute. Reads 0 while Next.js pre-renders the page (no clock there),
// so only use it in parts that render after data has loaded in the browser.

let current = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  if (!timer) {
    current = Date.now(); // React re-reads the snapshot after subscribing, so a stale time is replaced at once
    timer = setInterval(() => {
      current = Date.now();
      listeners.forEach((l) => l());
    }, 60_000);
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

const getSnapshot = () => (current ||= Date.now());

export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, () => 0);
}
