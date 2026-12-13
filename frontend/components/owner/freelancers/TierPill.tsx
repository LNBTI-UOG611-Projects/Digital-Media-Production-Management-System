import type { FreelancerTier } from "@/lib/types/freelancerAdmin";

export const TIER_NAME: Record<FreelancerTier, string> = {
  applicant: "Applicant",
  probation: "Probation",
  approved: "Approved",
  preferred: "Preferred",
  suspended: "Suspended",
  blacklisted: "Blacklisted",
};

const STYLE: Record<FreelancerTier, string> = {
  applicant: "border border-line bg-white text-charcoal",
  probation: "bg-peach text-charcoal",
  approved: "border border-gold bg-gold/15 text-charcoal",
  preferred: "bg-gold text-charcoal",
  suspended: "border border-burgundy bg-white text-burgundy",
  blacklisted: "bg-burgundy text-white",
};

export function TierPill({ tier }: { tier: FreelancerTier }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${STYLE[tier]}`}>
      {TIER_NAME[tier]}
    </span>
  );
}
