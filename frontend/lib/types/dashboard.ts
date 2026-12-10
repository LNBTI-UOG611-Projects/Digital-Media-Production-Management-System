// Shapes returned by the dashboard endpoints. Keep in step with:
//   backend/apps/reports/dashboard.py      GET /api/owner/dashboard/
//   backend/apps/freelancers/dashboard.py  GET /api/freelancer/dashboard/
// Money is in LKR. Dates are ISO strings.

export interface DashboardUser {
  name: string;
  role: string;
}

// ---- Owner ------------------------------------------------------------------

export type ProjectStage =
  | "enquiry" | "quoted" | "confirmed" | "pre_production" | "production"
  | "post_production" | "review" | "delivered" | "paid" | "closed";

export interface OwnerKpis {
  revenue_this_month: number;
  revenue_project_count: number;
  active_projects: number;
  pending_approvals: number;
  unpaid_invoices_total: number;
  unpaid_invoices_count: number;
}

export interface PipelineStage {
  stage: ProjectStage;
  label: string;
  count: number;
}

export interface OwnerAlert {
  severity: "high" | "medium";
  kind: "overdue_invoice" | "low_rating" | "certification_expiring" | "equipment_unavailable";
  ref_id: number | null;
  message: string;
}

export interface ApprovalRequest {
  kind: "discount" | "high_cost_role" | "payout" | "expense";
  id: number;
  title: string;
  detail: string;
  amount: number;
}

export interface ScheduleItem {
  id: number;
  project_id: number;
  title: string;
  call_time: string;
  notes: string;
  crew_count: number;
}

export interface ProjectProfit {
  project_id: number;
  title: string;
  client: string;
  stage: ProjectStage;
  revenue: number;
  cost: number;
  profit: number;
}

export interface OwnerDashboard {
  user: DashboardUser;
  date: string;
  kpis: OwnerKpis;
  pipeline: PipelineStage[];
  alerts: OwnerAlert[];
  approvals: ApprovalRequest[];
  todays_schedule: ScheduleItem[];
  profit_by_project: ProjectProfit[];
}

// ---- Freelancer -------------------------------------------------------------

export type FreelancerTier = "applicant" | "probation" | "approved" | "preferred" | "suspended" | "blacklisted";

export interface SkillBadge {
  name: string;
  level: number;
  verified: boolean;
}

export interface FreelancerProfile {
  id: number;
  name: string;
  tier: FreelancerTier;
  day_rate: number | null;
  location: string;
  rating: number | null;
  rating_count: number;
  skills: SkillBadge[];
}

/** An open role as a freelancer sees it before being hired: no client or project name. */
export interface OpenRole {
  open_role_id: number;
  role_title: string;
  project_type: string | null;
  shoot_date: string | null;
  end_date: string | null;
  rate: number;
  rate_min: number | null;
  rate_max: number | null;
}

export interface Invitation extends OpenRole {
  id: number;
  expires_at: string;
}

export interface FreelancerAssignment {
  id: number;
  project_id: number;
  project_title: string;
  role_title: string;
  from_time: string;
  to_time: string;
  status: string;
  display_status: "confirmed" | "awaiting_call_sheet" | "completed";
  rate: number | null;
}

export interface Earnings {
  this_month: number;
  pending_payout: number;
  paid_this_year: number;
  monthly: { month: string; year: number; amount: number }[];
}

export interface RatingBreakdown {
  criterion: string;
  label: string;
  score: number;
  count: number;
}

export interface AvailabilityDay {
  date: string;
  label: string;
  status: "available" | "unavailable" | "booked";
  available: boolean;
}

interface FreelancerDashboardBase {
  user: DashboardUser;
  date: string;
  application_status: FreelancerTier;
  profile: FreelancerProfile;
}

/** Applicants, suspended and blacklisted freelancers only get their status. */
export type FreelancerDashboard =
  | FreelancerDashboardBase & { invitations?: undefined }
  | (FreelancerDashboardBase & {
      invitations: Invitation[];
      open_roles: OpenRole[];
      assignments: FreelancerAssignment[];
      earnings: Earnings;
      rating_breakdown: RatingBreakdown[];
      availability: AvailabilityDay[];
    });
