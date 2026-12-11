import Link from "next/link";
import Card from "@/components/freelancer/Card";
import { formatLkr, roleSummary } from "@/components/freelancer/format";
import type { OpenRole } from "@/lib/types/dashboard";

const linkClass =
  "rounded-md bg-burgundy px-4 py-2.5 font-semibold text-white hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach focus-visible:ring-offset-2";

/** A short list on the dashboard. Applying happens on the job board. */
export default function OpenRoles({ roles }: { roles: OpenRole[] }) {
  return (
    <Card
      title="Open roles for you"
      action={<Link href="/freelancer/jobs" className="text-sm font-semibold text-burgundy underline-offset-2 hover:underline">See the job board</Link>}
    >
      {roles.length === 0 && <p className="text-sm text-muted">No open roles match your skills right now.</p>}
      <ul className="divide-y divide-line">
        {roles.map((r) => (
          <li key={r.open_role_id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div>
              <p className="font-semibold">{r.role_title}</p>
              <p className="text-sm text-muted">{roleSummary(r)}</p>
              <p className="text-sm">{formatLkr(r.rate)} per day</p>
            </div>
            <Link href={`/freelancer/jobs#job-${r.open_role_id}`} className={linkClass}>
              View and apply<span className="sr-only"> for {r.role_title}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted">Client details stay hidden until you are booked.</p>
    </Card>
  );
}
