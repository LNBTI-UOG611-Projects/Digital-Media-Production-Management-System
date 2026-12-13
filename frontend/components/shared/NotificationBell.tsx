"use client";

// The header's notification bell. Uses the shared notifications API (backend/apps/notifications):
//   GET  /notifications/unread-count/   {unread}
//   GET  /notifications/?page_size=10   {count, next, previous, results}
//   POST /notifications/{id}/read/
//   POST /notifications/read-all/

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { ApiError, apiGet, apiPost } from "@/lib/api";

type Notification = {
  id: number;
  kind: string;
  title: string;
  message: string;
  /** A frontend path to open, e.g. /owner/quotations/7. Empty when there is nothing to open. */
  link: string;
  is_read: boolean;
  created_at: string;
};

type Page = { count: number; results: Notification[] };

type ListState =
  | { status: "idle" | "loading" }
  | { status: "ready"; items: Notification[] }
  | { status: "unavailable" | "error"; message: string };

const POLL_MS = 60_000;

function timeAgo(iso: string) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export default function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [list, setList] = useState<ListState>({ status: "idle" });
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const titleId = useId();

  const refreshCount = useCallback(async () => {
    try {
      setUnread((await apiGet<{ unread: number }>("/notifications/unread-count/")).unread);
    } catch {
      // Quiet: the badge simply stays as it was. A lost session is handled by the page itself.
    }
  }, []);

  // Keep the badge current: on load, every minute, and when the tab gets focus again.
  useEffect(() => {
    const first = setTimeout(refreshCount, 0);
    const timer = setInterval(refreshCount, POLL_MS);
    window.addEventListener("focus", refreshCount);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("focus", refreshCount);
    };
  }, [refreshCount]);

  const loadList = useCallback(async () => {
    setList({ status: "loading" });
    try {
      const page = await apiGet<Page>("/notifications/?page_size=10");
      setList({ status: "ready", items: page.results });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setList({ status: "unavailable", message: "Notifications are not switched on yet." });
      } else {
        setList({ status: "error", message: err instanceof ApiError ? err.message : "Could not load notifications." });
      }
    }
  }, []);

  // Close on a click outside or Escape, like the account menu.
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle() {
    if (!open) {
      loadList();
      refreshCount();
    }
    setOpen(!open);
  }

  function markLocally(ids: number[] | "all") {
    setList((s) =>
      s.status === "ready"
        ? { ...s, items: s.items.map((n) => (ids === "all" || ids.includes(n.id) ? { ...n, is_read: true } : n)) }
        : s,
    );
  }

  async function openNotification(n: Notification) {
    if (!n.is_read) {
      markLocally([n.id]);
      setUnread((u) => Math.max(0, u - 1));
      apiPost(`/notifications/${n.id}/read/`, {}).catch(refreshCount);
    }
    if (n.link) {
      setOpen(false);
      router.push(n.link);
    }
  }

  async function readAll() {
    markLocally("all");
    setUnread(0);
    await apiPost("/notifications/read-all/", {}).catch(refreshCount);
  }

  const badge = unread > 9 ? "9+" : String(unread);
  const label = unread ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <div ref={wrapper} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={toggle}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className="relative flex h-10 w-10 items-center justify-center rounded-full text-charcoal hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
      >
        <Bell size={20} aria-hidden="true" />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-burgundy px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white"
          >
            {badge}
          </span>
        )}
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-labelledby={titleId}
          className="absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-line bg-white shadow-xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 id={titleId} className="font-display text-lg text-burgundy">Notifications</h2>
            {list.status === "ready" && list.items.some((n) => !n.is_read) && (
              <button
                type="button"
                onClick={readAll}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-burgundy hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
              >
                <CheckCheck size={14} aria-hidden="true" /> Mark all as read
              </button>
            )}
          </div>

          <div className="max-h-[min(26rem,70vh)] overflow-y-auto" aria-live="polite">
            {(list.status === "idle" || list.status === "loading") && (
              <p className="px-4 py-6 text-center text-sm text-muted" role="status">Loading…</p>
            )}
            {(list.status === "unavailable" || list.status === "error") && (
              <div className="px-4 py-6 text-center text-sm text-muted">
                <p>{list.message}</p>
                {list.status === "error" && (
                  <button type="button" onClick={loadList} className="mt-2 font-semibold text-burgundy underline">
                    Try again
                  </button>
                )}
              </div>
            )}
            {list.status === "ready" && list.items.length === 0 && (
              <p className="px-4 py-8 text-center text-sm text-muted">You&rsquo;re all caught up.</p>
            )}
            {list.status === "ready" && list.items.length > 0 && (
              <ul className="divide-y divide-line">
                {list.items.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openNotification(n)}
                      className={`flex w-full gap-3 px-4 py-3 text-left hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-burgundy ${
                        n.is_read ? "" : "bg-peach/15"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.is_read ? "bg-transparent" : "bg-burgundy"}`}
                      />
                      <span className="min-w-0 flex-1">
                        {!n.is_read && <span className="sr-only">Unread: </span>}
                        {n.title && <span className="block text-sm font-semibold">{n.title}</span>}
                        <span className={`block text-sm ${n.title ? "text-muted" : n.is_read ? "" : "font-semibold"}`}>
                          {n.message}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted">{timeAgo(n.created_at)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
