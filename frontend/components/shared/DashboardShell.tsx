
"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { Menu } from "lucide-react";
import Sidebar from "@/components/shared/Sidebar/Sidebar";
import NotificationBell from "@/components/shared/NotificationBell";
import UserMenu from "@/components/shared/UserMenu";
import { getSession } from "@/lib/api";
import { ROLE_LABEL, navConfig } from "@/lib/nav-config";
import type { Role } from "@/lib/types/nav";

const noSubscribe = () => () => {};

/** The signed-in user's name from the saved session, or the fallback on the server and when signed out. */
function useSessionName(fallback: string) {
  return useSyncExternalStore(
    noSubscribe,
    () => getSession()?.name || fallback,
    () => fallback
  );
}

type Props = {
  role: Role;
  children: React.ReactNode;
  /** Optional, shown in the header before the account menu (e.g. a notification bell). */
  headerExtras?: React.ReactNode;
  /** Optional, adds a "Profile & settings" link to the account menu. */
  profileHref?: string;
};

/** The page frame for a signed-in role: sidebar on the left, header with the account menu on top. */
export default function DashboardShell({
  role,
  children,
  headerExtras,
  profileHref,
}: Props) {
  const roleLabel = ROLE_LABEL[role];
  const userName = useSessionName(roleLabel);
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeMobile = useCallback(() => setMobileOpen(false), []);

  return (
    <div className="min-h-screen bg-ivory text-charcoal md:flex print:bg-white">
      <div className="contents print:hidden">
        <Sidebar
          sections={navConfig[role]}
          home={`/${role}`}
          roleLabel={roleLabel}
          mobileOpen={mobileOpen}
          onMobileClose={closeMobile}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="print:hidden sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-white px-4 py-3 md:px-8">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            aria-expanded={mobileOpen}
            aria-controls="sidebar"
            className="rounded-md border border-line p-2 text-charcoal hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy md:hidden"
          >
            <Menu size={20} aria-hidden="true" />
          </button>

          <p className="hidden font-display text-lg text-burgundy md:block">
            {roleLabel} workspace
          </p>

          <div className="flex items-center gap-2">
            {headerExtras}
            <NotificationBell />
            <UserMenu
              name={userName}
              roleLabel={roleLabel}
              profileHref={profileHref}
            />
          </div>
        </header>

        <main className="flex-1 px-4 py-6 md:px-8 print:p-0">
          {children}
        </main>
      </div>
    </div>
  );
}
