"use client";
// Create / edit dialogs for clients and their contacts (Manager > Clients).

import { useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { Field, FormError, Input, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { apiPatch, apiPost } from "@/lib/apiClient";
import type { ClientContactRow, ClientDetailData } from "@/lib/managerTypes";
import { useAction } from "@/lib/useApiClient";

type Done = { onClose: () => void; onDone: (id?: number) => void };
type Person = { first_name: string; last_name: string; email: string; phone: string; position: string };
const blankPerson: Person = { first_name: "", last_name: "", email: "", phone: "", position: "" };

function PersonFields({ value, onChange, fields, prefix = "" }: { value: Person; onChange: (p: Person) => void; fields: Record<string, string[]>; prefix?: string }) {
  const set = (k: keyof Person) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value });
  const err = (k: string) => (fields[`${prefix}${k}`] ?? fields[k])?.[0];
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="First name" htmlFor="pf-first" error={err("first_name")}><Input id="pf-first" rule="personName" value={value.first_name} onChange={set("first_name")} required /></Field>
      <Field label="Last name" htmlFor="pf-last" error={err("last_name")}><Input id="pf-last" rule="personName" value={value.last_name} onChange={set("last_name")} /></Field>
      <Field label="Email" htmlFor="pf-email" error={err("email")}><Input id="pf-email" type="email" rule="email" value={value.email} onChange={set("email")} required /></Field>
      <Field label="Phone" htmlFor="pf-phone" error={err("phone")}><Input id="pf-phone" type="tel" rule="phone" value={value.phone} onChange={set("phone")} /></Field>
      <div className="sm:col-span-2"><Field label="Position (optional)" htmlFor="pf-pos" error={err("position")}><Input id="pf-pos" rule="title" placeholder="e.g. Marketing manager" value={value.position} onChange={set("position")} /></Field></div>
    </div>
  );
}

const accountNote = "A login account is created with no password, so they cannot sign in until a password is set for them.";

export function NewClientModal({ onClose, onDone }: Done) {
  const [kind, setKind] = useState<"individual" | "company">("individual");
  const [company, setCompany] = useState("");
  const [address, setAddress] = useState("");
  const [person, setPerson] = useState<Person>(blankPerson);
  const [withContact, setWithContact] = useState(true);
  const act = useAction();
  const guard = useConfirmedSubmit();
  const needsPerson = kind === "individual" || withContact;
  const who = kind === "company" ? company.trim() : `${person.first_name} ${person.last_name}`.trim();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    guard.request(e.currentTarget, {
      title: `Create ${who || "this client"}?`,
      message: <p>The client is added{needsPerson ? `, with a login account for ${person.email}` : ""}.</p>,
      confirmLabel: "Create client",
    }, save);
  }

  async function save() {
    const out = await act.run(() => apiPost<{ id: number }>("/manager/clients/", {
      client_type: kind, company_name: company, address, ...(needsPerson ? { contact: person } : {}),
    }));
    if (out) onDone(out.id);
  }

  return (
    <Modal title="New client" onClose={onClose} wide>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <FormError message={act.error} />
        <fieldset>
          <legend className="mb-1 text-sm font-semibold text-charcoal">Type of client</legend>
          <div className="flex gap-4 text-sm">
            {(["individual", "company"] as const).map((k) => (
              <label key={k} className="flex items-center gap-2">
                <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} className="h-4 w-4 accent-burgundy" />
                {k === "individual" ? "Individual person" : "Company"}
              </label>
            ))}
          </div>
        </fieldset>
        {kind === "company" && (
          <Field label="Company name" htmlFor="nc-company" error={act.fields.company_name?.[0]}><Input id="nc-company" rule="orgName" value={company} onChange={(e) => setCompany(e.target.value)} required /></Field>
        )}
        <Field label="Address (optional)" htmlFor="nc-address"><Textarea id="nc-address" rule="text" value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
        {kind === "company" && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={withContact} onChange={(e) => setWithContact(e.target.checked)} className="h-4 w-4 accent-burgundy" />
            Add the first contact person now
          </label>
        )}
        {needsPerson && (
          <div className="space-y-2 rounded-xl border border-line p-4">
            <p className="text-sm font-semibold text-charcoal">{kind === "individual" ? "The client" : "Contact person"}</p>
            <PersonFields value={person} onChange={setPerson} fields={act.fields} prefix="contact." />
            <p className="text-xs text-muted">{accountNote}</p>
          </div>
        )}
        {act.fields.contact && <p role="alert" className="text-sm text-burgundy">{act.fields.contact[0]}</p>}
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn type="submit" disabled={act.busy}>{act.busy ? "Saving…" : "Create client"}</Btn>
        </div>
      </form>
      {guard.modal}
    </Modal>
  );
}

export function EditClientModal({ client, onClose, onDone }: Done & { client: ClientDetailData }) {
  const [kind, setKind] = useState(client.client_type);
  const [company, setCompany] = useState(client.company_name);
  const [address, setAddress] = useState(client.address);
  const act = useAction();
  const guard = useConfirmedSubmit();

  async function save() {
    if (await act.run(() => apiPatch(`/manager/clients/${client.id}/`, { client_type: kind, company_name: company, address }))) onDone();
  }

  return (
    <Modal title="Edit client" onClose={onClose}>
      <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); guard.request(e.currentTarget, null, save); }}>
        <FormError message={act.error} />
        <fieldset>
          <legend className="mb-1 text-sm font-semibold text-charcoal">Type of client</legend>
          <div className="flex gap-4 text-sm">
            {(["individual", "company"] as const).map((k) => (
              <label key={k} className="flex items-center gap-2">
                <input type="radio" name="edit-kind" checked={kind === k} onChange={() => setKind(k)} className="h-4 w-4 accent-burgundy" />
                {k === "individual" ? "Individual person" : "Company"}
              </label>
            ))}
          </div>
          {act.fields.client_type && <p role="alert" className="mt-1 text-sm text-burgundy">{act.fields.client_type[0]}</p>}
        </fieldset>
        {kind === "company" && (
          <Field label="Company name" htmlFor="ec-company" error={act.fields.company_name?.[0]}><Input id="ec-company" rule="orgName" value={company} onChange={(e) => setCompany(e.target.value)} required /></Field>
        )}
        <Field label="Address" htmlFor="ec-address"><Textarea id="ec-address" rule="text" value={address} onChange={(e) => setAddress(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn type="submit" disabled={act.busy}>{act.busy ? "Saving…" : "Save client"}</Btn>
        </div>
      </form>
    </Modal>
  );
}

/** Add a contact (contact omitted) or edit one. */
export function ContactModal({ clientId, contact, onClose, onDone }: Done & { clientId: number; contact?: ClientContactRow }) {
  const [person, setPerson] = useState<Person>(contact
    ? { first_name: contact.first_name, last_name: contact.last_name, email: contact.email, phone: contact.phone, position: contact.position }
    : blankPerson);
  const act = useAction();
  const guard = useConfirmedSubmit();

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    guard.request(e.currentTarget, contact ? null : {
      title: `Add ${`${person.first_name} ${person.last_name}`.trim()} as a contact?`,
      message: <p>A login account is created for {person.email}.</p>,
      confirmLabel: "Add contact",
    }, save);
  }

  async function save() {
    const out = await act.run(() => (contact ? apiPatch(`/manager/contacts/${contact.id}/`, person) : apiPost(`/manager/clients/${clientId}/contacts/`, person)));
    if (out) onDone();
  }

  return (
    <Modal title={contact ? `Edit ${contact.name}` : "Add a contact"} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <FormError message={act.error} />
        <PersonFields value={person} onChange={setPerson} fields={act.fields} />
        {!contact && <p className="text-xs text-muted">{accountNote}</p>}
        <div className="flex justify-end gap-2">
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn type="submit" disabled={act.busy}>{act.busy ? "Saving…" : contact ? "Save contact" : "Add contact"}</Btn>
        </div>
      </form>
      {guard.modal}
    </Modal>
  );
}
