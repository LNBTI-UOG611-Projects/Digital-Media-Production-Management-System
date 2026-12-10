"use client";

import { useState } from "react";
import { Badge, Button, Card, EmptyState, Modal, Notice, PageHeader, StatusBadge, dayKey, fmtDay, fmtTime } from "@/components/portal/ui";
import { ErrorText, Loaded, useApi } from "@/components/portal/useApi";
import { ApiError } from "@/lib/api";
import { checkIn, getCallSheet, getSchedule, todayISO, type CallSheet, type ScheduleItem } from "@/lib/employee";

const EARLY_MS = 2 * 60 * 60 * 1000; // the API opens check-in 2 hours before the start

export default function SchedulePage() {
  const [showPast, setShowPast] = useState(false);
  // loadedAt: when the data arrived, used to decide whether check-in is open (no clock reads during render)
  const state = useApi(async () => ({ ...(await getSchedule(todayISO(showPast ? -30 : 0), todayISO(30))), loadedAt: Date.now() }), [showPast]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const [sheet, setSheet] = useState<{ loading: boolean; data?: CallSheet; error?: string } | null>(null);

  async function doCheckIn(s: ScheduleItem) {
    setBusy(s.id);
    setError("");
    try {
      const res = await checkIn(s.id);
      state.setData((d) => d && { ...d, results: d.results.map((x) => (x.id === s.id ? { ...x, checked_in: true, status: "in_progress" } : x)) });
      setNotice(`Checked in for ${s.project_title}${res.late ? " (after the start time)" : ""}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Check-in failed.");
    } finally {
      setBusy(null);
    }
  }

  async function openSheet(id: number) {
    setSheet({ loading: true });
    try {
      setSheet({ loading: false, data: await getCallSheet(id) });
    } catch (err) {
      setSheet({ loading: false, error: err instanceof Error ? err.message : "Could not load the call sheet." });
    }
  }

  return (
    <>
      <PageHeader
        title="My schedule"
        subtitle="Your shoots, studio sessions and edit days for the next 30 days."
        action={
          <label className="flex items-center gap-2 text-sm text-charcoal">
            <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} className="h-4 w-4 accent-burgundy" />
            Include the last 30 days
          </label>
        }
      />
      {notice && <Notice onDismiss={() => setNotice("")}>{notice}</Notice>}
      {error && <div className="mb-5"><ErrorText>{error}</ErrorText></div>}

      <Loaded state={state}>
        {({ results, loadedAt: now }) => {
          if (results.length === 0) return <EmptyState>Nothing scheduled in this period.</EmptyState>;
          const today = todayISO();
          const days = [...new Set(results.map((s) => dayKey(s.from_time)))];
          return (
            <div className="space-y-6">
              {days.map((day) => (
                <section key={day}>
                  <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted">
                    {fmtDay(day)} {day === today && <Badge tone="info">Today</Badge>}
                  </h2>
                  <ul className="space-y-3">
                    {results
                      .filter((s) => dayKey(s.from_time) === day)
                      .map((s) => {
                        const start = Date.parse(s.from_time);
                        const canCheckIn = !s.checked_in && now >= start - EARLY_MS && now <= Date.parse(s.to_time);
                        return (
                          <li key={s.id}>
                            <Card className="flex flex-wrap items-center gap-4">
                              <div className="w-24 shrink-0 text-center">
                                <p className="font-display text-xl font-bold text-burgundy">{fmtTime(s.from_time)}</p>
                                <p className="text-xs text-muted">to {fmtTime(s.to_time)}</p>
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="font-semibold text-charcoal">{s.project_title}</p>
                                <p className="text-sm text-muted">{s.role_type}</p>
                                {s.call_sheets[0] && (
                                  <p className="mt-1 text-xs font-semibold text-wine">
                                    Call time {fmtDay(s.call_sheets[0].call_time)} {fmtTime(s.call_sheets[0].call_time)}
                                  </p>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge status={s.status} />
                                {s.call_sheets.map((c) => (
                                  <Button key={c.id} variant="secondary" onClick={() => openSheet(c.id)}>
                                    Call sheet
                                  </Button>
                                ))}
                                {s.checked_in ? (
                                  <Badge tone="good">✓ Checked in</Badge>
                                ) : (
                                  canCheckIn && (
                                    <Button disabled={busy === s.id} onClick={() => doCheckIn(s)}>
                                      {busy === s.id ? "Checking in…" : "Check in"}
                                    </Button>
                                  )
                                )}
                              </div>
                            </Card>
                          </li>
                        );
                      })}
                  </ul>
                </section>
              ))}
            </div>
          );
        }}
      </Loaded>

      <Modal open={!!sheet} onClose={() => setSheet(null)} title="Call sheet">
        {sheet?.loading && <p className="text-sm text-muted">Loading…</p>}
        {sheet?.error && <ErrorText>{sheet.error}</ErrorText>}
        {sheet?.data && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-[7rem_1fr] gap-y-1">
              <dt className="text-muted">Project</dt>
              <dd>{sheet.data.project_title}</dd>
              <dt className="text-muted">Call time</dt>
              <dd className="font-semibold text-burgundy">
                {fmtDay(sheet.data.call_time)} {fmtTime(sheet.data.call_time)}
              </dd>
            </dl>
            <div>
              <h3 className="mb-2 font-semibold">Crew</h3>
              {sheet.data.crew.length === 0 ? (
                <p className="text-muted">No crew listed.</p>
              ) : (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {sheet.data.crew.map((c) => (
                    <li key={c.name + c.from_time} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                      <span>
                        {c.name} <span className="text-muted">· {c.role_type}</span>
                      </span>
                      {c.phone && (
                        <a href={`tel:${c.phone.replace(/\s/g, "")}`} className="text-burgundy hover:underline">{c.phone}</a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {sheet.data.notes && <p className="whitespace-pre-wrap rounded-lg bg-ivory p-3 text-charcoal">{sheet.data.notes}</p>}
          </div>
        )}
      </Modal>
    </>
  );
}
