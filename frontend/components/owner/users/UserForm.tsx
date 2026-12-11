"use client";

import { useState } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { Field, FormError, describe, inputClass, quietButton, secondaryButton } from "@/components/owner/catalogue/ui";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPatch, apiPost } from "@/lib/api";
import type { ManagedUser, RoleInfo, UserInput, UserRole } from "@/lib/types/users";
import { generatePassword } from "./password";

type Props = {
  /** The account being edited. Leave out to create one. */
  initial?: ManagedUser;
  roles: RoleInfo[];
  onSaved: (user: ManagedUser, password?: string) => void;
  onCancel?: () => void;
};

export default function UserForm({ initial, roles, onSaved, onCancel }: Props) {
  const creating = !initial;
  const [form, setForm] = useState<UserInput>({
    first_name: initial?.first_name ?? "",
    last_name: initial?.last_name ?? "",
    email: initial?.email ?? "",
    phone: initial?.phone ?? "",
    role: initial?.role ?? "employee",
    job_title: initial?.job_title ?? "",
    username: "",
    password: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [copied, setCopied] = useState(false);

  const set = (k: keyof UserInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const lockedRole = initial && (initial.is_self || initial.role === "client");
  const roleHint = initial?.is_self
    ? "You cannot change your own role."
    : initial?.role === "client"
      ? "Client accounts belong to a client record, so their role is fixed."
      : roles.find((r) => r.value === form.role)?.description;
  const roleChoices = roles.filter((r) => r.assignable || r.value === initial?.role);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const profile = {
        first_name: form.first_name, last_name: form.last_name, email: form.email, phone: form.phone,
        job_title: form.job_title, ...(lockedRole ? {} : { role: form.role }),
      };
      const saved = creating
        ? await apiPost<ManagedUser>("/users/", form)
        : await apiPatch<ManagedUser>(`/users/${initial.id}/`, profile);
      onSaved(saved, creating ? form.password : undefined);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const f = error?.fields ?? {};
  const known = ["first_name", "last_name", "email", "phone", "role", "job_title", "username", "password"];
  const general = error && !known.some((k) => f[k]) ? error.message : undefined;

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError message={general} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="u-first" label="First name" error={f.first_name}>
          <input {...describe("u-first", f.first_name)} value={form.first_name} onChange={set("first_name")} autoComplete="off" required className={inputClass} />
        </Field>
        <Field id="u-last" label="Last name" error={f.last_name}>
          <input {...describe("u-last", f.last_name)} value={form.last_name} onChange={set("last_name")} autoComplete="off" className={inputClass} />
        </Field>
        <Field id="u-email" label="Email" error={f.email}>
          <input {...describe("u-email", f.email)} type="email" value={form.email} onChange={set("email")} autoComplete="off" required className={inputClass} />
        </Field>
        <Field id="u-phone" label="Phone (optional)" error={f.phone}>
          <input {...describe("u-phone", f.phone)} type="tel" value={form.phone} onChange={set("phone")} autoComplete="off" placeholder="+94 77 123 4567" className={inputClass} />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="u-role" label="Role" error={f.role} hint={roleHint}>
          <select
            {...describe("u-role", f.role, roleHint)}
            value={form.role}
            onChange={(e) => setForm((x) => ({ ...x, role: e.target.value as UserRole }))}
            disabled={!!lockedRole}
            className={inputClass}
          >
            {roleChoices.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
        {form.role === "employee" && (
          <Field id="u-job" label="Job title" error={f.job_title}>
            <input {...describe("u-job", f.job_title)} value={form.job_title} onChange={set("job_title")} placeholder="E.g. Video editor" className={inputClass} />
          </Field>
        )}
      </div>
      {initial && form.role !== initial.role && (
        <p className="rounded-md border border-line border-l-4 border-l-gold bg-ivory p-3 text-sm">
          Changing the role changes what {initial.first_name || initial.username} can see and do from their next page load.
          {form.role === "freelancer" && " They start as a freelancer on probation."}
        </p>
      )}

      {creating && (
        <fieldset className="grid gap-4 rounded-lg border border-line p-4 sm:grid-cols-2">
          <legend className="px-1 text-sm font-semibold">Sign-in details</legend>
          <Field id="u-username" label="Username" error={f.username} hint="3 to 30 letters, numbers, dots, dashes or underscores.">
            <input {...describe("u-username", f.username, "x")} value={form.username} onChange={set("username")} autoComplete="off" required className={inputClass} />
          </Field>
          <Field id="u-password" label="Temporary password" error={f.password} hint="Give it to them privately. They can sign in with it straight away.">
            <div className="flex gap-2">
              <input {...describe("u-password", f.password, "x")} value={form.password} onChange={set("password")} autoComplete="new-password" required className={`${inputClass} font-mono`} />
              <button
                type="button"
                className={quietButton}
                onClick={() => setForm((x) => ({ ...x, password: generatePassword() }))}
                aria-label="Make a random password"
                title="Make a random password"
              >
                <RefreshCw size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={quietButton}
                disabled={!form.password}
                onClick={() => navigator.clipboard.writeText(form.password ?? "").then(() => setCopied(true))}
                aria-label="Copy the password"
                title="Copy the password"
              >
                <Copy size={16} aria-hidden="true" />
              </button>
            </div>
            <span className="sr-only" aria-live="polite">{copied ? "Password copied" : ""}</span>
          </Field>
        </fieldset>
      )}

      <div className="flex flex-wrap justify-end gap-3">
        {onCancel && <button type="button" className={secondaryButton} onClick={onCancel}>Cancel</button>}
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : creating ? "Create account" : "Save changes"}</Button>
      </div>
    </form>
  );
}
