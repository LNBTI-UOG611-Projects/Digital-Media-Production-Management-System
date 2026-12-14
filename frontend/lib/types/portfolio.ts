// Shapes for /api/freelancer/portfolio/ and /api/freelancer/profile/. Keep in step with backend/apps/freelancers/portfolio.py.

import type { FreelancerProfile, FreelancerTier } from "@/lib/types/dashboard";

/** Set by the studio only. "doubtful": the studio could not confirm the work is theirs. */
export type Verification = "verified" | "unverified" | "doubtful";

export interface PortfolioItem {
  id: number;
  link: string;
  role_on_item: string;
  tags: string[];
  verification: Verification;
  /** The studio's average review score out of 5, once reviewed. */
  score: number | null;
  /** Job applications that show this item. Cited items cannot be deleted. */
  cited_count: number;
  created_at: string;
  updated_at: string;
}

export interface PortfolioList {
  items: PortfolioItem[];
  can_edit: boolean;
  tier: FreelancerTier;
  max_items: number;
  owner: { name: string; photo_url: string | null; location: string };
}

export interface PortfolioInput {
  link: string;
  role_on_item: string;
  tags: string[];
}

export interface Licence {
  id: number;
  name: string;
  expiry_date: string | null;
  status: "valid" | "expiring" | "expired";
}

export interface MyProfile extends FreelancerProfile {
  username: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  member_since: string;
  /** Full URL of the 512x512 profile picture, or null. */
  photo_url: string | null;
  /** False for blacklisted accounts: the profile is view-only. */
  can_edit: boolean;
  licences: Licence[];
  rating_breakdown: { criterion: string; label: string; score: number; count: number }[];
  jobs_completed: number;
  portfolio: { total: number; verified: number; unverified: number; doubtful: number };
}

/** PATCH /freelancer/profile/: the details a freelancer keeps up to date. */
export interface ProfileInput {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  location: string;
}
