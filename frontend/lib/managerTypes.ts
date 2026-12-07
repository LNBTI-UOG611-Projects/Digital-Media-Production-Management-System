// Shapes of the /api/manager/... responses shared by more than one page.
// They mirror backend/apps/manager/*.py. Money and decimal values arrive as strings ("25000.00").

export type Money = string | null;
export type Stage = { value: string; label: string };

/** GET /manager/projects/ -> results[] */
export type ProjectRow = {
  id: number;
  title: string;
  client: string;
  client_type: "individual" | "company";
  stage: string;
  stage_label: string;
  is_large: boolean;
  start_date: string | null;
  end_date: string | null;
  roles_total: number;
  roles_filled: number;
};

export type RoleAssignment = {
  id: number;
  user_id: number;
  name: string;
  user_role: string;
  status: string;
  from_time: string;
  to_time: string;
};

export type ProjectRoleRow = {
  id: number;
  role_type: string;
  rate: Money;
  assignments: RoleAssignment[];
  open_role: { id: number; status: string } | null;
};

/** GET /manager/projects/:id/ */
export type ProjectDetailData = Omit<ProjectRow, "roles_total" | "roles_filled"> & {
  stages: Stage[];
  stage_index: number;
  next_stage: string | null;
  next_stage_label: string | null;
  blockers: string[];
  roles: ProjectRoleRow[];
  tasks: { id: number; title: string; due_date: string | null; status: "todo" | "in_progress" | "done"; assignee: string | null }[];
  call_sheets: { id: number; call_time: string; notes: string }[];
  equipment: { id: number; item: string; from_time: string; to_time: string; status: string }[];
  studios: { id: number; studio: string; from_time: string; to_time: string }[];
  invoices: { type: string; amount: string; status: string; due_date: string | null }[];
  deliverables: { id: number; name: string; status: string }[];
};

/** GET /manager/roles/:id/candidates/ -> results[] */
export type Candidate = {
  user_id: number;
  name: string;
  kind: "employee" | "freelancer";
  score: number;
  skill: string | null;
  skill_level: number | null;
  skill_verified: boolean;
  rating: number | null;
  day_rate: Money;
  tier: string | null;
  available: boolean;
  conflict: boolean;
  blocked: boolean;
  issues: string[];
};

/** GET /manager/roles/:id/candidates/ */
export type CandidatesData = {
  role: { id: number; role_type: string; project: string; is_large: boolean };
  from_time: string;
  to_time: string;
  freelancers_allowed: boolean;
  results: Candidate[];
};
