import { BadgeCheck, Clock, ShieldQuestion } from "lucide-react";
import type { Verification } from "@/lib/types/portfolio";

const INFO: Record<Verification, { label: string; className: string; icon: typeof BadgeCheck }> = {
  verified: { label: "Verified by the studio", className: "bg-peach text-charcoal", icon: BadgeCheck },
  unverified: { label: "Waiting for review", className: "border border-line bg-white text-muted", icon: Clock },
  doubtful: { label: "Could not verify", className: "border border-burgundy/40 bg-white text-burgundy", icon: ShieldQuestion },
};

export default function VerificationBadge({ value }: { value: Verification }) {
  const { label, className, icon: Icon } = INFO[value];
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${className}`}>
      <Icon size={13} aria-hidden="true" /> {label}
    </span>
  );
}
