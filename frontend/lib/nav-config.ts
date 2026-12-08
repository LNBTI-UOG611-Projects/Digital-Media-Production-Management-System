// lib/nav-config.ts
import type { NavItem, Role } from "./types/nav";

export const navConfig: Record<Role, NavItem[]> = {
  owner: [
    { id: 1, label: "Dashboard", path: "/owner", icon: "LayoutDashboard" },
    { id: 2, label: "Projects", path: "/owner/projects", icon: "Briefcase" },
    { id: 3, label: "Freelancers", path: "/owner/freelancers", icon: "Users" },
  ],
  freelancer: [
    { id: 1, label: "Dashboard", path: "/freelancer", icon: "LayoutDashboard" },
    { id: 2, label: "Open Roles", path: "/freelancer/open-roles", icon: "Briefcase" },
    { id: 3, label: "Invitations", path: "/freelancer/invitations", icon: "Mail" },
  ]
};