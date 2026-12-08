// Teammates add their role here, e.g. | "customer"
export type Role = "owner" | "freelancer";

export type NavItem = {
  id: string | number;
  label: string;
  path: string;
  icon?: string;
  children?: NavItem[];
};