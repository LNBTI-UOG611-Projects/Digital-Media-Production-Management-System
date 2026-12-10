"use client";

import { useState, type FormEvent } from "react";
import { Button, Card, CardTitle, EmptyState, Field, Notice, PageHeader, StatCard, StatusBadge, fmtDate, inputClass, lkr } from "@/components/portal/ui";
import { ErrorText, Loaded, useApi } from "@/components/portal/useApi";
import { ApiError } from "@/lib/api";
import { getExpenseClaims, getSchedule, getTasks, submitExpenseClaim, todayISO, type ExpenseClaim } from "@/lib/employee";

const CATEGORIES = ["Travel", "Food", "Props", "Equipment hire", "Other"];
const EMPTY = { project: "", category: CATEGORIES[0], amount: "", spent_on: "", description: "", receipt_link: "" };
type Form = typeof EMPTY;

/** Projects the employee works on (the API only accepts claims for these). */
async function myProjects() {
  const [tasks, schedule] = await Promise.all([getTasks(), getSchedule(todayISO(-365), todayISO(365))]);
  const map = new Map<number, string>();
  tasks.forEach((t) => map.set(t.project, t.project_title));
  schedule.results.forEach((s) => map.set(s.project_id, s.project_title));
  return [...map].map(([id, title]) => ({ id, title })).sort((a, b) => a.title.localeCompare(b.title));
}

export default function ExpensesPage() {
  const state = useApi(async () => {
    const [claims, projects] = await Promise.all([getExpenseClaims(), myProjects()]);
    return { claims, projects };
  });
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Form | "form", string>>>({});
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState<"all" | ExpenseClaim["status"]>("all");

  const set = (k: keyof Form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setErrors((er) => ({ ...er, [k]: undefined, form: undefined }));
  };

  async function submit(e: FormEvent, defaultProject: number | undefined) {
    e.preventDefault();
    const project = Number(form.project) || defaultProject;
    const found: typeof errors = {};
    if (!project) found.project = "Choose a project.";
    if (!(Number(form.amount) > 0)) found.amount = "Enter an amount greater than 0.";
    if (!form.spent_on) found.spent_on = "Choose the date you spent the money.";
    else if (form.spent_on > todayISO()) found.spent_on = "The date cannot be in the future.";
    if (form.description.trim().length < 5) found.description = "Say what the money was for.";
    if (!/^https?:\/\/\S+\.\S+/.test(form.receipt_link.trim())) found.receipt_link = "Paste a link to the receipt photo, starting with https://";
    setErrors(found);
    if (Object.keys(found).length) return;

    setSending(true);
    try {
      const claim = await submitExpenseClaim({
        project: project!,
        category: form.category,
        amount: Number(form.amount).toFixed(2),
        spent_on: form.spent_on,
        description: form.description.trim(),
        receipt_link: form.receipt_link.trim(),
      });
      state.setData((d) => d && { ...d, claims: [claim, ...d.claims] });
      setForm(EMPTY);
      setNotice(`Expense claim for ${lkr(Number(claim.amount))} sent to your manager for approval.`);
    } catch (err) {
      if (err instanceof ApiError) {
        const { non_field_errors, ...fields } = err.fields;
        setErrors({ ...fields, form: non_field_errors ?? (Object.keys(fields).length ? undefined : err.message) });
      } else setErrors({ form: "Could not send the claim. Please try again." });
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <PageHeader title="Expense claims" subtitle="Get paid back for money you spent on a project." />
      {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}

      <Loaded state={state}>
        {({ claims, projects }) => {
          const sum = (s: ExpenseClaim["status"]) => claims.filter((c) => c.status === s).reduce((t, c) => t + Number(c.amount), 0);
          const shown = claims.filter((c) => filter === "all" || c.status === filter);
          return (
            <>
              <div className="mb-6 grid gap-4 sm:grid-cols-3">
                <StatCard label="Waiting for approval" value={lkr(sum("pending"))} />
                <StatCard label="Approved" value={lkr(sum("approved"))} />
                <StatCard label="Rejected" value={lkr(sum("rejected"))} />
              </div>

              <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
                <Card className="h-fit">
                  <CardTitle>New claim</CardTitle>
                  {projects.length === 0 ? (
                    <EmptyState>You are not assigned to any project yet, so there is nothing to claim against.</EmptyState>
                  ) : (
                    <form onSubmit={(e) => submit(e, projects[0]?.id)} noValidate className="space-y-4">
                      {errors.form && <ErrorText>{errors.form}</ErrorText>}
                      <Field label="Project" htmlFor="project" error={errors.project}>
                        <select id="project" value={form.project || projects[0].id} onChange={set("project")} className={inputClass}>
                          {projects.map((p) => (
                            <option key={p.id} value={p.id}>{p.title}</option>
                          ))}
                        </select>
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Category" htmlFor="category" error={errors.category}>
                          <select id="category" value={form.category} onChange={set("category")} className={inputClass}>
                            {CATEGORIES.map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Amount (LKR)" htmlFor="amount" error={errors.amount}>
                          <input id="amount" type="number" min="0" step="0.01" inputMode="decimal" value={form.amount} onChange={set("amount")} className={inputClass} />
                        </Field>
                      </div>
                      <Field label="Date spent" htmlFor="spent_on" error={errors.spent_on}>
                        <input id="spent_on" type="date" max={todayISO()} value={form.spent_on} onChange={set("spent_on")} className={inputClass} />
                      </Field>
                      <Field label="What was it for?" htmlFor="description" error={errors.description}>
                        <textarea id="description" rows={2} value={form.description} onChange={set("description")} className={inputClass} />
                      </Field>
                      <Field label="Receipt link" htmlFor="receipt_link" error={errors.receipt_link} hint="Upload the photo to Drive or similar and paste the share link.">
                        <input id="receipt_link" type="url" value={form.receipt_link} onChange={set("receipt_link")} placeholder="https://" className={inputClass} />
                      </Field>
                      <Button type="submit" disabled={sending} className="w-full">
                        {sending ? "Sending…" : "Submit claim"}
                      </Button>
                    </form>
                  )}
                </Card>

                <Card>
                  <CardTitle
                    action={
                      <select aria-label="Filter claims" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className={`${inputClass} w-auto py-1`}>
                        <option value="all">All</option>
                        <option value="pending">Pending</option>
                        <option value="approved">Approved</option>
                        <option value="rejected">Rejected</option>
                      </select>
                    }
                  >
                    My claims
                  </CardTitle>
                  {shown.length === 0 ? (
                    <EmptyState>{claims.length === 0 ? "You have not made any claims yet." : "No claims with this status."}</EmptyState>
                  ) : (
                    <ul className="divide-y divide-line">
                      {shown.map((c) => (
                        <li key={c.id} className="py-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-medium text-charcoal">
                                {c.category} · {lkr(Number(c.amount))}
                              </p>
                              <p className="text-xs text-muted">
                                {c.project_title} · {fmtDate(c.spent_on)} ·{" "}
                                <a href={c.receipt_link} target="_blank" rel="noreferrer" className="text-burgundy hover:underline">Receipt ↗</a>
                              </p>
                              {c.description && <p className="mt-1 text-sm text-charcoal">{c.description}</p>}
                            </div>
                            <StatusBadge status={c.status} />
                          </div>
                          {c.review_note && (
                            <p className={`mt-2 rounded-lg px-3 py-2 text-xs ${c.status === "rejected" ? "bg-red-50 text-red-800" : "bg-ivory text-charcoal"}`}>
                              Manager: {c.review_note}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </>
          );
        }}
      </Loaded>
    </>
  );
}
