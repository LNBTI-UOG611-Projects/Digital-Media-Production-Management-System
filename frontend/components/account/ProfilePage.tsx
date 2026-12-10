"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { Btn } from "@/components/ui/Btn";
import { Card } from "@/components/ui/Card";
import { Field, FormError, Input } from "@/components/ui/Form";
import { PageHead } from "@/components/ui/PageHead";
import { ErrorBox, Loading } from "@/components/ui/State";
import { apiPatch, apiPost } from "@/lib/apiClient";
import { updateSession } from "@/lib/session";
import { titleCase } from "@/lib/format";
import { useAction, useApi } from "@/lib/useApiClient";

type Me = { id: number; username: string; email: string; first_name: string; last_name: string; role: string; phone: string; status: string };

const first = (msgs?: string[]) => msgs?.[0];

function DetailsForm({ me, onSaved }: { me: Me; onSaved: (m: Me) => void }) {
  const [form, setForm] = useState({ first_name: me.first_name, last_name: me.last_name, phone: me.phone });
  const [saved, setSaved] = useState(false);
  const act = useAction();
  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => { setSaved(false); setForm({ ...form, [k]: e.target.value }); };

  async function save(e: FormEvent) {
    e.preventDefault();
    const updated = await act.run(() => apiPatch<Me>("/auth/me/", form));
    if (updated) {
      updateSession({ name: `${updated.first_name} ${updated.last_name}`.trim() }); // the header shows the new name at once
      setForm({ first_name: updated.first_name, last_name: updated.last_name, phone: updated.phone });
      setSaved(true);
      onSaved(updated);
    }
  }

  const unchanged = form.first_name === me.first_name && form.last_name === me.last_name && form.phone === me.phone;

  return (
    <Card title="Your details">
      <form onSubmit={save} className="space-y-4" noValidate>
        <FormError message={Object.keys(act.fields).length ? undefined : act.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" htmlFor="first_name" error={first(act.fields.first_name)}>
            <Input id="first_name" autoComplete="given-name" required maxLength={150} value={form.first_name} onChange={set("first_name")} aria-invalid={!!act.fields.first_name} />
          </Field>
          <Field label="Last name" htmlFor="last_name" error={first(act.fields.last_name)}>
            <Input id="last_name" autoComplete="family-name" maxLength={150} value={form.last_name} onChange={set("last_name")} aria-invalid={!!act.fields.last_name} />
          </Field>
        </div>
        <Field label="Phone" htmlFor="phone" error={first(act.fields.phone)} hint="For example 077 123 4567">
          <Input id="phone" type="tel" autoComplete="tel" maxLength={20} value={form.phone} onChange={set("phone")} aria-invalid={!!act.fields.phone} />
        </Field>
        <dl className="grid gap-3 rounded-xl bg-ivory px-4 py-3 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-muted">Username</dt><dd className="text-charcoal">{me.username}</dd></div>
          <div><dt className="text-xs text-muted">Email</dt><dd className="break-all text-charcoal">{me.email}</dd></div>
          <div><dt className="text-xs text-muted">Role</dt><dd className="text-charcoal">{titleCase(me.role)}</dd></div>
        </dl>
        <div className="flex items-center justify-end gap-3">
          {saved && <p role="status" className="text-sm text-emerald-800">Saved.</p>}
          <Btn type="submit" disabled={act.busy || unchanged}>{act.busy ? "Saving…" : "Save changes"}</Btn>
        </div>
      </form>
    </Card>
  );
}

/** Changing the email sends a link to the new address; the account keeps the current email until it is opened. */
function EmailForm({ me }: { me: Me }) {
  const empty = { new_email: "", current_password: "" };
  const [form, setForm] = useState(empty);
  const [sentTo, setSentTo] = useState<string>();
  const act = useAction();
  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  async function send(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() => apiPost<{ pending_email: string }>("/auth/me/email/", form));
    if (r) { setForm(empty); setSentTo(r.pending_email); }
  }

  return (
    <Card title="Email address">
      <form onSubmit={send} className="space-y-4" noValidate>
        <p className="text-sm text-muted">
          Your current email is <span className="break-all font-semibold text-charcoal">{me.email}</span>. To change it, enter the new address:
          
        </p>
        {sentTo && (
          <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            We sent a confirmation link to <strong className="break-all">{sentTo}</strong>. Open it within 24 hours to finish the change.
            Until then you keep using {me.email}.
          </p>
        )}
        <FormError message={Object.keys(act.fields).length ? undefined : act.error} />
        <Field label="New email address" htmlFor="new_email" error={first(act.fields.new_email)}>
          <Input id="new_email" type="email" autoComplete="email" required maxLength={254} value={form.new_email} onChange={set("new_email")} aria-invalid={!!act.fields.new_email} />
        </Field>
        <Field label="Current password" htmlFor="email_password" error={first(act.fields.current_password)}>
          <Input id="email_password" type="password" autoComplete="current-password" required value={form.current_password} onChange={set("current_password")} aria-invalid={!!act.fields.current_password} />
        </Field>
        <div className="flex justify-end">
          <Btn type="submit" disabled={act.busy || !form.new_email.trim() || !form.current_password}>{act.busy ? "Sending…" : "Send confirmation link"}</Btn>
        </div>
      </form>
    </Card>
  );
}

function PasswordForm() {
  const empty = { current_password: "", new_password: "", confirm: "" };
  const [form, setForm] = useState(empty);
  const [mismatch, setMismatch] = useState(false);
  const [done, setDone] = useState(false);
  const act = useAction();
  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => { setDone(false); setMismatch(false); setForm({ ...form, [k]: e.target.value }); };

  async function save(e: FormEvent) {
    e.preventDefault();
    if (form.new_password !== form.confirm) { setMismatch(true); return; }
    const ok = await act.run(() => apiPost("/auth/change-password/", { current_password: form.current_password, new_password: form.new_password }));
    if (ok) { setForm(empty); setDone(true); }
  }

  return (
    <Card title="Change password">
      <form onSubmit={save} className="space-y-4" noValidate>
        <FormError message={Object.keys(act.fields).length ? undefined : act.error} />
        <Field label="Current password" htmlFor="current_password" error={first(act.fields.current_password)}>
          <Input id="current_password" type="password" autoComplete="current-password" required value={form.current_password} onChange={set("current_password")} aria-invalid={!!act.fields.current_password} />
        </Field>
        <Field label="New password" htmlFor="new_password" error={act.fields.new_password?.join(" ")} hint="At least 8 characters, not only numbers, and not a common password.">
          <Input id="new_password" type="password" autoComplete="new-password" required value={form.new_password} onChange={set("new_password")} aria-invalid={!!act.fields.new_password} />
        </Field>
        <Field label="Confirm new password" htmlFor="confirm" error={mismatch ? "The two new passwords do not match." : undefined}>
          <Input id="confirm" type="password" autoComplete="new-password" required value={form.confirm} onChange={set("confirm")} aria-invalid={mismatch} />
        </Field>
        <div className="flex items-center justify-end gap-3">
          {done && <p role="status" className="text-sm text-emerald-800">Your password has been changed.</p>}
          <Btn type="submit" disabled={act.busy || !form.current_password || !form.new_password || !form.confirm}>{act.busy ? "Changing…" : "Change password"}</Btn>
        </div>
      </form>
    </Card>
  );
}

/** Profile & settings for any role (render it from app/<role>/profile/page.tsx). Uses /api/auth/me/, /api/auth/me/email/ and /api/auth/change-password/. */
export default function ProfilePage() {
  const me = useApi<Me>("/auth/me/");
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHead title="Profile & settings" subtitle="Your name, phone number, email and password" />
      {me.error && <ErrorBox message={me.error} onRetry={me.reload} />}
      {!me.data && !me.error && <Loading />}
      {me.data && <DetailsForm key={me.data.id} me={me.data} onSaved={me.reload} />}
      {me.data && <EmailForm me={me.data} />}
      <PasswordForm />
    </div>
  );
}
