"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, UserCheck } from "lucide-react";
import { secondaryButton } from "@/components/owner/catalogue/ui";
import { formatDay } from "@/components/owner/enquiries/format";
import ReinstateForm from "@/components/owner/freelancers/ReinstateForm";
import Modal from "@/components/shared/Modal";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import type { ManagedFreelancer } from "@/lib/types/freelancerAdmin";
import { useApi } from "@/lib/useApi";

const linkClass =
  "font-semibold text-burgundy underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy";

// /owner/freelancers/blacklisted
export default function BlacklistedPage() {
  const list = useApi<ManagedFreelancer[]>("/owner/freelancers/?tier=blacklisted");
  const [reinstating, setReinstating] = useState<ManagedFreelancer | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (list.state.status === "loading") return <PageLoading label="Loading blacklisted freelancers" />;
  if (list.state.status === "error") return <PageError error={list.state.error} onRetry={list.retry} />;
  const all = list.state.data;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/owner/freelancers" className={`inline-flex items-center gap-1.5 text-sm ${linkClass}`}>
        <ArrowLeft size={16} aria-hidden="true" /> All freelancers
      </Link>
      <div>
        <h1 className="font-display text-3xl text-burgundy">Blacklisted freelancers</h1>
        <p className="text-muted">
          They cannot apply for jobs, accept invitations or be booked. They can still sign in to see their past work.
        </p>
      </div>

      <div aria-live="polite">
        {notice && <p className="rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm">{notice}</p>}
      </div>

      {all.length === 0 ? (
        <EmptyNote>No one is blacklisted.</EmptyNote>
      ) : (
        <ul className="space-y-4">
          {all.map((f) => (
            <li key={f.id} className="rounded-lg border border-line border-l-4 border-l-burgundy bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl text-burgundy">
                    <Link href={`/owner/freelancers/${f.id}`} className="underline-offset-2 hover:underline">{f.name}</Link>
                  </h2>
                  <p className="text-sm text-muted">
                    @{f.username} · {f.email}
                    {f.block && ` · blacklisted ${formatDay(f.block.at)}${f.block.by ? ` by ${f.block.by}` : ""}`}
                  </p>
                </div>
                <button type="button" className={secondaryButton} onClick={() => setReinstating(f)}>
                  <UserCheck size={16} aria-hidden="true" /> Reinstate<span className="sr-only"> {f.name}</span>
                </button>
              </div>
              <p className="mt-3 whitespace-pre-line text-sm">
                <span className="font-semibold">Reason: </span>
                {f.block?.reason || "No reason was recorded."}
              </p>
            </li>
          ))}
        </ul>
      )}

      <Modal open={reinstating !== null} onClose={() => setReinstating(null)} title={`Reinstate ${reinstating?.name ?? ""}?`}>
        {reinstating && (
          <ReinstateForm
            freelancer={reinstating}
            onCancel={() => setReinstating(null)}
            onDone={(saved) => {
              list.setData((rows) => rows.filter((r) => r.id !== saved.id));
              setReinstating(null);
              setNotice(`${saved.name} is reinstated as ${saved.tier}. They have been told by notification.`);
            }}
          />
        )}
      </Modal>
    </div>
  );
}
