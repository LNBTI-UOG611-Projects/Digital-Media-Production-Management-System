import type { EnquiryStatus } from "@/lib/types/enquiry";

/** Statuses the owner still has to act on. */
export const OPEN_STATUSES: EnquiryStatus[] = ["new", "in_review", "info_requested"];

export const STATUS_STYLE: Record<EnquiryStatus, string> = {
  new: "bg-burgundy text-white",
  in_review: "bg-peach text-charcoal",
  info_requested: "border border-gold bg-white text-charcoal",
  quoted: "bg-ivory text-charcoal border border-line",
  accepted: "bg-gold/30 text-charcoal",
  declined: "border border-line bg-white text-muted",
};

export function formatDay(iso: string | null, opts: { weekday?: boolean } = {}): string {
  if (!iso) return "Not given";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(opts.weekday ? { weekday: "short" } : {}),
  });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** "today", "yesterday", "5 days ago" */
export function ago(iso: string, now = Date.now()): string {
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

/** Days from today until an event date; negative once it has passed. */
export function daysUntil(iso: string, now = Date.now()): number {
  const start = new Date(new Date(now).toDateString()).getTime();
  return Math.round((new Date(`${iso}T00:00:00`).getTime() - start) / 86_400_000);
}

export const SOURCE_LABEL: Record<string, string> = {
  website: "Website", chatbot: "Chatbot", staff: "Added by staff", client_portal: "Client portal", manager: "Added by a manager",
};
