"use client";

import { useEffect, useRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { checkRule, type RuleName } from "@/lib/validation";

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

/** Keeps the control's browser validity in step with its rule (lib/validation), so validateWithin and forms see it. */
function useRule<E extends HTMLInputElement | HTMLTextAreaElement>(rule: RuleName | undefined, value: unknown) {
  const ref = useRef<E>(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.setCustomValidity(checkRule(rule, String(value ?? el.value ?? "")) ?? "");
  }, [rule, value]);
  return ref;
}

/** `rule` (e.g. "phone", "money") checks the value with the shared regex rules; the message shows on save. */
export function Input({ rule, ...props }: InputHTMLAttributes<HTMLInputElement> & { rule?: RuleName }) {
  const ref = useRule<HTMLInputElement>(rule, props.value);
  return <input ref={ref} {...props} className={`${controlClass} ${props.className ?? ""}`} />;
}
export const Select = (props: SelectHTMLAttributes<HTMLSelectElement>) => <select {...props} className={`${controlClass} ${props.className ?? ""}`} />;
export function Textarea({ rule, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { rule?: RuleName }) {
  const ref = useRule<HTMLTextAreaElement>(rule, props.value);
  return <textarea ref={ref} rows={3} {...props} className={`${controlClass} ${props.className ?? ""}`} />;
}

export function FormError({ message }: { message?: string }) {
  return message ? <div role="alert" className="rounded-xl border border-burgundy/30 bg-peach/30 px-3 py-2 text-sm text-burgundy">{message}</div> : null;
}
