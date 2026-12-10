"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { apiGet } from "@/lib/apiClient";
import { fmtAgo, fmtDateTime } from "@/lib/format";
import { markAllRead, markRead, usePoll, type Notification, type NotificationPage } from "@/lib/notifications";
import { useAction } from "@/lib/useApiClient";

type Filter = "all" | "unread" | "read";

/**
 * Full notifications list for any role (render it from app/<role>/notifications/page.tsx).
 * All / Unread / Read tabs, mark one or all as read, "Show more" pages of 20. Refreshes with the bell (every 60 s).
 */
export default function NotificationsPage() {
  const [filter, setFilter] = useState<Filter>("all");
  const [pages, setPages] = useState(1);
  const [data, setData] = useState<{ key: string; items: Notification[]; count: number; more: boolean; unread: number }>();
  const [error, setError] = useState<string>();
  const act = useAction();
  const key = `${filter}:${pages}`;

  // Reloads every page shown so far, so marking one read or a 60-second refresh keeps the list in place.
  const load = useCallback(() => {
    const query = filter === "all" ? "" : `&${filter}=true`;
    const pageCalls = Array.from({ length: pages }, (_, i) =>
      // A page past the end (after items were read on the Unread tab) is a 404: treat it as empty.
      apiGet<NotificationPage>(`/notifications/?page=${i + 1}${query}`).catch((e) => {
        if (i > 0 && e?.status === 404) return null;
        throw e;
      }));
    Promise.all([apiGet<{ unread: number }>("/notifications/unread-count/"), ...pageCalls]).then(
      ([count, ...loaded]) => {
        const got = loaded.filter((p): p is NotificationPage => p !== null);
        const last = got[got.length - 1];
        // A new notification arriving between page calls shifts items down a page: drop the repeat.
        const items = [...new Map(got.flatMap((p) => p.results).map((n) => [n.id, n])).values()];
        setData({ key, items, count: last.count, more: last.next !== null && got.length === pages, unread: count.unread });
        setError(undefined);
      },
      (e) => setError(e instanceof Error ? e.message : "Could not load notifications."),
    );
  }, [filter, pages, key]);
  usePoll(load);

  const current = data?.key === key ? data : undefined;
  const changeFilter = (f: Filter) => { setFilter(f); setPages(1); };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHead
        title="Notifications"
        subtitle={data ? (data.unread ? `${data.unread} unread` : "You are all caught up") : undefined}
        actions={<Btn variant="outline" disabled={!data?.unread || act.busy} onClick={() => act.run(markAllRead)}>Mark all as read</Btn>}
      />
      <Tabs label="Show" value={filter} onChange={changeFilter} tabs={[{ value: "all", label: "All" }, { value: "unread", label: "Unread", count: data?.unread }, { value: "read", label: "Read" }]} />

      {act.error && <ErrorBox message={act.error} />}
      {error && <ErrorBox message={error} onRetry={load} />}
      {!data && !error && <Loading />}
      {data && (current ?? data).items.length === 0 && (
        <Empty>{filter === "unread" ? "No unread notifications." : filter === "read" ? "No read notifications yet." : "You have no notifications yet."}</Empty>
      )}

      {data && (current ?? data).items.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white" aria-busy={!current || undefined}>
          {(current ?? data).items.map((n) => (
            <li key={n.id} className={`flex items-start gap-3 px-4 py-3 ${n.is_read ? "" : "bg-peach/20"}`}>
              <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${n.is_read ? "bg-transparent" : "bg-burgundy"}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                {n.title && <p className="font-semibold text-charcoal">{n.title}</p>}
                <p className={n.is_read ? "text-muted" : "text-charcoal"}>{n.message}</p>
                <p className="mt-0.5 text-xs text-muted">
                  <time dateTime={n.created_at} title={fmtDateTime(n.created_at)}>{fmtAgo(n.created_at)}</time>
                  {!n.is_read && <span className="sr-only"> (unread)</span>}
                  {n.link && <> · <Link href={n.link} onClick={() => { if (!n.is_read) act.run(() => markRead(n.id)); }} className="font-semibold text-burgundy hover:underline">Open</Link></>}
                </p>
              </div>
              {!n.is_read && <Btn variant="ghost" small disabled={act.busy} onClick={() => act.run(() => markRead(n.id))}>Mark as read</Btn>}
            </li>
          ))}
        </ul>
      )}

      {current?.more && (
        <div className="text-center"><Btn variant="outline" onClick={() => setPages((p) => p + 1)}>Show more</Btn></div>
      )}
      {current && current.count > 0 && <p className="text-center text-xs text-muted">Showing {current.items.length} of {current.count}</p>}
    </div>
  );
}
