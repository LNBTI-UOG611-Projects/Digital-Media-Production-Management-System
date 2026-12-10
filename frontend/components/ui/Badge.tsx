const tones = {
  neutral: "bg-line text-charcoal",
  good: "bg-emerald-100 text-emerald-900",
  warn: "bg-peach text-charcoal",
  bad: "bg-burgundy text-white",
  info: "bg-sky-100 text-sky-900",
} as const;

export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

/** Pick a colour for common status words. */
export function statusTone(status: string): Tone {
  const s = status.toLowerCase();
  if (["approved", "verified", "available", "confirmed", "accepted", "preferred", "completed", "paid", "returned", "ok", "filled", "done"].includes(s)) return "good";
  if (["pending", "submitted", "shortlisted", "offered", "reserved", "probation", "in_progress", "open", "in_review", "draft", "applicant", "unverified", "checked_out", "sent", "unpaid", "partially_paid"].includes(s)) return "warn";
  if (["rejected", "blacklisted", "suspended", "damaged", "doubtful", "broken", "cancelled", "overdue", "retired", "void", "expired"].includes(s)) return "bad";
  return "neutral";
}
