"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useState, type ReactNode } from "react";
import { ROLE_HOME, type Role } from "@/lib/auth";
import { clearSession, useSession } from "@/lib/session";
import AccountMenu from "./AccountMenu";
import { Icon, type IconName } from "./icons";
import NotificationBell from "./NotificationBell";

export type NavItem = { label: string; href: string; icon: IconName };

/**
 * Sidebar + top bar for any role. Each member passes their own role and nav items:
 *   <DashboardShell role="manager" roleLabel="Manager" nav={[...]}>{children}</DashboardShell>
 *
 * The header has a notification bell (polls /api/notifications/ every 60 s) and an account menu.
 * They link to <role home>/notifications and <role home>/profile (e.g. /employee/notifications):
 * each role adds those two routes by rendering the shared pages:
 *   app/employee/notifications/page.tsx -> <NotificationsPage />   (components/notifications/NotificationsPage)
 *   app/employee/profile/page.tsx       -> <ProfilePage />         (components/account/ProfilePage)
 */
type ShellProps = { role: Role; roleLabel: string; nav: NavItem[]; children: ReactNode };

// usePathname() needs a Suspense boundary on pages whose address changes (like /manager/projects/5).
export default function DashboardShell(props: ShellProps) {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center text-muted" role="status">Loading…</div>}>
      <Shell {...props} />
    </Suspense>
  );
}

function Shell({ role, roleLabel, nav, children }: ShellProps) {
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (session === null) router.replace("/login");
    else if (session && session.role !== role) router.replace(ROLE_HOME[session.role]);
  }, [session, role, router]);

  if (!session || session.role !== role) {
    return <div className="flex min-h-screen items-center justify-center text-muted" role="status">Loading…</div>;
  }

  const home = ROLE_HOME[role];
  const signOut = () => { clearSession(); router.replace("/login"); };
  const isActive = (href: string) => (href === nav[0].href ? pathname === href : pathname.startsWith(href));

  const sidebar = (
    <nav aria-label={`${roleLabel} navigation`} className="flex h-full flex-col bg-burgundy text-ivory">
      <div className="flex items-center gap-3 px-5 py-5">
        <Image src="/lova-mark.png" alt="" width={32} height={39} className="h-9 w-auto" />
        <div>
          <p className="font-display text-xl leading-none tracking-wide">LOVA</p>
          <p className="mt-1 text-[11px] uppercase tracking-[0.2em] text-peach">{roleLabel}</p>
        </div>
      </div>
      <ul className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
        {nav.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={() => setOpen(false)}
              aria-current={isActive(item.href) ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg border-l-4 px-3 py-2.5 text-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-peach ${
                isActive(item.href) ? "border-peach bg-white/15 font-semibold" : "border-transparent hover:bg-wine"
              }`}
            >
              <Icon name={item.icon} />
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={signOut}
        className="m-3 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach"
      >
        <Icon name="logout" /> Sign out
      </button>
    </nav>
  );

  return (
    <div className="min-h-screen bg-ivory lg:flex">
      <aside className="hidden w-64 shrink-0 lg:block"><div className="fixed inset-y-0 w-64">{sidebar}</div></aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button aria-label="Close menu" className="absolute inset-0 bg-charcoal/60" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64">{sidebar}</div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-white px-4 py-3 sm:px-6">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setOpen(true)}
            className="rounded-md p-2 text-charcoal hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy lg:hidden"
          >
            <Icon name="menu" />
          </button>
          <p className="hidden text-sm text-muted lg:block">Lova Marketing Digital Agency</p>
          <div className="flex items-center gap-2">
            <NotificationBell allHref={`${home}/notifications`} />
            <AccountMenu name={session.name || roleLabel} roleLabel={roleLabel} profileHref={`${home}/profile`} onSignOut={signOut} />
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
