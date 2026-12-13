// Shapes for /api/users/ and /api/roles/. Keep in step with backend/apps/accounts/user_admin.py.

export type UserRole = "owner" | "manager" | "employee" | "freelancer" | "client";

export interface ManagedUser {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  name: string;
  phone: string;
  role: UserRole;
  role_label: string;
  /** "active" or "inactive". Freelancers may also be "suspended" or "blacklisted". */
  status: string;
  /** Employees only. */
  job_title: string | null;
  /** Freelancers only, e.g. "probation". */
  tier: string | null;
  /** The signed-in owner. They cannot change their own role or deactivate themselves. */
  is_self: boolean;
  last_login: string | null;
  date_joined: string;
}

export interface RoleInfo {
  value: UserRole;
  label: string;
  description: string;
  can: string[];
  active_users: number;
  total_users: number;
  /** Clients sign themselves up, so the owner cannot give this role. */
  assignable: boolean;
}

export interface UserInput {
  username?: string;
  password?: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  role: UserRole;
  job_title: string;
}
