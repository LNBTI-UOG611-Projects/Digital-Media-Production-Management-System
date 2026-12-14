import type { ReactNode } from "react";
import RequireRole from "@/components/dashboard/RequireRole";
import DashboardShell from "@/components/shared/DashboardShell";

// The shared sidebar layout (components/shared), which has the notification bell built in.
// The manager's menu is in lib/nav-config.ts.
export default function ManagerLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole role="manager">
      <DashboardShell role="manager" profileHref="/manager/profile">
        {children}
      </DashboardShell>
    </RequireRole>
  );
}
