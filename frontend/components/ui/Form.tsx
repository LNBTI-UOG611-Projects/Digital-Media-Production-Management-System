import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export const controlClass =
  "w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-charcoal placeholder:text-muted focus:border-burgundy focus:outline-none focus:ring-2 focus:ring-peach";

export function Field({ label, error, hint, children, htmlFor }: { label: string; error?: string; hint?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-sm font-semibold text-charcoal">{label}</label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {error && <p className="mt-1 text-sm text-burgundy" role="alert">{error}</p>}
    </div>
  );
}

export const Input = (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} className={`${controlClass} ${props.className ?? ""}`} />;
export const Select = (props: SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} className={`${controlClass} ${props.className ?? ""}`} />;
export const Textarea = (props: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...props} className={`${controlClass} ${props.className ?? ""}`} />;

export function FormError({ message }: { message?: string }) {
  return message ? <div role="alert" className="rounded-xl border border-burgundy/30 bg-peach/30 px-3 py-2 text-sm text-burgundy">{message}</div> : null;
}
