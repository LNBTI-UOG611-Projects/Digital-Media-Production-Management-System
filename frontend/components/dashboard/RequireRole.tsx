"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ROLE_HOME, type Role } from "@/lib/auth";
import { useSession } from "@/lib/session";

/**
 * Shows its children only to a signed-in user of `role`. Others go to /login, or to their own role's home.
 * Wrap a role's layout in it:  <RequireRole role="manager"><DashboardShell role="manager">…</DashboardShell></RequireRole>
 */
export default function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const session = useSession();
  const router = useRouter();

  useEffect(() => {
    if (session === null) router.replace("/login");
    else if (session && session.role !== role) router.replace(ROLE_HOME[session.role]);
  }, [session, role, router]);

  if (!session || session.role !== role) {
    return <div className="flex min-h-screen items-center justify-center text-muted" role="status">Loading…</div>;
  }
  return children;
}
