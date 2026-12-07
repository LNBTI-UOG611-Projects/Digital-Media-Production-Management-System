import type { ReactNode } from "react";
import DashboardShell, { type NavItem } from "@/components/dashboard/DashboardShell";

const nav: NavItem[] = [
  { label: "Dashboard", href: "/manager", icon: "dashboard" },
  { label: "Projects", href: "/manager/projects", icon: "projects" },
  { label: "Schedule", href: "/manager/schedule", icon: "calendar" },
  { label: "Employees", href: "/manager/employees", icon: "team" },
  { label: "Leave", href: "/manager/leave", icon: "leave" },
  { label: "Freelancers", href: "/manager/freelancers", icon: "freelancer" },
  { label: "Job board", href: "/manager/job-board", icon: "board" },
  { label: "Deliverables", href: "/manager/deliverables", icon: "check" },
  { label: "Equipment", href: "/manager/equipment", icon: "camera" },
  { label: "Ratings", href: "/manager/ratings", icon: "star" },
];

export default function ManagerLayout({ children }: { children: ReactNode }) {
  return (
    <DashboardShell role="manager" roleLabel="Manager" nav={nav}>
      {children}
    </DashboardShell>
  );
}
