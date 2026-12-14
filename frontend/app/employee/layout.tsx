import PortalShell, { Icon, type NavItem } from "@/components/portal/PortalShell";

const nav: NavItem[] = [
  { href: "/employee", label: "Dashboard", icon: <Icon d={["M3 12l9-8 9 8", "M5 10v10h14V10"]} /> },
  { href: "/employee/schedule", label: "My schedule", icon: <Icon d={["M4 5h16v15H4z", "M4 9h16", "M8 3v4", "M16 3v4"]} /> },
  { href: "/employee/timesheet", label: "Timesheet & check-in", icon: <Icon d={["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"]} /> },
  { href: "/employee/tasks", label: "Tasks", icon: <Icon d={["M9 11l3 3 8-8", "M20 12v7H4V5h11"]} /> },
  { href: "/employee/deliverables", label: "Deliverables", icon: <Icon d={["M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1", "M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"]} /> },
  { href: "/employee/leave", label: "Leave", icon: <Icon d={["M12 3v18", "M5 8c2-3 12-3 14 0"]} /> },
  { href: "/employee/expenses", label: "Expense claims", icon: <Icon d={["M4 4h16v16l-3-2-3 2-2-2-2 2-3-2-3 2z", "M8 9h8", "M8 13h5"]} /> },
  { href: "/employee/feedback", label: "Feedback", icon: <Icon d={["M12 3l2.7 5.6 6.3.9-4.5 4.4 1 6.1L12 17l-5.6 3 1-6.1L3 9.5l6.3-.9z"]} /> },
];

export const metadata = { title: "Employee portal | Lova Studio" };

export default function EmployeeLayout({ children }: LayoutProps<"/employee">) {
  return (
    <PortalShell title="Employee portal" nav={nav} requireRole="employee">
      {children}
    </PortalShell>
  );
}
