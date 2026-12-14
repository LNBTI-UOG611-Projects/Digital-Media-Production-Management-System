// Shapes for /api/freelancer/jobs/. Keep in step with backend/apps/freelancers/jobs.py. Money is a number in LKR.

export type ApplicationStatus = "submitted" | "shortlisted" | "offered" | "accepted" | "rejected" | "withdrawn";

export interface MyApplication {
  id: number;
  status: ApplicationStatus;
  proposed_rate: number | null;
  applied_at: string;
}

/** An open role as a freelancer sees it before being booked: no client and no project title. */
export interface Job {
  open_role_id: number;
  role_title: string;
  project_type: string | null;
  shoot_date: string | null;
  end_date: string | null;
  days: number | null;
  /** The best single figure for the day rate (top of the range, else the role's rate). */
  rate: number;
  rate_min: number | null;
  rate_max: number | null;
  /** When applications close, if the manager set a deadline. */
  deadline: string | null;
  requirements: string;
  posted_at: string;
  /** The freelancer is already booked on some of these days. */
  clash: boolean;
  application: MyApplication | null;
  /** The role is off the board, but this freelancer's application is still waiting for a decision. */
  closed?: boolean;
}

export interface PortfolioOption {
  id: number;
  link: string;
  role_on_item: string;
  tags: string;
  verified: boolean;
}

export interface JobBoard {
  can_apply: boolean;
  /** Why the freelancer cannot apply, when can_apply is false. */
  message: string;
  jobs: Job[];
  portfolio: PortfolioOption[];
  day_rate: number | null;
  max_cited?: number;
}
