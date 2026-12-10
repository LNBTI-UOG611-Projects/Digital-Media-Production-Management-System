// Teammates add their role here, e.g. | "manager"
export type Role = "owner" | "manager" | "freelancer";

export type NavItem = {
  id: string;
  label: string;
  path: string;
  /** A key of the icons map in components/shared/Sidebar/icons.ts */
  icon?: string;
};

/** A titled group of links in the sidebar. */
export type NavSection = {
  title: string;
  items: NavItem[];
};
