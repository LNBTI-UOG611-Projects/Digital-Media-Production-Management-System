"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { fmtAgo } from "@/lib/format";
import { markAllRead, markRead, useBell, type Notification } from "@/lib/notifications";
import { Icon } from "./icons";

/**
 * The header bell for every role: unread badge, the latest items, mark one / all as read.
 * Polls every 60 seconds (only while the tab is visible). `allHref` is the role's full notifications page.
 */
export default function NotificationBell({ allHref }: { allHref: string }) {
  const router = useRouter();
  const { unread, items, error } = useBell();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState<string>();
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => { if (!wrapper.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);

  async function attempt(fn: () => Promise<unknown>) {
    setFailed(undefined);
    try { await fn(); } catch (e) { setFailed(e instanceof Error ? e.message : "Something went wrong."); }
  }

  async function openItem(n: Notification) {
    if (!n.is_read) await attempt(() => markRead(n.id));
    if (n.link) { setOpen(false); router.push(n.link); }
  }

  const badge = unread > 99 ? "99+" : String(unread);

  return (
    <div ref={wrapper} className="relative">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative rounded-full p-2 text-charcoal hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
      >
        <Icon name="bell" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-burgundy px-1.5 text-center text-[11px] font-semibold leading-5 text-white" aria-hidden="true">
            {badge}
          </span>
        )}
      </button>

      {open && (
        <div id={panelId} role="dialog" aria-label="Notifications" className="absolute right-0 z-40 mt-2 w-[22rem] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-line bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="font-semibold text-charcoal">Notifications</p>
            <button
              type="button"
              disabled={unread === 0}
              onClick={() => attempt(markAllRead)}
              className="text-xs font-semibold text-burgundy hover:underline disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
            >
              Mark all as read
            </button>
          </div>

          {(failed || (error && !items)) && <p role="alert" className="px-4 py-3 text-sm text-burgundy">{failed || error}</p>}
          {!items && !error && <p role="status" className="px-4 py-6 text-center text-sm text-muted">Loading…</p>}
          {items && items.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted">You have no notifications yet.</p>}

          {items && items.length > 0 && (
            <ul className="max-h-96 divide-y divide-line overflow-y-auto">
              {items.map((n) => (
                <li key={n.id} className={`flex gap-2 px-4 py-3 ${n.is_read ? "" : "bg-peach/20"}`}>
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.is_read ? "bg-transparent" : "bg-burgundy"}`} aria-hidden="true" />
                  <button type="button" onClick={() => openItem(n)} className="min-w-0 flex-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy">
                    {n.title && <span className="block text-sm font-semibold text-charcoal">{n.title}</span>}
                    <span className={`block text-sm ${n.is_read ? "text-muted" : "text-charcoal"}`}>{n.message}</span>
                    <span className="mt-0.5 block text-xs text-muted">{fmtAgo(n.created_at)}{n.is_read ? "" : " · unread"}</span>
                  </button>
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => attempt(() => markRead(n.id))}
                      aria-label={`Mark as read: ${n.title || n.message}`}
                      title="Mark as read"
                      className="h-fit shrink-0 rounded-md p-1 text-muted hover:bg-ivory hover:text-burgundy focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
                    >
                      <Icon name="check" className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          <Link href={allHref} onClick={() => setOpen(false)} className="block border-t border-line px-4 py-2.5 text-center text-sm font-semibold text-burgundy hover:bg-ivory">
            See all notifications
          </Link>
        </div>
      )}
    </div>
  );
}
