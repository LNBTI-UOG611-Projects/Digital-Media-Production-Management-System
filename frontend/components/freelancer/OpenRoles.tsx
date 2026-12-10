"use client";

import { useState } from "react";
import {Button} from "@/components/ui/Button";
import Card from "@/components/freelancer/Card";
import { formatLkr, roleSummary } from "@/components/freelancer/format";
import type { OpenRole } from "@/lib/types/dashboard";

export default function OpenRoles({ roles }: { roles: OpenRole[] }) {
  const [requested, setRequested] = useState<number[]>([]);

  return (
    <Card title="Open roles for you">
      {roles.length === 0 && <p className="text-sm text-muted">No open roles match your skills right now.</p>}
      <ul className="divide-y divide-line">
        {roles.map((r) => {
          const done = requested.includes(r.open_role_id);
          return (
            <li key={r.open_role_id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div>
                <p className="font-semibold">{r.role_title}</p>
                <p className="text-sm text-muted">
                  {roleSummary(r)}
                </p>
                <p className="text-sm">{formatLkr(r.rate)} per day</p>
              </div>
              {done ? (
                <span className="text-sm font-semibold text-burgundy">Request sent</span>
              ) : (
                <Button onClick={() => setRequested((prev) => [...prev, r.open_role_id])}>Request job</Button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-4 text-sm text-muted">Client details stay hidden until your request is confirmed.</p>
    </Card>
  );
}
