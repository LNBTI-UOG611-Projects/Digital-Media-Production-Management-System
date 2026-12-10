"use client";

import Link from "next/link";
import { useState } from "react";
import { Badge, statusTone } from "@/components/ui/Badge";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { money, titleCase } from "@/lib/format";
import { useApi } from "@/lib/useApiClient";

type Row = { id: number; name: string; tier: string; day_rate: string | null; location: string; skills: { name: string; level: number; verified: boolean }[]; rating: number | null; portfolio_total: number; portfolio_verified: number; jobs_done: number };
type Data = { results: Row[]; tiers: string[]; counts: Record<string, number> };

export default function FreelancersPage() {
  const [tier, setTier] = useState("");
  const { data, error, loading, reload } = useApi<Data>(`/manager/freelancers/${tier ? `?tier=${tier}` : ""}`);
  const tabs = [{ value: "", label: "Everyone" }, ...(data?.tiers ?? ["applicant", "probation", "approved", "preferred", "suspended", "blacklisted"]).map((t) => ({ value: t, label: titleCase(t), count: data?.counts[t] }))];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHead title="Freelancers" subtitle="Check portfolios, then approve, suspend or promote" />
      <Tabs label="Freelancer tier" value={tier} onChange={setTier} tabs={tabs} />
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (data.results.length === 0 ? <Empty>No freelancers in this group.</Empty> : (
        <div className={`overflow-x-auto rounded-xl border border-line bg-white ${loading ? "opacity-60" : ""}`}>
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-ivory text-left text-xs uppercase tracking-wider text-muted">
              <tr><th scope="col" className="px-4 py-3">Freelancer</th><th scope="col" className="px-4 py-3">Tier</th><th scope="col" className="px-4 py-3">Skills</th><th scope="col" className="px-4 py-3">Portfolio</th><th scope="col" className="px-4 py-3">Rating</th><th scope="col" className="px-4 py-3">Rate</th></tr>
            </thead>
            <tbody>
              {data.results.map((f) => (
                <tr key={f.id} className="border-t border-line hover:bg-ivory">
                  <td className="px-4 py-3"><Link href={`/manager/freelancers/${f.id}`} className="font-semibold text-burgundy hover:underline">{f.name}</Link><span className="block text-xs text-muted">{f.location || "No location"} · {f.jobs_done} job{f.jobs_done === 1 ? "" : "s"} done</span></td>
                  <td className="px-4 py-3"><Badge tone={statusTone(f.tier)}>{titleCase(f.tier)}</Badge></td>
                  <td className="px-4 py-3"><div className="flex flex-wrap gap-1">{f.skills.map((s) => (<Badge key={s.name} tone={s.verified ? "good" : "neutral"}>{s.name}</Badge>))}</div></td>
                  <td className="px-4 py-3">{f.portfolio_verified} of {f.portfolio_total} verified</td>
                  <td className="px-4 py-3">{f.rating ?? "–"}</td>
                  <td className="px-4 py-3">{money(f.day_rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
