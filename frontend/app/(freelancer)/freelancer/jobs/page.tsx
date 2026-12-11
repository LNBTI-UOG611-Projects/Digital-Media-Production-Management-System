"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import Card from "@/components/freelancer/Card";
import ApplyForm from "@/components/freelancer/jobs/ApplyForm";
import JobCard from "@/components/freelancer/jobs/JobCard";
import { inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import Modal from "@/components/shared/Modal";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPost } from "@/lib/api";
import type { Job, JobBoard, MyApplication } from "@/lib/types/jobs";
import { useApi } from "@/lib/useApi";
import { useNow } from "@/lib/useNow";

type Show = "all" | "open" | "applied";
type Sort = "soonest" | "rate" | "closing";

/** The job to open from a link such as /freelancer/jobs#job-12 (the dashboard links here). */
function jobFromHash(): number | null {
  if (typeof window === "undefined") return null;
  const m = window.location.hash.match(/^#job-(\d+)$/);
  return m ? Number(m[1]) : null;
}

const time = (iso: string | null) => (iso ? new Date(iso).getTime() : Number.MAX_SAFE_INTEGER);

export default function JobBoardPage() {
  const { state, retry, setData } = useApi<JobBoard>("/freelancer/jobs/");
  const now = useNow();
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<Sort>("soonest");
  const [search, setSearch] = useState("");
  const [applying, setApplying] = useState<Job | null>(null);
  const [withdrawing, setWithdrawing] = useState<Job | null>(null);
  const [highlight] = useState(jobFromHash);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Scroll to the job the dashboard linked to, once the board has loaded.
  const ready = state.status === "ready";
  useEffect(() => {
    if (ready && highlight) document.getElementById(`job-${highlight}`)?.scrollIntoView({ block: "center" });
  }, [ready, highlight]);

  if (state.status === "loading") return <PageLoading label="Loading the job board" />;
  if (state.status === "error") return <PageError error={state.error} onRetry={retry} />;
  const board = state.data;

  const header = (
    <div>
      <h1 className="font-display text-3xl text-burgundy">Job board</h1>
      <p className="text-muted">Photo and video roles on Lova productions. Client details stay private until you are booked.</p>
    </div>
  );

  if (!board.can_apply) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        {header}
        <Card title="Not open to you yet">
          <p className="text-muted">{board.message}</p>
        </Card>
      </div>
    );
  }

  const term = search.trim().toLowerCase();
  const applied = board.jobs.filter((j) => j.application);
  const visible = board.jobs
    .filter((j) => (show === "all" ? true : show === "applied" ? !!j.application : !j.application))
    .filter((j) => !term || [j.role_title, j.project_type ?? "", j.requirements].some((x) => x.toLowerCase().includes(term)))
    .sort((a, b) =>
      sort === "rate" ? b.rate - a.rate : sort === "closing" ? time(a.deadline) - time(b.deadline) : time(a.shoot_date) - time(b.shoot_date),
    );

  function replaceJob(updated: Job) {
    setData((b) => ({ ...b, jobs: b.jobs.map((j) => (j.open_role_id === updated.open_role_id ? { ...j, ...updated } : j)) }));
  }

  async function withdraw() {
    const job = withdrawing;
    if (!job?.application) return;
    setBusy(true);
    setNotice(null);
    try {
      await apiPost<MyApplication>(`/freelancer/applications/${job.application.id}/withdraw/`, {});
      if (job.closed) setData((b) => ({ ...b, jobs: b.jobs.filter((j) => j.open_role_id !== job.open_role_id) }));
      else replaceJob({ ...job, application: null });
      setNotice({ tone: "ok", text: `You withdrew your application for ${job.role_title}.` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof ApiError ? err.message : "Something went wrong. Please try again." });
    } finally {
      setBusy(false);
      setWithdrawing(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {header}

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-white p-4">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">Search jobs</span>
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Role, type of shoot or requirement"
            className={`${inputClass} pl-9`}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="font-semibold">Show</span>
          <select value={show} onChange={(e) => setShow(e.target.value as Show)} className={`${inputClass} w-auto`}>
            <option value="all">All jobs ({board.jobs.length})</option>
            <option value="open">Not applied yet ({board.jobs.length - applied.length})</option>
            <option value="applied">My applications ({applied.length})</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="font-semibold">Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={`${inputClass} w-auto`}>
            <option value="soonest">Soonest shoot</option>
            <option value="rate">Highest rate</option>
            <option value="closing">Closing soonest</option>
          </select>
        </label>
      </div>

      <div aria-live="polite">
        {notice && (
          <p className={`rounded-md border border-line border-l-4 bg-white p-3 text-sm ${notice.tone === "ok" ? "border-l-gold" : "border-l-burgundy font-semibold"}`}>
            {notice.text}
          </p>
        )}
      </div>

      <p className="sr-only" role="status">{visible.length} jobs shown</p>
      {visible.length === 0 ? (
        <EmptyNote>
          {board.jobs.length === 0
            ? "There are no open jobs right now. New roles appear here as soon as the studio posts them."
            : "No jobs match your filters."}
        </EmptyNote>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((j) => (
            <JobCard
              key={j.open_role_id}
              job={j}
              now={now}
              highlighted={j.open_role_id === highlight}
              onApply={() => {
                setNotice(null);
                setApplying(j);
              }}
              onWithdraw={() => setWithdrawing(j)}
            />
          ))}
        </ul>
      )}

      <Modal open={applying !== null} onClose={() => setApplying(null)} title={applying ? `Apply: ${applying.role_title}` : "Apply"}>
        {applying && (
          <ApplyForm
            job={applying}
            portfolio={board.portfolio}
            dayRate={board.day_rate}
            maxCited={board.max_cited ?? 5}
            onApplied={(job) => {
              replaceJob(job);
              setApplying(null);
              setNotice({ tone: "ok", text: `Application sent for ${job.role_title}. The studio will let you know.` });
            }}
            onCancel={() => setApplying(null)}
          />
        )}
      </Modal>

      <Modal open={withdrawing !== null} onClose={() => setWithdrawing(null)} title="Withdraw your application?" size="narrow">
        {withdrawing && (
          <>
            <p>
              The studio will no longer consider you for {withdrawing.role_title}.
              {!withdrawing.closed && " You can apply again while the job is open."}
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button type="button" className={secondaryButton} onClick={() => setWithdrawing(null)}>Keep it</button>
              <Button onClick={withdraw} disabled={busy}>{busy ? "Withdrawing…" : "Withdraw"}</Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
