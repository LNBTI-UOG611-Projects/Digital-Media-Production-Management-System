// Shapes for /api/owner/freelancers/. Keep in step with backend/apps/freelancers/owner_admin.py.
import type { FreelancerTier } from "./dashboard";

export type { FreelancerTier };

/** Why a suspended or blacklisted freelancer is where they are. */
export interface FreelancerBlock {
  reason: string;
  at: string;
  by: string | null;
  /** The tier "Reinstate" goes back to unless the owner picks another. */
  return_tier: FreelancerTier;
}

export interface ManagedFreelancer {
  /** Freelancer profile id, used in /owner/freelancers/<id>. */
  id: number;
  user_id: number;
  name: string;
  username: string;
  email: string;
  phone: string;
  photo: string | null;
  location: string;
  day_rate: number | null;
  tier: FreelancerTier;
  /** Sign-in status of the account ("active" or "inactive"). Separate from the tier. */
  account_status: string;
  jobs_done: number;
  rating: number | null;
  joined: string;
  block: FreelancerBlock | null;
}

export interface TierChangeEntry {
  id: number;
  from_tier: FreelancerTier;
  to_tier: FreelancerTier;
  reason: string;
  changed_by: string | null;
  at: string;
}

export interface FreelancerDetail extends ManagedFreelancer {
  skills: { name: string; level: number; verified: boolean }[];
  portfolio_items: number;
  open_applications: number;
  pending_invitations: number;
  upcoming_jobs: number;
  upcoming: { id: number; project: string; role: string; from_time: string; to_time: string; status: string }[];
  history: TierChangeEntry[];
}
