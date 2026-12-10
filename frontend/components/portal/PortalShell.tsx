"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ROLE_HOME, clearSession, getSession, type Role, type Session } from "@/lib/auth";
import { getNotifications, markAllRead } from "@/lib/notifications";
import { fmtDate } from "./ui";

export type NavItem = { href: string; label: string; icon: ReactNode };

// Read the saved session without a hydration mismatch: the server always renders "no session".
let cached: { raw: string | null; session: Session | null } = { raw: null, session: null };
function readSession(): Session | null {
  const raw = window.localStorage.getItem("lova_session") ?? window.sessionStorage.getItem("lova_session");
  if (raw !== cached.raw) cached = { raw, session: getSession() };
  return cached.session;
}
const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

type BellItem = { id: number; text: string; when: string; unread: boolean };

export default function PortalShell({
  title,
  nav,
  notifications: sample = [],
  requireRole,
  children,
}: {
  title: string;
  nav: NavItem[];
  /** Sample notifications for preview portals. Ignored when `requireRole` is set (real ones are loaded). */
  notifications?: { id: number; text: string; when: string }[];
  /** Only this role may use the portal: others are sent to sign in or to their own portal. */
  requireRole?: Role;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const session = useSyncExternalStore(subscribe, readSession, () => null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const allowed = !requireRole || session?.role === requireRole;
  const [items, setItems] = useState<BellItem[]>(() => sample.map((n) => ({ ...n, unread: true })));

  useEffect(() => {
    if (!requireRole) return;
    const s = getSession();
    if (!s) router.replace("/login");
    else if (s.role !== requireRole) router.replace(ROLE_HOME[s.role]);
  }, [requireRole, router]);

  useEffect(() => {
    if (!requireRole || !allowed) return;
    getNotifications()
      .then((page) =>
        setItems(page.results.map((n) => ({ id: n.id, text: n.title ? `${n.title}: ${n.message}` : n.message, when: fmtDate(n.created_at), unread: !n.is_read }))),
      )
      .catch(() => {}); // the bell is optional; pages show their own errors
  }, [requireRole, allowed]);

  const unread = items.filter((n) => n.unread).length;

  function openBell() {
    setBellOpen((o) => !o);
    if (unread === 0) return;
    setItems((all) => all.map((n) => ({ ...n, unread: false })));
    if (requireRole) markAllRead().catch(() => {});
  }

  const name = session?.name || "Guest";
  const initials = name.split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase();
  const isActive = (href: string) => (href === nav[0].href ? pathname === href : pathname.startsWith(href));

  function signOut() {
    clearSession();
    router.push("/login");
  }

  const links = (
    <ul className="space-y-1">
      {nav.map((item) => (
        <li key={item.href}>
          <Link
            href={item.href}
            onClick={() => setMenuOpen(false)}
            aria-current={isActive(item.href) ? "page" : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
              isActive(item.href) ? "bg-white/15 font-semibold text-white" : "text-white/75 hover:bg-white/10 hover:text-white"
            }`}
          >
            <span className="h-5 w-5 shrink-0">{item.icon}</span>
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <div className="flex min-h-screen bg-ivory">
      {/* Sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-gradient-to-b from-burgundy to-wine p-4 lg:flex">
        <Link href="/" className="mb-1 px-3 font-display text-xl font-bold text-white">
          Lova Studio
        </Link>
        <p className="mb-6 px-3 text-xs uppercase tracking-widest text-peach">{title}</p>
        <nav aria-label={`${title} navigation`} className="flex-1">{links}</nav>
        <button onClick={signOut} className="rounded-lg px-3 py-2.5 text-left text-sm text-white/75 hover:bg-white/10 hover:text-white">
          Sign out
        </button>
      </aside>

      {/* Sidebar (mobile drawer) */}
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button aria-label="Close menu" className="absolute inset-0 bg-charcoal/50" onClick={() => setMenuOpen(false)} />
          <aside className="relative flex h-full w-64 flex-col bg-gradient-to-b from-burgundy to-wine p-4">
            <p className="mb-6 px-3 font-display text-xl font-bold text-white">{title}</p>
            <nav aria-label={`${title} navigation`} className="flex-1">{links}</nav>
            <button onClick={signOut} className="rounded-lg px-3 py-2.5 text-left text-sm text-white/75 hover:bg-white/10">
              Sign out
            </button>
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-white px-4 sm:px-6">
          <button onClick={() => setMenuOpen(true)} aria-label="Open menu" className="rounded-lg p-2 text-burgundy hover:bg-ivory lg:hidden">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <p className="flex-1 truncate text-sm text-muted">
            Welcome back, <span className="font-semibold text-charcoal">{name}</span>
          </p>

          <div className="relative">
            <button
              onClick={openBell}
              aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
              aria-expanded={bellOpen}
              className="relative rounded-full p-2 text-burgundy hover:bg-ivory"
            >
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              {unread > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-white">
                  {unread}
                </span>
              )}
            </button>
            {bellOpen && (
              <div className="absolute right-0 mt-2 w-80 rounded-xl border border-line bg-white p-2 shadow-xl">
                <p className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-muted">Notifications</p>
                {items.length === 0 ? (
                  <p className="px-2 py-3 text-sm text-muted">You have no notifications.</p>
                ) : (
                  <ul className="max-h-96 overflow-y-auto">
                    {items.map((n) => (
                      <li key={n.id} className="rounded-lg px-2 py-2 text-sm hover:bg-ivory">
                        <p className="text-charcoal">{n.text}</p>
                        <p className="text-xs text-muted">{n.when}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-peach text-sm font-bold text-burgundy" aria-hidden="true">
            {initials}
          </span>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          {allowed ? children : <div aria-busy="true" className="h-64 animate-pulse rounded-xl border border-line bg-white" />}
        </main>
      </div>
    </div>
  );
}

/** Small outline icon from one or more SVG path strings. */
export function Icon({ d }: { d: string[] }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d.map((p) => (
        <path key={p} d={p} />
      ))}
    </svg>
  );
}
