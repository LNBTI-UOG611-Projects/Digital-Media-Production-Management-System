import { formatDate, formatLkr } from "@/components/freelancer/format";
import type { ApplicationStatus, Job } from "@/lib/types/jobs";

export const APPLICATION_LABEL: Record<ApplicationStatus, string> = {
  submitted: "Applied",
  shortlisted: "Shortlisted",
  offered: "Offer waiting for you",
  accepted: "Booked",
  rejected: "Not successful",
  withdrawn: "Withdrawn",
};

export function rateRange(job: Pick<Job, "rate" | "rate_min" | "rate_max">): string {
  if (job.rate_min != null && job.rate_max != null && job.rate_min !== job.rate_max) {
    return `${formatLkr(job.rate_min)} – ${formatLkr(job.rate_max)}`;
  }
  return formatLkr(job.rate_max ?? job.rate_min ?? job.rate);
}

export function jobDates(job: Pick<Job, "shoot_date" | "end_date" | "days">): string {
  if (!job.shoot_date) return "Dates to be confirmed";
  const start = formatDate(job.shoot_date, true);
  if (!job.end_date || job.end_date === job.shoot_date) return `${start} (1 day)`;
  return `${formatDate(job.shoot_date)} – ${formatDate(job.end_date, true)} (${job.days} days)`;
}

/** "Closes today", "Closes in 3 days", or null when there is no deadline. */
export function closesIn(deadline: string | null, now: number): { text: string; soon: boolean } | null {
  if (!deadline) return null;
  const hours = (new Date(deadline).getTime() - now) / 3_600_000;
  if (hours <= 0) return { text: "Closed", soon: true };
  if (hours < 24) return { text: `Closes in ${Math.max(1, Math.round(hours))} h`, soon: true };
  const days = Math.round(hours / 24);
  return { text: `Closes in ${days} day${days === 1 ? "" : "s"}`, soon: days <= 2 };
}
