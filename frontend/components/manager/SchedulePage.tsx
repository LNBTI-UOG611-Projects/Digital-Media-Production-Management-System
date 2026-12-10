"use client";

import Link from "next/link";
import { useState } from "react";
import { ScheduleGrid } from "@/components/manager/ScheduleGrid";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { Card } from "@/components/ui/Card";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { fmtRange, titleCase } from "@/lib/format";
import type { ScheduleRow } from "@/lib/manager";
import { useApi } from "@/lib/useApiClient";

type Data = {
  week: { label: string; start: string };
  days: string[];
  schedule: ScheduleRow[];
  assignments: { project: string; project_id: number; role: string; person: string; from_time: string; to_time: string; status: string }[];
  bookings: { kind: string; what: string; project: string; project_id: number; from_time: string; to_time: string; status: string }[];
};

function dateForWeek(weeks: number) {
  const d = new Date();
  d.setDate(d.getDate() + weeks * 7);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function SchedulePage() {
  const [offset, setOffset] = useState(0);
  const [date, setDate] = useState<string | undefined>(undefined);
  const { data, error, loading, reload } = useApi<Data>(`/manager/schedule/${date ? `?date=${date}` : ""}`);
  const go = (next: number) => { setOffset(next); setDate(next === 0 ? undefined : dateForWeek(next)); };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <PageHead
        title="Schedule"
        subtitle={data ? `Week of ${data.week.label}` : "Loading…"}
        actions={
          <>
            <div className="flex gap-1" role="group" aria-label="Change week">
              <Btn variant="outline" onClick={() => go(offset - 1)} aria-label="Previous week">←</Btn>
              <Btn variant="outline" onClick={() => go(0)} disabled={offset === 0}>This week</Btn>
              <Btn variant="outline" onClick={() => go(offset + 1)} aria-label="Next week">→</Btn>
            </div>
            <Link href="/manager/projects" className="rounded-lg bg-burgundy px-4 py-2 text-sm font-semibold text-white hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach focus-visible:ring-offset-2">Assign crew</Link>
          </>
        }
      />
      {error && <ErrorBox message={error} onRetry={reload} />}
      {!data && loading && <Loading />}
      {data && (
        <div className={`space-y-5 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <Card title="Who is working"><ScheduleGrid days={data.days} rows={data.schedule} /></Card>
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Jobs this week">
              {data.assignments.length === 0 && <Empty>No jobs this week.</Empty>}
              <ul className="divide-y divide-line">
                {data.assignments.map((a, i) => (
                  <li key={i} className="py-2 text-sm">
                    <p><span className="font-semibold text-charcoal">{a.person}</span> · {a.role}</p>
                    <p className="text-xs text-muted"><Link href={`/manager/projects/${a.project_id}`} className="text-burgundy hover:underline">{a.project}</Link> · {fmtRange(a.from_time, a.to_time)} · <Badge tone={statusTone(a.status)}>{titleCase(a.status)}</Badge></p>
                  </li>
                ))}
              </ul>
            </Card>
            <Card title="Equipment and studio bookings">
              {data.bookings.length === 0 && <Empty>Nothing booked this week.</Empty>}
              <ul className="divide-y divide-line">
                {data.bookings.map((b, i) => (
                  <li key={i} className="py-2 text-sm">
                    <p><span className="font-semibold text-charcoal">{titleCase(b.what)}</span> <Badge tone="neutral">{b.kind}</Badge></p>
                    <p className="text-xs text-muted"><Link href={`/manager/projects/${b.project_id}`} className="text-burgundy hover:underline">{b.project}</Link> · {fmtRange(b.from_time, b.to_time)}</p>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
