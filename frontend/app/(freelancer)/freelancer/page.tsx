"use client";

import Link from "next/link";
import Card from "@/components/freelancer/Card";
import InvitationCard from "@/components/freelancer/InvitationCard";
import OpenRoles from "@/components/freelancer/OpenRoles";
import ProfileBadges, { TIER_LABEL } from "@/components/freelancer/ProfileBadges";
import { formatDate, formatLkr } from "@/components/freelancer/format";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import type { FreelancerDashboard, FreelancerTier } from "@/lib/types/dashboard";
import { useApi } from "@/lib/useApi";

const STATUS_LABEL = {
  confirmed: "Confirmed",
  awaiting_call_sheet: "Call sheet coming",
  completed: "Completed",
} as const;

const AVAILABILITY_LABEL = { available: "Available", unavailable: "Not available", booked: "Booked" } as const;

const APPLICATION_MESSAGE: Partial<Record<FreelancerTier, string>> = {
  applicant: "Thanks for applying. Our team is reviewing your profile and portfolio, and we will let you know once you are approved.",
  suspended: "Your account is suspended, so you cannot take new jobs for now. Please contact the studio for details.",
  blacklisted: "Your account is not able to take jobs. Please contact the studio if you think this is a mistake.",
};

export default function FreelancerDashboardPage() {
  const { state, retry } = useApi<FreelancerDashboard>("/freelancer/dashboard/");

  if (state.status === "loading") return <PageLoading />;
  if (state.status === "error") return <PageError error={state.error} onRetry={retry} />;

  const data = state.data;
  const header = (
    <div>
      <h1 className="font-display text-3xl text-burgundy">Welcome back, {data.user.name}</h1>
      <div className="mt-3">
        <ProfileBadges profile={data.profile} />
      </div>
    </div>
  );

  // Not yet approved (or suspended): show only where the application stands.
  if (data.invitations === undefined) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        {header}
        <Card title="Your application">
          <p className="font-semibold">Status: {TIER_LABEL[data.application_status]}</p>
          <p className="mt-2 text-muted">{APPLICATION_MESSAGE[data.application_status]}</p>
        </Card>
      </div>
    );
  }

  const { profile, invitations, open_roles, assignments, earnings, rating_breakdown, availability } = data;
  const maxEarning = Math.max(...earnings.monthly.map((m) => m.amount), 1);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {header}

      <div className="grid gap-6 lg:grid-cols-2">
        {invitations.length > 0 ? (
          <InvitationCard invitation={invitations[0]} />
        ) : (
          <Card title="Invitations">
            <EmptyNote>You have no invitations right now. We will notify you when the studio invites you to a job.</EmptyNote>
          </Card>
        )}
        <OpenRoles roles={open_roles} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="My assignments">
          {assignments.length === 0 ? (
            <EmptyNote>No upcoming or recent assignments.</EmptyNote>
          ) : (
            <ul className="divide-y divide-line">
              {assignments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="font-semibold">{a.project_title}</p>
                    <p className="text-sm text-muted">
                      {a.role_title}, {formatDate(a.from_time)}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-sm ${
                      a.display_status === "completed"
                        ? "border border-line bg-white text-muted"
                        : "bg-peach font-semibold text-charcoal"
                    }`}
                  >
                    {STATUS_LABEL[a.display_status]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Earnings">
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-muted">This month</dt>
              <dd className="font-display text-lg">{formatLkr(earnings.this_month)}</dd>
            </div>
            <div>
              <dt className="text-muted">Pending payout</dt>
              <dd className="font-display text-lg">{formatLkr(earnings.pending_payout)}</dd>
            </div>
            <div>
              <dt className="text-muted">Paid this year</dt>
              <dd className="font-display text-lg">{formatLkr(earnings.paid_this_year)}</dd>
            </div>
          </dl>
          <ul className="mt-5 flex h-32 items-end gap-3" aria-label="Earnings over the last six months">
            {earnings.monthly.map((m) => (
              <li key={`${m.year}-${m.month}`} className="flex h-full flex-1 flex-col justify-end text-center text-xs text-muted">
                <div
                  className="w-full rounded-t-md bg-burgundy"
                  style={{ height: `${(m.amount / maxEarning) * 100}%` }}
                  title={`${m.month} ${m.year}: ${formatLkr(m.amount)}`}
                />
                <span className="mt-1">{m.month}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="My rating">
          {profile.rating === null ? (
            <EmptyNote>You will see your rating here after your first rated job.</EmptyNote>
          ) : (
            <>
              <p className="font-display text-4xl text-charcoal">
                {profile.rating.toFixed(1)}{" "}
                <span className="text-base text-muted">
                  out of 5 from {profile.rating_count} rating{profile.rating_count === 1 ? "" : "s"}
                </span>
              </p>
              <ul className="mt-4 space-y-3">
                {rating_breakdown.map((r) => (
                  <li key={r.criterion}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span>{r.label}</span>
                      <span className="font-semibold">{r.score.toFixed(1)}</span>
                    </div>
                    <div className="h-3 overflow-hidden rounded-full border border-line bg-ivory" role="presentation">
                      <div className="h-full rounded-full bg-burgundy" style={{ width: `${(r.score / 5) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card
          title="Availability this week"
          action={<Link href="/freelancer/availability" className="text-sm font-semibold text-burgundy underline-offset-2 hover:underline">Change</Link>}
        >
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {availability.map((d) => (
              <li
                key={d.date}
                className={`rounded-md border px-3 py-2 text-sm ${
                  d.available ? "border-burgundy bg-peach text-charcoal" : "border-line bg-white text-muted"
                }`}
              >
                <p className="font-semibold">{d.label}</p>
                <p>{AVAILABILITY_LABEL[d.status]}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
