"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { NewClientModal } from "@/components/manager/ClientModals";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Input } from "@/components/ui/Form";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import type { ClientRow } from "@/lib/managerTypes";
import { useApi } from "@/lib/useApiClient";

type Data = { results: ClientRow[]; counts: { active: number; archived: number } };

export default function ClientsPage() {
  const router = useRouter();
  const [status, setStatus] = useState<"active" | "archived">("active");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const { data, error, loading, reload } = useApi<Data>(`/manager/clients/?${new URLSearchParams({ status, ...(q.trim() ? { q: q.trim() } : {}) })}`);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHead title="Clients" subtitle="Individuals and companies, their contacts and projects" actions={<Btn onClick={() => setCreating(true)}>New client</Btn>} />
      <Tabs label="Client status" value={status} onChange={setStatus}
        tabs={[{ value: "active", label: "Active", count: data?.counts.active }, { value: "archived", label: "Archived", count: data?.counts.archived }]} />
      <div className="w-full sm:w-80">
        <label htmlFor="client-q" className="sr-only">Search clients</label>
        <Input id="client-q" placeholder="Search by name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (data.results.length === 0 ? (
        <Empty>{q ? "No clients match." : status === "archived" ? "No archived clients." : "No clients yet. Add the first one."}</Empty>
      ) : (
        <div className={`overflow-x-auto rounded-xl border border-line bg-white ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wider text-muted">
              <tr><th scope="col" className="px-4 py-3">Client</th><th scope="col" className="px-4 py-3">Main contact</th><th scope="col" className="px-4 py-3">Contacts</th><th scope="col" className="px-4 py-3">Projects</th></tr>
            </thead>
            <tbody>
              {data.results.map((c) => (
                <tr key={c.id} className="border-t border-line hover:bg-ivory">
                  <td className="px-4 py-3">
                    <Link href={`/manager/clients/${c.id}`} className="font-semibold text-burgundy hover:underline">{c.name}</Link>
                    <span className="ml-2"><Badge tone={c.client_type === "company" ? "info" : "neutral"}>{c.client_type === "company" ? "Company" : "Individual"}</Badge></span>
                  </td>
                  <td className="px-4 py-3">{c.contact ?? <span className="text-muted">None yet</span>}<span className="block text-xs text-muted">{[c.email, c.phone].filter(Boolean).join(" · ")}</span></td>
                  <td className="px-4 py-3">{c.contacts}</td>
                  <td className="px-4 py-3">{c.projects}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {creating && <NewClientModal onClose={() => setCreating(false)} onDone={(id) => { setCreating(false); router.push(`/manager/clients/${id}`); }} />}
    </div>
  );
}
