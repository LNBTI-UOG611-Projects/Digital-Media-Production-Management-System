"use client";

// Pieces shared by the sign-up forms (client and freelancer): one look, one set of password rules.

import Link from "next/link";
import { useState, type ReactNode } from "react";

export const inputClass =
  "w-full rounded-2xl border bg-white px-4 py-3 text-charcoal shadow-inner placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-peach";

/** The input's class and aria props, with the error style when it has one. */
export function fieldProps(id: string, error?: string) {
  return {
    className: `${inputClass} ${error ? "border-burgundy" : "border-line focus:border-burgundy"}`,
    "aria-invalid": !!error,
    "aria-describedby": error ? `${id}-error` : undefined,
  };
}

export function Field({ id, label, error, children, hint }: { id: string; label: string; error?: string; children: ReactNode; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-charcoal">{label}</label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-error`} className="mt-1 text-sm text-burgundy">{error}</p>}
    </div>
  );
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^[0-9+()\-\s]{7,20}$/;
export const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,30}$/;
export const NAME_RE = /^\p{L}[\p{L}\p{M}\u200C\u200D .'-]{0,99}$/u;

/** The account checks both forms share. Returns {field: message} for what is wrong. */
export function accountErrors(v: { first_name: string; last_name: string; email: string; username: string; password: string; confirm: string; agree: boolean }) {
  const e: Record<string, string> = {};
  if (!v.first_name.trim()) e.first_name = "Enter your first name.";
  else if (!NAME_RE.test(v.first_name.trim())) e.first_name = "Use letters, spaces, dots, apostrophes or dashes only.";
  if (!v.last_name.trim()) e.last_name = "Enter your last name.";
  else if (!NAME_RE.test(v.last_name.trim())) e.last_name = "Use letters, spaces, dots, apostrophes or dashes only.";
  if (!EMAIL_RE.test(v.email)) e.email = "Enter a valid email address.";
  if (!USERNAME_RE.test(v.username)) e.username = "Use 3 to 30 letters, numbers, dots, dashes or underscores.";
  if (v.password.length < 8 || !/[a-zA-Z]/.test(v.password) || !/[0-9]/.test(v.password))
    e.password = "Use at least 8 characters with a letter and a number.";
  if (v.confirm !== v.password) e.confirm = "Passwords do not match.";
  if (!v.agree) e.agree = "Please accept the terms to continue.";
  return e;
}

function strength(p: string) {
  let s = 0;
  if (p.length >= 8) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/[0-9]/.test(p)) s++;
  if (/[^a-zA-Z0-9]/.test(p)) s++;
  return s;
}
const strengthLabel = ["Too short", "Weak", "Fair", "Good", "Strong"];

/** Password + confirm, with a show/hide toggle and a strength meter. */
export function PasswordFields({ password, confirm, onPassword, onConfirm, errors }: {
  password: string; confirm: string; onPassword: (v: string) => void; onConfirm: (v: string) => void;
  errors: { password?: string; confirm?: string };
}) {
  const [show, setShow] = useState(false);
  const score = strength(password);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="password" label="Password" error={errors.password}>
          <div className="relative">
            <input id="password" type={show ? "text" : "password"} autoComplete="new-password" value={password} onChange={(e) => onPassword(e.target.value)}
              {...fieldProps("password", errors.password)} className={`${fieldProps("password", errors.password).className} pr-12`} />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? "Hide passwords" : "Show passwords"}
              className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-muted hover:text-burgundy focus:outline-none focus-visible:text-burgundy"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{!show && <path d="M4 4l16 16" />}
              </svg>
            </button>
          </div>
        </Field>
        <Field id="confirm" label="Confirm password" error={errors.confirm}>
          <input id="confirm" type={show ? "text" : "password"} autoComplete="new-password" value={confirm} onChange={(e) => onConfirm(e.target.value)} {...fieldProps("confirm", errors.confirm)} />
        </Field>
      </div>
      {password && (
        <div aria-live="polite">
          <div className="flex gap-1.5" aria-hidden="true">
            {[1, 2, 3, 4].map((i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= score ? (score >= 3 ? "bg-burgundy" : "bg-gold") : "bg-line"}`} />
            ))}
          </div>
          <p className="mt-1 text-xs text-muted">Password strength: {strengthLabel[score]}</p>
        </div>
      )}
    </>
  );
}

export function TermsCheckbox({ checked, onChange, error }: { checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  return (
    <div>
      <label className="flex items-start gap-2 text-sm text-charcoal">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-burgundy" aria-invalid={!!error} />
        <span>
          I agree to the{" "}
          <Link href="/terms" className="font-medium text-burgundy underline-offset-2 hover:underline">terms of service</Link>{" "}
          and the{" "}
          <Link href="/privacy" className="font-medium text-burgundy underline-offset-2 hover:underline">privacy policy</Link>.
        </span>
      </label>
      {error && <p className="mt-1 text-sm text-burgundy">{error}</p>}
    </div>
  );
}

export const primaryButtonClass =
  "rounded-full bg-gradient-to-r from-burgundy to-wine font-semibold text-white shadow-lg shadow-burgundy/30 transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-peach focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

export function SubmitButton({ busy, children, busyText }: { busy: boolean; children: ReactNode; busyText: string }) {
  return (
    <button type="submit" disabled={busy} className={`flex w-full items-center justify-center gap-2 px-6 py-3.5 text-lg ${primaryButtonClass}`}>
      {busy ? busyText : children}
    </button>
  );
}

/** The "done" panel after a sign-up, with a button to the sign-in page. */
export function SignUpDone({ title, children, onContinue }: { title: string; children: ReactNode; onContinue: () => void }) {
  return (
    <div role="status" className="py-6 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-peach/40 text-burgundy">
        <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
      </div>
      <h2 className="text-2xl font-bold text-charcoal">{title}</h2>
      <div className="mt-2 text-muted">{children}</div>
      <button type="button" onClick={onContinue} className={`mt-6 px-8 py-3 ${primaryButtonClass}`}>Go to sign in</button>
    </div>
  );
}

export function FormAlert({ message }: { message: string }) {
  return message ? <div role="alert" className="rounded-xl border border-burgundy/30 bg-peach/30 px-3 py-2 text-sm text-burgundy">{message}</div> : null;
}
