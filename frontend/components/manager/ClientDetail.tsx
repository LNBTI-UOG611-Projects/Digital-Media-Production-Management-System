"use client";

import Link from "next/link";
import { useState } from "react";
import { ContactModal, EditClientModal } from "@/components/manager/ClientModals";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Card } from "@/components/ui/Card";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { apiDelete, apiPost } from "@/lib/apiClient";
import { fmtDate, fmtDateYear, moneyExact, titleCase } from "@/lib/format";
import type { ClientContactRow, ClientDetailData } from "@/lib/managerTypes";
import { useAction, useApi } from "@/lib/useApiClient";

type Dialog = { kind: "edit" | "archive" | "restore" | "addContact" } | { kind: "editContact" | "removeContact"; contact: ClientContactRow };
const linkBtn = "text-burgundy hover:underline focus:outline-none focus-visible:underline";

export default function ClientDetail({ id }: { id: string }) {
  const { data, error, reload } = useApi<ClientDetailData>(`/manager/clients/${id}/`);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState("");
  const confirm = useAction();

  if (!data) return error ? <ErrorBox message={error} onRetry={reload} /> : <Loading />;
  const c = data;
  const archived = c.status === "archived";
  const open = (d: Dialog) => { confirm.clear(); setNotice(""); setDialog(d); };
  const close = () => setDialog(null);
  const done = (message: string) => { setDialog(null); setNotice(message); reload(); };
  const confirmRun = async (fn: () => Promise<unknown>, message: string) => {
    if ((await confirm.run(async () => { await fn(); return true; })) !== null) done(message);
  };
  const canAddContact = !archived && (c.client_type === "company" || c.contacts.length === 0);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <p className="text-sm"><Link href="/manager/clients" className="text-burgundy hover:underline">← All clients</Link></p>
      <PageHead
        title={c.name}
        subtitle={`${c.client_type === "company" ? "Company" : "Individual"} · ${titleCase(c.loyalty_tier)} tier`}
        actions={(
          <>
            {archived && <Badge tone="neutral">Archived</Badge>}
            {!archived && <Btn variant="outline" onClick={() => open({ kind: "edit" })}>Edit client</Btn>}
            {!archived && <Btn variant="outline" onClick={() => open({ kind: "archive" })}>Archive</Btn>}
            {archived && <Btn onClick={() => open({ kind: "restore" })}>Restore</Btn>}
          </>
        )}
      />
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-900">{notice}</p>}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Details">
          <dl className="space-y-3 text-sm">
            <div><dt className="text-xs uppercase tracking-wider text-muted">Address</dt><dd className="whitespace-pre-line">{c.address || "Not given"}</dd></div>
            <div><dt className="text-xs uppercase tracking-wider text-muted">Owed now</dt><dd className={Number(c.outstanding) > 0 ? "font-semibold text-burgundy" : ""}>{moneyExact(c.outstanding)}</dd></div>
          </dl>
          <div className="mt-4">
            <Link href={`/manager/quotations?client=${c.id}`} className={`text-sm ${linkBtn}`}>Quotations for this client →</Link>
          </div>
        </Card>

        <Card title="Contacts" className="lg:col-span-2" action={canAddContact ? <Btn small onClick={() => open({ kind: "addContact" })}>Add contact</Btn> : undefined}>
          {c.contacts.length === 0 && <Empty>No contacts yet.</Empty>}
          <ul className="divide-y divide-line">
            {c.contacts.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <div className="min-w-0 text-sm">
                  <p className="font-semibold text-charcoal">{p.name}{p.position && <span className="font-normal text-muted"> · {p.position}</span>}</p>
                  <p className="text-muted">{p.email}{p.phone && ` · ${p.phone}`}</p>
                  {!p.can_sign_in && <p className="text-xs text-muted">Cannot sign in yet (no password set)</p>}
                </div>
                {!archived && (
                  <div className="flex gap-3 text-sm">
                    <button type="button" className={linkBtn} onClick={() => open({ kind: "editContact", contact: p })}>Edit<span className="sr-only"> {p.name}</span></button>
                    {!(c.client_type === "individual" && c.contacts.length === 1) && (
                      <button type="button" className={linkBtn} onClick={() => open({ kind: "removeContact", contact: p })}>Remove<span className="sr-only"> {p.name}</span></button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Projects">
          {c.projects.length === 0 && <Empty>No projects yet.</Empty>}
          <ul className="divide-y divide-line">
            {c.projects.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <Link href={`/manager/projects/${p.id}`} className="font-semibold text-burgundy hover:underline">{p.title}</Link>
                <span className="flex items-center gap-2 text-muted">{fmtDate(p.start_date)} <Badge tone={statusTone(p.stage)}>{titleCase(p.stage)}</Badge></span>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Quotations">
          {c.quotations.length === 0 && <Empty>No quotations yet.</Empty>}
          <ul className="divide-y divide-line">
            {c.quotations.map((q) => (
              <li key={q.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <Link href={`/manager/quotations/${q.id}`} className="font-semibold text-burgundy hover:underline">{q.service}</Link>
                <span className="flex items-center gap-2 text-muted">{moneyExact(q.total)} · valid to {fmtDateYear(q.expiry)} <Badge tone={statusTone(q.status)}>{titleCase(q.status)}</Badge></span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {dialog?.kind === "edit" && <EditClientModal client={c} onClose={close} onDone={() => done("Client saved.")} />}
      {dialog?.kind === "addContact" && <ContactModal clientId={c.id} onClose={close} onDone={() => done("Contact added.")} />}
      {dialog?.kind === "editContact" && <ContactModal clientId={c.id} contact={dialog.contact} onClose={close} onDone={() => done("Contact saved.")} />}
      {dialog?.kind === "removeContact" && (
        <ConfirmModal title={`Remove ${dialog.contact.name}?`} confirmLabel="Remove contact" busy={confirm.busy} error={confirm.error} onClose={close}
          onConfirm={() => confirmRun(() => apiDelete(`/manager/contacts/${dialog.contact.id}/`), "Contact removed.")}>
          <p>They will no longer be linked to {c.name}, and their login is switched off. Their past records are kept.</p>
        </ConfirmModal>
      )}
      {dialog?.kind === "archive" && (
        <ConfirmModal title={`Archive ${c.name}?`} confirmLabel="Archive client" busy={confirm.busy} error={confirm.error} onClose={close}
          onConfirm={() => confirmRun(() => apiPost(`/manager/clients/${c.id}/archive/`, { archive: true }), "Client archived.")}>
          <p>Archived clients are hidden from lists and cannot get new quotations or projects. Their history is kept and you can restore them later.</p>
          <p className="text-muted">A client with projects still in progress cannot be archived.</p>
        </ConfirmModal>
      )}
      {dialog?.kind === "restore" && (
        <ConfirmModal title={`Restore ${c.name}?`} confirmLabel="Restore client" busy={confirm.busy} error={confirm.error} onClose={close}
          onConfirm={() => confirmRun(() => apiPost(`/manager/clients/${c.id}/archive/`, { archive: false }), "Client restored.")}>
          <p>The client will appear in lists and pickers again.</p>
        </ConfirmModal>
      )}
    </div>
  );
}
