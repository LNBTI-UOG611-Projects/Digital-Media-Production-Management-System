"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, KeyRound, RefreshCw, UserCheck, UserX } from "lucide-react";
import { Field, FormError, describe, inputClass, quietButton, secondaryButton } from "@/components/owner/catalogue/ui";
import { formatDateTime, formatDay } from "@/components/owner/enquiries/format";
import MessageForm from "@/components/owner/enquiries/MessageForm";
import Modal from "@/components/shared/Modal";
import { PageError, PageLoading } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPost } from "@/lib/api";
import type { ManagedUser, RoleInfo } from "@/lib/types/users";
import { useApi } from "@/lib/useApi";
import { generatePassword } from "./password";
import { AccountStatus, RolePill } from "./RolePill";
import UserForm from "./UserForm";

type Dialog = "deactivate" | "password" | null;

const card = "rounded-lg border border-line bg-white p-5";

export default function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const path = `/users/${id}/`;
  const user = useApi<ManagedUser>(path);
  const roles = useApi<RoleInfo[]>("/roles/");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0);

  for (const s of [user, roles]) {
    if (s.state.status === "loading") return <PageLoading label="Loading user" />;
    if (s.state.status === "error") return <PageError error={s.state.error} onRetry={s.retry} />;
  }
  if (user.state.status !== "ready" || roles.state.status !== "ready") return null;
  const u = user.state.data;
  const active = u.status === "active";
  const blockedTier = u.tier === "suspended" || u.tier === "blacklisted";

  function applied(saved: ManagedUser, message: string) {
    user.setData(() => saved);
    setFormKey((k) => k + 1);
    setDialog(null);
    setError(null);
    setNotice(message);
  }

  async function reactivate() {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      applied(await apiPost<ManagedUser>(`${path}reactivate/`, {}), `${u.name} can sign in again.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link
        href="/owner/users"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-burgundy underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Users and roles
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl text-burgundy">{u.name}</h1>
            <RolePill role={u.role} label={u.role_label} />
            {u.is_self && <span className="rounded-full bg-ivory px-2 py-0.5 text-xs font-semibold text-muted">You</span>}
          </div>
          <p className="text-muted">
            @{u.username} · joined {formatDay(u.date_joined)} · {u.last_login ? `last signed in ${formatDateTime(u.last_login)}` : "has never signed in"}
          </p>
        </div>
        <AccountStatus status={u.status} />
      </header>

      <div aria-live="polite" className="space-y-2">
        {notice && <p className="rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm">{notice}</p>}
        <FormError message={error ?? undefined} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <section className={card} aria-labelledby="details-h">
          <h2 id="details-h" className="mb-4 font-display text-xl text-burgundy">Details and role</h2>
          <UserForm
            key={formKey}
            initial={u}
            roles={roles.state.data}
            onSaved={(saved) => {
              applied(saved, saved.role !== u.role ? `${saved.name} is now ${saved.role_label.toLowerCase()}.` : "Changes saved.");
              roles.retry();
            }}
          />
        </section>

        <aside className="space-y-4" aria-label="Account actions">
          <section className={card} aria-labelledby="access-h">
            <h2 id="access-h" className="mb-2 font-display text-lg text-burgundy">Sign-in</h2>
            {u.tier && <p className="mb-2 text-sm">Freelancer tier: <span className="font-semibold capitalize">{u.tier}</span></p>}
            <p className="text-sm text-muted">
              {active ? "This account can sign in." : "This account cannot sign in."}
              {blockedTier && ` They are ${u.tier}, so they cannot take work.`}
            </p>
            {u.role === "freelancer" && (
              <Link href="/owner/freelancers" className="mt-2 inline-block text-sm font-semibold text-burgundy underline-offset-2 hover:underline">
                Manage tier, suspension and blacklisting
              </Link>
            )}
            <div className="mt-4 flex flex-col gap-2">
              <button type="button" className={`${secondaryButton} justify-center`} onClick={() => setDialog("password")}>
                <KeyRound size={16} aria-hidden="true" /> Set a new password
              </button>
              {active && !u.is_self && (
                <button type="button" className={`${secondaryButton} justify-center`} onClick={() => setDialog("deactivate")}>
                  <UserX size={16} aria-hidden="true" /> Deactivate
                </button>
              )}
              {u.status === "inactive" && (
                <Button className="inline-flex items-center justify-center gap-2" disabled={busy} onClick={reactivate}>
                  <UserCheck size={18} aria-hidden="true" /> {busy ? "Reactivating…" : "Reactivate"}
                </Button>
              )}
            </div>
            {u.is_self && <p className="mt-3 text-xs text-muted">You cannot deactivate your own account.</p>}
          </section>
        </aside>
      </div>

      <Modal open={dialog === "deactivate"} onClose={() => setDialog(null)} title={`Deactivate ${u.name}?`}>
        {dialog === "deactivate" && (
          <MessageForm<ManagedUser>
            id="deactivate-reason"
            field="reason"
            label="Reason"
            hint="Saved in the audit log. They are signed out and cannot sign in until you reactivate them. Nothing is deleted."
            placeholder="E.g. Left the company in December."
            submitLabel="Deactivate account"
            send={(reason) => apiPost<ManagedUser>(`${path}deactivate/`, { reason })}
            onDone={(saved) => applied(saved, `${saved.name} can no longer sign in.`)}
            onCancel={() => setDialog(null)}
          />
        )}
      </Modal>

      <Modal open={dialog === "password"} onClose={() => setDialog(null)} title="Set a new password" size="narrow">
        {dialog === "password" && (
          <PasswordForm
            send={(password) => apiPost<ManagedUser>(`${path}reset-password/`, { password })}
            onDone={(saved, password) => applied(saved, `New password set for ${saved.name}: ${password} (give it to them privately).`)}
            onCancel={() => setDialog(null)}
          />
        )}
      </Modal>
    </div>
  );
}

function PasswordForm({ send, onDone, onCancel }: {
  send: (password: string) => Promise<ManagedUser>;
  onDone: (user: ManagedUser, password: string) => void;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const fieldError = error?.fields.password;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await send(password), password);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const hint = "Their old password stops working. Give them this one privately.";
  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError message={error && !fieldError ? error.message : undefined} />
      <Field id="new-password" label="New password" error={fieldError} hint={hint}>
        <div className="flex gap-2">
          <input
            {...describe("new-password", fieldError, hint)}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            className={`${inputClass} font-mono`}
          />
          <button type="button" className={quietButton} onClick={() => setPassword(generatePassword())} aria-label="Make a random password" title="Make a random password">
            <RefreshCw size={16} aria-hidden="true" />
          </button>
        </div>
      </Field>
      <div className="flex justify-end gap-3">
        <button type="button" className={secondaryButton} onClick={onCancel}>Cancel</button>
        <Button type="submit" disabled={busy || !password}>{busy ? "Saving…" : "Set password"}</Button>
      </div>
    </form>
  );
}
