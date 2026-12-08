"use client";

import { Card, CardTitle, EmptyState, PageHeader, StatCard, fmtDate, label } from "@/components/portal/ui";
import { Loaded, useApi } from "@/components/portal/useApi";
import { getRatingSummary } from "@/lib/employee";

function Stars({ value }: { value: number }) {
  const n = Math.round(value);
  return (
    <span className="text-gold" aria-label={`${value.toFixed(1)} out of 5 stars`}>
      {"★".repeat(n)}
      <span className="text-line">{"★".repeat(5 - n)}</span>
    </span>
  );
}

const fixed = (v: number | null, digits = 1) => (v === null ? "–" : Number(v).toFixed(digits));

export default function FeedbackPage() {
  const state = useApi(getRatingSummary);
  return (
    <>
      <PageHeader title="Feedback" subtitle="Ratings and comments from clients, managers and colleagues on your work. Rater names are kept private." />
      <Loaded state={state}>
        {(s) =>
          s.rating_count === 0 && s.composite_score === null ? (
            <EmptyState>No ratings yet. They appear here after your projects are reviewed.</EmptyState>
          ) : (
            <>
              <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatCard label="Performance score" value={`${fixed(s.composite_score)} / 5`} hint="70% ratings, 30% delivery metrics" />
                <StatCard label="Average rating" value={s.average_rating ? `${fixed(s.average_rating)} ★` : "–"} hint={`${s.rating_count} rating${s.rating_count === 1 ? "" : "s"}`} />
                <StatCard label="On-time delivery" value={s.performance.on_time_rate === null ? "–" : `${fixed(s.performance.on_time_rate, 0)}%`} />
                <StatCard label="Revisions per job" value={fixed(s.performance.revision_rate)} hint="Average rounds. Lower is better" />
              </div>

              <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
                <div className="space-y-6">
                  <Card>
                    <CardTitle>By who rated you</CardTitle>
                    {Object.keys(s.by_rater_type).length === 0 ? (
                      <p className="text-sm text-muted">No ratings yet.</p>
                    ) : (
                      <ul className="space-y-2 text-sm">
                        {Object.entries(s.by_rater_type).map(([type, r]) => (
                          <li key={type} className="flex items-center justify-between gap-2">
                            <span>
                              {label(type)} <span className="text-muted">({r.count})</span>
                            </span>
                            {r.average !== null && <Stars value={Number(r.average)} />}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                  {Object.keys(s.criteria).length > 0 && (
                    <Card>
                      <CardTitle>By skill</CardTitle>
                      <ul className="space-y-2 text-sm">
                        {Object.entries(s.criteria).map(([criterion, avg]) => (
                          <li key={criterion}>
                            <div className="flex justify-between gap-2">
                              <span>{label(criterion)}</span>
                              <span className="text-muted">{fixed(avg)}</span>
                            </div>
                            <div className="mt-1 h-1.5 rounded-full bg-line/60">
                              <div className="h-1.5 rounded-full bg-gold" style={{ width: `${((avg ?? 0) / 5) * 100}%` }} />
                            </div>
                          </li>
                        ))}
                      </ul>
                    </Card>
                  )}
                </div>

                <Card>
                  <CardTitle>Recent comments</CardTitle>
                  {s.recent_feedback.length === 0 ? (
                    <EmptyState>No written comments yet.</EmptyState>
                  ) : (
                    <ul className="space-y-4">
                      {s.recent_feedback.map((f) => (
                        <li key={f.created_at + f.comment} className="rounded-xl border border-line p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-semibold text-charcoal">{label(f.rater_type)}</p>
                            <Stars value={Number(f.overall)} />
                          </div>
                          <p className="mt-2 text-sm text-charcoal">“{f.comment}”</p>
                          <p className="mt-2 text-xs text-muted">
                            {f.project_title} · {fmtDate(f.created_at)}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </>
          )
        }
      </Loaded>
    </>
  );
}
