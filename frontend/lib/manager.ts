import { apiGet } from "@/lib/apiClient";

export type Kpi = { label: string; value: string; note: string; tone?: "alert" | null; href?: string };
export type CellType = "shoot" | "edit" | "leave" | "free" | "conflict";
export type Cell = { type: CellType; label: string };
export type ScheduleRow = { person: string; role: string; cells: Cell[] };
export type Action = { label: string; count: number; href: string };
export type Workload = { name: string; percent: number };
export type Applicant = { name: string; role: string; project: string; match: number; tier: string; rate: string };
export type AtRisk = { title: string; reason: string; due: string };

export type ManagerDashboardData = {
  reference_date: string;
  week: { start: string; end: string; label: string };
  kpis: Kpi[];
  days: string[];
  schedule: ScheduleRow[];
  pending_actions: Action[];
  workload: Workload[];
  applicants: Applicant[];
  at_risk: AtRisk[];
};

/** date is optional (YYYY-MM-DD); the server uses today when it is left out. */
export const getManagerDashboard = (date?: string) =>
  apiGet<ManagerDashboardData>(`/manager/dashboard/${date ? `?date=${date}` : ""}`);

/**
 * Project templates are only a name for now (shown to freelancers as the project type), so the template picker is
 * hidden on the new-project forms. Set to true to show it again; the backend still accepts a template.
 */
export const SHOW_TEMPLATE_PICKER = false;
