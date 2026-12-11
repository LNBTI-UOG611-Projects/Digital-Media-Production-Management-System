"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, Copy, Search, UserPlus } from "lucide-react";
import { inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import { ago } from "@/components/owner/enquiries/format";
import KpiCard from "@/components/owner/KpiCard";
import { AccountStatus, RolePill } from "@/components/owner/users/RolePill";
import UserForm from "@/components/owner/users/UserForm";
import Modal from "@/components/shared/Modal";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import type { ManagedUser, RoleInfo, UserRole } from "@/lib/types/users";
import { useApi } from "@/lib/useApi";

type Tab = "people" | "roles";
type Created = { user: ManagedUser; password: string };

const TEAM: UserRole[] = ["owner", "manager", "employee", "freelancer"];

function sortUsers(a: ManagedUser, b: ManagedUser) {
  return a.name.localeCompare(b.name);
}

export default function UsersPage() {
  const users = useApi<ManagedUser[]>("/users/");
  const roles = useApi<RoleInfo[]>("/roles/");
  const [tab, setTab] = useState<Tab>("people");
  const [role, setRole] = useState<UserRole | "team" | "all">("team");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  const [copied, setCopied] = useState(false);

  for (const s of [users, roles]) {
    if (s.state.status === "loading") return <PageLoading label="Loading users" />;
    if (s.state.status === "error") return <PageError error={s.state.error} onRetry={s.retry} />;
  }
  if (users.state.status !== "ready" || roles.state.status !== "ready") return null;
  const all = users.state.data;
  const roleList = roles.state.data;

  const term = search.trim().toLowerCase();
  const visible = all
    .filter((u) => (role === "all" ? true : role === "team" ? TEAM.includes(u.role) : u.role === role))
    .filter((u) => (status === "all" ? true : status === "active" ? u.status === "active" : u.status !== "active"))
    .filter((u) => !term || [u.name, u.username, u.email].some((x) => x.toLowerCase().includes(term)))
    .sort(sortUsers);

  const activeTeam = all.filter((u) => TEAM.includes(u.role) && u.status === "active");
  const inactive = all.filter((u) => u.status !== "active");
  const clients = all.filter((u) => u.role === "client");

  function onCreated(user: ManagedUser, password?: string) {
    users.setData((list) => [...list, user]);
    roles.retry();
    setAdding(false);
    setCopied(false);
    setCreated({ user, password: password ?? "" });
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: "people", label: "People" },
    { id: "roles", label: "Roles" },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-burgundy">Users and roles</h1>
          <p className="text-muted">Who can sign in to Lova, and what each role can do.</p>
        </div>
        <Button className="inline-flex items-center gap-2" onClick={() => setAdding(true)}>
          <UserPlus size={18} aria-hidden="true" /> Add a team member
        </Button>
      </div>

      <section aria-label="Users summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Active team" value={`${activeTeam.length}`} note="Owners, managers, employees, freelancers" />
        <KpiCard label="Freelancers" value={`${activeTeam.filter((u) => u.role === "freelancer").length}`} note="Active freelancer accounts" />
        <KpiCard label="Clients" value={`${clients.length}`} note="They sign themselves up" />
        <KpiCard label="Not active" value={`${inactive.length}`} note="Cannot sign in" />
      </section>

      <div className="rounded-lg border border-line bg-white">
        <div role="tablist" aria-label="Users and roles" className="flex border-b border-line px-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`-mb-px border-b-2 px-4 py-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
                tab === t.id ? "border-burgundy text-burgundy" : "border-transparent text-muted hover:text-charcoal"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "people" ? (
          <div id="panel-people" role="tabpanel" aria-labelledby="tab-people">
            <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
              <label className="relative min-w-56 flex-1">
                <span className="sr-only">Search people</span>
                <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Name, username or email"
                  className={`${inputClass} pl-9`}
                />
              </label>
              <label className="flex items-center gap-2 text-sm">
                <span className="font-semibold">Role</span>
                <select value={role} onChange={(e) => setRole(e.target.value as typeof role)} className={`${inputClass} w-auto`}>
                  <option value="team">Whole team</option>
                  {roleList.map((r) => <option key={r.value} value={r.value}>{r.label}s</option>)}
                  <option value="all">Everyone</option>
                </select>
              </label>
              <label className="flex items-center gap-2 text-sm">
                <span className="font-semibold">Status</span>
                <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={`${inputClass} w-auto`}>
                  <option value="all">Any</option>
                  <option value="active">Active</option>
                  <option value="inactive">Not active</option>
                </select>
              </label>
            </div>

            <p className="sr-only" role="status">{visible.length} people shown</p>
            {visible.length === 0 ? (
              <div className="p-5"><EmptyNote>No one matches your filters.</EmptyNote></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[46rem] text-sm">
                  <caption className="sr-only">People</caption>
                  <thead>
                    <tr className="border-b border-line text-left text-muted">
                      <th scope="col" className="px-5 py-3 font-semibold">Name</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Role</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Contact</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Status</th>
                      <th scope="col" className="px-3 py-3 font-semibold">Last signed in</th>
                      <th scope="col" className="px-5 py-3"><span className="sr-only">Open</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((u) => (
                      <tr key={u.id} className="border-b border-line last:border-0 hover:bg-ivory/60">
                        <td className="px-5 py-3">
                          <p className="font-semibold">
                            {u.name}
                            {u.is_self && <span className="ml-2 rounded-full bg-ivory px-2 py-0.5 text-xs font-semibold text-muted">You</span>}
                          </p>
                          <p className="text-xs text-muted">@{u.username}{u.job_title && ` · ${u.job_title}`}{u.tier && ` · ${u.tier}`}</p>
                        </td>
                        <td className="px-3 py-3"><RolePill role={u.role} label={u.role_label} /></td>
                        <td className="px-3 py-3">
                          <p>{u.email}</p>
                          {u.phone && <p className="text-xs text-muted">{u.phone}</p>}
                        </td>
                        <td className="px-3 py-3"><AccountStatus status={u.status} /></td>
                        <td className="px-3 py-3 text-muted">{u.last_login ? ago(u.last_login) : "Never"}</td>
                        <td className="px-5 py-3 text-right">
                          <Link
                            href={`/owner/users/${u.id}`}
                            className="font-semibold text-burgundy underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
                          >
                            Manage<span className="sr-only"> {u.name}</span>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div id="panel-roles" role="tabpanel" aria-labelledby="tab-roles" className="p-5">
            <p className="mb-4 text-sm text-muted">
              Lova has five fixed roles. To change what someone can do, give them a different role.
            </p>
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {roleList.map((r) => (
                <li key={r.value} className="rounded-lg border border-line p-5">
                  <div className="flex items-center justify-between gap-3">
                    <RolePill role={r.value} label={r.label} />
                    <span className="text-sm text-muted">
                      {r.active_users} active{r.total_users !== r.active_users && ` of ${r.total_users}`}
                    </span>
                  </div>
                  <p className="mt-3 text-sm">{r.description}</p>
                  <ul className="mt-3 space-y-1 text-sm">
                    {r.can.map((c) => (
                      <li key={c} className="flex gap-2">
                        <Check size={16} className="mt-0.5 shrink-0 text-gold" aria-hidden="true" /> {c}
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="mt-4 text-sm font-semibold text-burgundy underline-offset-2 hover:underline"
                    onClick={() => {
                      setRole(r.value);
                      setStatus("all");
                      setTab("people");
                    }}
                  >
                    See {r.label.toLowerCase()}s
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <Modal open={adding} onClose={() => setAdding(false)} title="Add a team member">
        {adding && <UserForm roles={roleList} onSaved={onCreated} onCancel={() => setAdding(false)} />}
      </Modal>

      <Modal open={created !== null} onClose={() => setCreated(null)} title="Account created" size="narrow">
        {created && (
          <div className="space-y-4">
            <p>
              Give {created.user.first_name || created.user.username} these sign-in details privately. The password is not
              shown again.
            </p>
            <dl className="rounded-md border border-line bg-ivory p-4 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted">Username</dt><dd className="font-mono font-semibold">{created.user.username}</dd></div>
              <div className="mt-1 flex justify-between gap-3"><dt className="text-muted">Password</dt><dd className="font-mono font-semibold">{created.password}</dd></div>
            </dl>
            <div className="flex flex-wrap justify-end gap-3">
              <button
                type="button"
                className={secondaryButton}
                onClick={() =>
                  navigator.clipboard
                    .writeText(`Username: ${created.user.username}\nPassword: ${created.password}`)
                    .then(() => setCopied(true))
                }
              >
                <Copy size={16} aria-hidden="true" /> {copied ? "Copied" : "Copy both"}
              </button>
              <Button onClick={() => setCreated(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
