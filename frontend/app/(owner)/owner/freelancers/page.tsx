"use client";

import Link from "next/link";
import { useState } from "react";
import { Search, Star } from "lucide-react";
import { inputClass } from "@/components/owner/catalogue/ui";
import { TIER_NAME, TierPill } from "@/components/owner/freelancers/TierPill";
import KpiCard from "@/components/owner/KpiCard";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import type { FreelancerTier, ManagedFreelancer } from "@/lib/types/freelancerAdmin";
import { useApi } from "@/lib/useApi";

const TIERS: FreelancerTier[] = ["applicant", "probation", "approved", "preferred", "suspended", "blacklisted"];
const WORKING: FreelancerTier[] = ["probation", "approved", "preferred"];

const linkClass =
  "font-semibold text-burgundy underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy";

// /owner/freelancers
export default function FreelancersPage() {
  const list = useApi<ManagedFreelancer[]>("/owner/freelancers/");
  const [tier, setTier] = useState<FreelancerTier | "all" | "working">("all");
  const [search, setSearch] = useState("");

  if (list.state.status === "loading") return <PageLoading label="Loading freelancers" />;
  if (list.state.status === "error") return <PageError error={list.state.error} onRetry={list.retry} />;
  const all = list.state.data;

  const term = search.trim().toLowerCase();
  const visible = all
    .filter((f) => (tier === "all" ? true : tier === "working" ? WORKING.includes(f.tier) : f.tier === tier))
    .filter((f) => !term || [f.name, f.username, f.email, f.location].some((x) => x.toLowerCase().includes(term)));
  const count = (t: FreelancerTier) => all.filter((f) => f.tier === t).length;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-burgundy">Freelancers</h1>
          <p className="text-muted">Approve, promote, suspend, blacklist and reinstate outside crew.</p>
        </div>
        <Link href="/owner/freelancers/blacklisted" className={linkClass}>See blacklisted freelancers</Link>
      </div>

      <section aria-label="Freelancer summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Can take work" value={`${all.filter((f) => WORKING.includes(f.tier)).length}`} note="Probation, approved or preferred" />
        <KpiCard label="Waiting for approval" value={`${count("applicant")}`} note="Applicants" />
        <KpiCard label="Suspended" value={`${count("suspended")}`} note="Paused for now" />
        <KpiCard label="Blacklisted" value={`${count("blacklisted")}`} note="Barred from work" />
      </section>

      <div className="rounded-lg border border-line bg-white">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <label className="relative min-w-56 flex-1">
            <span className="sr-only">Search freelancers</span>
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, username, email or location"
              className={`${inputClass} pl-9`}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="font-semibold">Tier</span>
            <select value={tier} onChange={(e) => setTier(e.target.value as typeof tier)} className={`${inputClass} w-auto`}>
              <option value="all">Any</option>
              <option value="working">Can take work</option>
              {TIERS.map((t) => <option key={t} value={t}>{TIER_NAME[t]} ({count(t)})</option>)}
            </select>
          </label>
        </div>

        <p className="sr-only" role="status">{visible.length} freelancers shown</p>
        {visible.length === 0 ? (
          <div className="p-5"><EmptyNote>No freelancers match your filters.</EmptyNote></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-sm">
              <caption className="sr-only">Freelancers</caption>
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  <th scope="col" className="px-5 py-3 font-semibold">Name</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Tier</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Day rate</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Jobs done</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Rating</th>
                  <th scope="col" className="px-5 py-3"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((f) => (
                  <tr key={f.id} className="border-b border-line last:border-0 hover:bg-ivory/60">
                    <td className="px-5 py-3">
                      <p className="font-semibold">{f.name}</p>
                      <p className="text-xs text-muted">@{f.username}{f.location && ` · ${f.location}`}</p>
                    </td>
                    <td className="px-3 py-3"><TierPill tier={f.tier} /></td>
                    <td className="px-3 py-3">{f.day_rate === null ? <span className="text-muted">Not set</span> : `LKR ${f.day_rate.toLocaleString("en-LK")}`}</td>
                    <td className="px-3 py-3">{f.jobs_done}</td>
                    <td className="px-3 py-3">
                      {f.rating === null ? (
                        <span className="text-muted">No ratings</span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Star size={14} className="text-gold" aria-hidden="true" /> {f.rating.toFixed(1)}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link href={`/owner/freelancers/${f.id}`} className={linkClass}>
                        Manage<span className="sr-only"> {f.name}</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
