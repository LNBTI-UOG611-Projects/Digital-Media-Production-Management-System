// Small building blocks shared by the catalogue forms and lists.

export const secondaryButton =
  "inline-flex items-center gap-2 rounded-md border border-burgundy px-3 py-2 text-sm font-semibold text-burgundy hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy disabled:cursor-not-allowed disabled:opacity-50";
export const quietButton =
  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-semibold text-charcoal hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy disabled:cursor-not-allowed disabled:opacity-50";
export const dangerButton =
  "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-semibold text-burgundy hover:bg-peach/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy";
export const inputClass =
  "w-full rounded-md border border-line bg-white px-3 py-2 text-charcoal placeholder:text-muted/70 focus:border-burgundy focus:outline-none focus:ring-2 focus:ring-burgundy/30 aria-[invalid=true]:border-burgundy";

type FieldProps = {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
};

/** A label, the control, then a hint or the server's error message. */
export function Field({ id, label, error, hint, children }: FieldProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">{label}</label>
      {children}
      {error ? (
        <p id={`${id}-msg`} className="mt-1 text-sm font-semibold text-burgundy">{error}</p>
      ) : hint ? (
        <p id={`${id}-msg`} className="mt-1 text-sm text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

/** Props that link an input to its Field message and mark it invalid. */
export const describe = (id: string, error?: string, hint?: string) => ({
  id,
  "aria-invalid": error ? true : undefined,
  "aria-describedby": error || hint ? `${id}-msg` : undefined,
});

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md border border-line border-l-4 border-l-burgundy bg-ivory p-3 text-sm">
      {message}
    </p>
  );
}

const BADGE = {
  active: { label: "Active", className: "bg-peach text-charcoal" },
  archived: { label: "Archived", className: "border border-line bg-white text-muted" },
  deleted: { label: "Deleted", className: "bg-burgundy/10 text-burgundy" },
} as const;

export function StatusBadge({ status }: { status: keyof typeof BADGE }) {
  const b = BADGE[status];
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${b.className}`}>{b.label}</span>;
}

/** "13 Dec 2026" */
export function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
