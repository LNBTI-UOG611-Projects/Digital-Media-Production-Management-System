import type { ReactNode } from "react";

export { Modal } from "./Modal";

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-3xl font-bold text-burgundy">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-line bg-white p-5 ${className}`}>{children}</section>;
}

export function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="font-semibold text-charcoal">{children}</h2>
      {action}
    </div>
  );
}

export function StatCard({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-display text-3xl font-bold text-burgundy">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

const TONES = {
  neutral: "bg-line/60 text-charcoal",
  info: "bg-peach/40 text-wine",
  good: "bg-emerald-100 text-emerald-800",
  warn: "bg-amber-100 text-amber-800",
  bad: "bg-red-100 text-red-800",
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]}`}>{children}</span>;
}

/** Badge for the usual status words: pending, approved, rejected, paid, ... */
export function StatusBadge({ status }: { status: string }) {
  const tone: Tone =
    ["approved", "accepted", "paid", "done", "delivered", "completed", "confirmed", "final"].includes(status) ? "good"
    : ["rejected", "declined", "overdue", "cancelled", "changes_requested", "changes requested"].includes(status) ? "bad"
    : ["pending", "sent", "awaiting", "review", "in_review"].includes(status) ? "warn"
    : status === "in_progress" ? "info"
    : "neutral";
  return <Badge tone={tone}>{label(status)}</Badge>;
}

export const label = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export function Button({
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  const styles = {
    primary: "bg-burgundy text-white hover:bg-wine",
    secondary: "border border-burgundy text-burgundy hover:bg-ivory",
    ghost: "text-burgundy hover:bg-ivory",
    danger: "border border-red-300 text-red-700 hover:bg-red-50",
  }[variant];
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-peach disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
      {...props}
    />
  );
}

export const inputClass =
  "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-charcoal placeholder:text-muted focus:border-burgundy focus:outline-none focus:ring-2 focus:ring-peach";

export function Field({ label: text, htmlFor, hint, error, children }: { label: string; htmlFor: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-charcoal">
        {text}
      </label>
      {children}
      {error ? <p className="mt-1 text-xs text-red-700">{error}</p> : hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Notice({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  return (
    <div role="status" className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
      <span>{children}</span>
      {onDismiss && (
        <button onClick={onDismiss} aria-label="Dismiss" className="text-lg leading-none text-emerald-700">
          ×
        </button>
      )}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-muted">{children}</p>;
}

export function DemoBanner() {
  return (
    <p className="mb-5 rounded-lg bg-peach/30 px-3 py-2 text-xs text-wine">
      Preview: this page shows sample data. Changes you make here are not saved yet.
    </p>
  );
}

export const lkr = (n: number) => `LKR ${n.toLocaleString("en-LK")}`;

/** Date-only strings ("2026-12-10") are local days; full timestamps are converted to local time. */
const toDate = (iso: string) => new Date(iso.length > 10 ? iso : `${iso}T00:00:00`);

/** "2026-12-10" -> "10 Dec 2026" */
export const fmtDate = (iso: string) => toDate(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/** "2026-12-10T04:00:00Z" -> "09:30" (local time) */
export const fmtTime = (iso: string) => toDate(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** "2026-12-10" -> "Thu 10 Dec" */
export const fmtDay = (iso: string) => toDate(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** Local calendar day of a date or timestamp, as YYYY-MM-DD (for grouping and comparing). */
export const dayKey = (iso: string) => {
  const d = toDate(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
