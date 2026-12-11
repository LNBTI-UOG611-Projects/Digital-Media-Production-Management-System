import { CalendarDays, Clock, TriangleAlert, Wallet } from "lucide-react";
import { secondaryButton } from "@/components/owner/catalogue/ui";
import { Button } from "@/components/ui/Button";
import { formatLkr } from "@/components/freelancer/format";
import type { Job } from "@/lib/types/jobs";
import { APPLICATION_LABEL, closesIn, jobDates, rateRange } from "./format";

type Props = {
  job: Job;
  now: number;
  highlighted?: boolean;
  onApply: () => void;
  onWithdraw: () => void;
};

const WITHDRAWABLE = ["submitted", "shortlisted"];

export default function JobCard({ job, now, highlighted = false, onApply, onWithdraw }: Props) {
  const closing = closesIn(job.deadline, now);
  const app = job.application;
  const titleId = `job-${job.open_role_id}-title`;

  return (
    <li
      id={`job-${job.open_role_id}`}
      className={`flex flex-col rounded-lg border bg-white p-5 transition-shadow ${
        highlighted ? "border-burgundy shadow-md ring-2 ring-burgundy/20" : "border-line"
      }`}
      aria-labelledby={titleId}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="font-display text-xl text-burgundy">{job.role_title}</h2>
          <p className="text-sm text-muted">{job.project_type ?? "Lova production"}</p>
        </div>
        {app ? (
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            app.status === "offered" ? "bg-burgundy text-white" : app.status === "shortlisted" ? "bg-peach text-charcoal" : "border border-line bg-ivory text-charcoal"
          }`}>
            {APPLICATION_LABEL[app.status]}
          </span>
        ) : closing ? (
          <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            closing.soon ? "bg-burgundy/10 text-burgundy" : "bg-ivory text-muted"
          }`}>
            <Clock size={12} aria-hidden="true" /> {closing.text}
          </span>
        ) : null}
      </div>

      <dl className="mt-4 space-y-2 text-sm">
        <div className="flex items-center gap-2">
          <dt><CalendarDays size={16} className="text-muted" aria-hidden="true" /><span className="sr-only">Dates</span></dt>
          <dd>{jobDates(job)}</dd>
        </div>
        <div className="flex items-center gap-2">
          <dt><Wallet size={16} className="text-muted" aria-hidden="true" /><span className="sr-only">Day rate</span></dt>
          <dd className="font-semibold">{rateRange(job)} <span className="font-normal text-muted">per day</span></dd>
        </div>
      </dl>

      {job.requirements && <p className="mt-3 line-clamp-3 text-sm text-charcoal/90">{job.requirements}</p>}

      {job.clash && !app && (
        <p className="mt-3 flex items-start gap-2 rounded-md bg-ivory p-2 text-sm">
          <TriangleAlert size={16} className="mt-0.5 shrink-0 text-burgundy" aria-hidden="true" />
          You are already booked on some of these days.
        </p>
      )}

      {app && (
        <p className="mt-3 text-sm text-muted">
          You asked for {app.proposed_rate != null ? formatLkr(app.proposed_rate) : "the posted rate"} a day.
          {job.closed && " The role is closed to new applicants, but yours is still being considered."}
          {app.status === "offered" && " Check your notifications to reply."}
        </p>
      )}

      <div className="mt-auto flex flex-wrap gap-2 pt-4">
        {!app && (
          <Button onClick={onApply} disabled={job.clash} aria-describedby={titleId}>
            View and apply
          </Button>
        )}
        {app && WITHDRAWABLE.includes(app.status) && (
          <button type="button" className={secondaryButton} onClick={onWithdraw} aria-describedby={titleId}>
            Withdraw application
          </button>
        )}
      </div>
    </li>
  );
}
