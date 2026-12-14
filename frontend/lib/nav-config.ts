// The sidebar menu for each role. Paths follow the page list in the project brief.
import type { NavSection, Role } from "./types/nav";

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  freelancer: "Freelancer",
};

export const navConfig: Record<Role, NavSection[]> = {
  owner: [
    {
      title: "Overview",
      items: [
        { id: "dashboard", label: "Dashboard", path: "/owner", icon: "LayoutDashboard" },
        { id: "approvals", label: "Approvals", path: "/owner/approvals", icon: "BadgeCheck" },
        { id: "reports", label: "Reports", path: "/owner/reports", icon: "ChartColumn" },
      ],
    },
    {
      title: "Sales",
      items: [
        { id: "enquiries", label: "Enquiries", path: "/owner/enquiries", icon: "Inbox" },
        { id: "quotations", label: "Quotations", path: "/owner/quotations", icon: "FileText" },
        { id: "packages", label: "Packages and pricing", path: "/owner/packages", icon: "Package" },
      ],
    },
    {
      title: "Finance",
      items: [
        { id: "projects", label: "Projects and costing", path: "/owner/projects", icon: "FolderKanban" },
        { id: "invoices", label: "Invoices", path: "/owner/invoices", icon: "Receipt" },
        { id: "payments", label: "Payments", path: "/owner/payments", icon: "Wallet" },
        { id: "payouts", label: "Freelancer payouts", path: "/owner/payouts", icon: "Banknote" },
      ],
    },
    {
      title: "People and system",
      items: [
        { id: "users", label: "Users", path: "/owner/users", icon: "Users" },
        { id: "freelancers", label: "Freelancers", path: "/owner/freelancers", icon: "Handshake" },
        { id: "blacklisted", label: "Blacklisted freelancers", path: "/owner/freelancers/blacklisted", icon: "UserX" },
        { id: "audit-log", label: "Audit log", path: "/owner/audit-log", icon: "ScrollText" },
      ],
    },
  ],
  manager: [
    {
      title: "Overview",
      items: [
        { id: "dashboard", label: "Dashboard", path: "/manager", icon: "LayoutDashboard" },
        { id: "schedule", label: "Schedule", path: "/manager/schedule", icon: "CalendarDays" },
        { id: "notifications", label: "Notifications", path: "/manager/notifications", icon: "Bell" },
      ],
    },
    {
      title: "Sales and projects",
      items: [
        { id: "enquiries", label: "Booking requests", path: "/manager/enquiries", icon: "Inbox" },
        { id: "clients", label: "Clients", path: "/manager/clients", icon: "Building2" },
        { id: "bookings", label: "Bookings", path: "/manager/bookings", icon: "Inbox" },
        { id: "quotations", label: "Quotations", path: "/manager/quotations", icon: "FileText" },
        { id: "projects", label: "Projects", path: "/manager/projects", icon: "FolderKanban" },
        { id: "deliverables", label: "Deliverables", path: "/manager/deliverables", icon: "Upload" },
        { id: "billing", label: "Billing", path: "/manager/billing", icon: "Receipt" },
      ],
    },
    {
      title: "People",
      items: [
        { id: "employees", label: "Employees", path: "/manager/employees", icon: "Users" },
        { id: "leave", label: "Leave", path: "/manager/leave", icon: "CalendarOff" },
        { id: "freelancers", label: "Freelancers", path: "/manager/freelancers", icon: "UserRound" },
        { id: "job-board", label: "Job board", path: "/manager/job-board", icon: "Briefcase" },
        { id: "ratings", label: "Ratings", path: "/manager/ratings", icon: "Star" },
      ],
    },
    {
      title: "Studio and system",
      items: [
        { id: "equipment", label: "Equipment", path: "/manager/equipment", icon: "Camera" },
        { id: "audit-log", label: "Audit log", path: "/manager/audit", icon: "ScrollText" },
      ],
    },
  ],
  freelancer: [
    {
      title: "Overview",
      items: [
        { id: "home", label: "Home", path: "/freelancer", icon: "LayoutDashboard" },
        { id: "profile", label: "My profile", path: "/freelancer/profile", icon: "UserRound" },
        { id: "portfolio", label: "Portfolio", path: "/freelancer/portfolio", icon: "Images" },
      ],
    },
    {
      title: "Find work",
      items: [
        { id: "jobs", label: "Job board", path: "/freelancer/jobs", icon: "Search" },
        { id: "applications", label: "My applications", path: "/freelancer/applications", icon: "Send" },
        { id: "invitations", label: "Invitations", path: "/freelancer/invitations", icon: "Mail" },
      ],
    },
    {
      title: "My work",
      items: [
        { id: "assignments", label: "Assignments", path: "/freelancer/assignments", icon: "ClipboardList" },
        { id: "availability", label: "Availability", path: "/freelancer/availability", icon: "CalendarDays" },
        { id: "deliverables", label: "Deliverables", path: "/freelancer/deliverables", icon: "Upload" },
      ],
    },
    {
      title: "Money and feedback",
      items: [
        { id: "invoices", label: "Invoices", path: "/freelancer/invoices", icon: "Receipt" },
        { id: "earnings", label: "Earnings", path: "/freelancer/earnings", icon: "TrendingUp" },
        { id: "ratings", label: "My ratings", path: "/freelancer/ratings", icon: "Star" },
      ],
    },
  ],
};
