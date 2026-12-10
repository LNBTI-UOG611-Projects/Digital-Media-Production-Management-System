"use client";
// In-app notifications for every role. The API is role-neutral (/api/notifications/, built in apps/notifications):
//   GET  /notifications/?unread=true&page=   own notifications, newest first, 20 a page (?read=true for read ones only)
//   GET  /notifications/unread-count/        {"unread": n}
//   POST /notifications/<id>/read/           mark one read
//   POST /notifications/read-all/            mark all read
// Any component that changes read state calls notificationsChanged(), so the bell and the full page stay in step.

import { useCallback, useEffect, useState } from "react";
import { apiGet, apiPost } from "@/lib/apiClient";

export type Notification = { id: number; kind: string; title: string; message: string; link: string; is_read: boolean; created_at: string };
export type NotificationPage = { count: number; next: string | null; previous: string | null; results: Notification[] };

const CHANGED = "lova-notifications-changed";
export const POLL_MS = 60_000;

export const notificationsChanged = () => window.dispatchEvent(new Event(CHANGED));

export async function markRead(id: number) {
  await apiPost(`/notifications/${id}/read/`);
  notificationsChanged();
}

export async function markAllRead() {
  await apiPost<{ updated: number }>("/notifications/read-all/");
  notificationsChanged();
}

/** Calls `load` now, every 60 seconds while the tab is visible, when the tab comes back, and when read state changes. */
export function usePoll(load: () => void, intervalMs = POLL_MS) {
  useEffect(() => {
    load();
    const tick = () => { if (document.visibilityState === "visible") load(); };
    const timer = window.setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener(CHANGED, load);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener(CHANGED, load);
    };
  }, [load, intervalMs]);
}

/** The bell's data: unread count and the latest few items, refreshed by usePoll. */
export function useBell(latest = 6) {
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<Notification[] | undefined>();
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(() => {
    Promise.all([
      apiGet<{ unread: number }>("/notifications/unread-count/"),
      apiGet<NotificationPage>(`/notifications/?page_size=${latest}`),
    ]).then(
      ([count, page]) => { setUnread(count.unread); setItems(page.results); setError(undefined); },
      (e) => setError(e instanceof Error ? e.message : "Could not load notifications."),
    );
  }, [latest]);

  usePoll(load);
  return { unread, items, error, reload: load };
}
