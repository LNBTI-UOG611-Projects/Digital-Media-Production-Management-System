import type { ReactNode } from "react";
import NotificationBell from "@/components/dashboard/NotificationBell";
import RequireRole from "@/components/dashboard/RequireRole";
import DashboardShell from "@/components/shared/DashboardShell";

// The shared sidebar layout (components/shared). The manager's menu is in lib/nav-config.ts.
export default function ManagerLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole role="manager">
      <DashboardShell role="manager" profileHref="/manager/profile" headerExtras={<NotificationBell allHref="/manager/notifications" />}>
        {children}
      </DashboardShell>
    </RequireRole>
  );
}
