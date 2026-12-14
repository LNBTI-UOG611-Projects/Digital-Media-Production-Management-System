"use client";

import Link from "next/link";
import { useState } from "react";
import { Award, BadgeCheck, Briefcase, Mail, MapPin, Pencil, Phone, Star, TriangleAlert, Wallet } from "lucide-react";
import Card from "@/components/freelancer/Card";
import ProfileForm from "@/components/freelancer/ProfileForm";
import ProfilePhoto from "@/components/freelancer/ProfilePhoto";
import { TIER_LABEL } from "@/components/freelancer/ProfileBadges";
import { formatDate, formatLkr } from "@/components/freelancer/format";
import Modal from "@/components/shared/Modal";
import { PageError, PageLoading } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import type { MyProfile } from "@/lib/types/portfolio";
import { useApi } from "@/lib/useApi";

const LICENCE_STYLE = {
  valid: "text-charcoal",
  expiring: "font-semibold text-burgundy",
  expired: "font-semibold text-burgundy",
} as const;

export default function MyProfilePage() {
  const { state, retry, setData } = useApi<MyProfile>("/freelancer/profile/");
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);

  if (state.status === "loading") return <PageLoading label="Loading your profile" />;
  if (state.status === "error") return <PageError error={state.error} onRetry={retry} />;
  const p = state.data;

  const licenceAlerts = p.licences.filter((l) => l.status !== "valid");

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-center gap-5 rounded-lg border border-line bg-white p-6">
        <ProfilePhoto
          name={p.name}
          photoUrl={p.photo_url}
          canEdit={p.can_edit}
          onChange={(photo_url) => setData((d) => ({ ...d, photo_url }))}
        />
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-3xl text-burgundy">{p.name}</h1>
          <p className="text-muted">@{p.username} · with Lova since {formatDate(p.member_since, true)}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className="rounded-full bg-burgundy px-3 py-1 text-sm font-semibold text-ivory">{TIER_LABEL[p.tier]}</span>
            {p.rating !== null && (
              <span className="inline-flex items-center gap-1 rounded-full bg-ivory px-3 py-1 text-sm">
                <Star size={14} className="fill-gold text-gold" aria-hidden="true" />
                {p.rating.toFixed(1)} <span className="text-muted">from {p.rating_count} rating{p.rating_count === 1 ? "" : "s"}</span>
              </span>
            )}
          </div>
        </div>
        {p.can_edit && (
          <Button
            className="inline-flex items-center gap-2"
            onClick={() => {
              setSaved(false);
              setEditing(true);
            }}
          >
            <Pencil size={16} aria-hidden="true" /> Edit profile
          </Button>
        )}
      </header>

      <p aria-live="polite" className={saved ? "rounded-md border border-line border-l-4 border-l-gold bg-white p-3 text-sm" : "sr-only"}>
        {saved && "Your profile has been saved."}
      </p>

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit your profile" size="narrow">
        {editing && (
          <ProfileForm
            profile={p}
            onCancel={() => setEditing(false)}
            onSaved={(next) => {
              setData(() => next);
              setEditing(false);
              setSaved(true);
            }}
          />
        )}
      </Modal>

      {licenceAlerts.length > 0 && (
        <div role="note" className="flex gap-3 rounded-lg border border-line border-l-4 border-l-burgundy bg-white p-4">
          <TriangleAlert size={20} className="mt-0.5 shrink-0 text-burgundy" aria-hidden="true" />
          <p>
            {licenceAlerts.map((l) => `${l.name} ${l.status === "expired" ? "has expired" : `expires on ${formatDate(l.expiry_date, true)}`}`).join(". ")}.
            Send the studio your renewed licence so you can keep taking these jobs.
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Work details">
          <dl className="space-y-3 text-sm">
            <div className="flex items-center gap-3">
              <dt><Wallet size={18} className="text-muted" aria-hidden="true" /><span className="sr-only">Day rate</span></dt>
              <dd>{p.day_rate !== null ? <><span className="font-semibold">{formatLkr(p.day_rate)}</span> a day</> : "Day rate not set"}</dd>
            </div>
            <div className="flex items-center gap-3">
              <dt><MapPin size={18} className="text-muted" aria-hidden="true" /><span className="sr-only">Location</span></dt>
              <dd>{p.location || "Location not set"}</dd>
            </div>
            <div className="flex items-center gap-3">
              <dt><Briefcase size={18} className="text-muted" aria-hidden="true" /><span className="sr-only">Jobs completed</span></dt>
              <dd>{p.jobs_completed} job{p.jobs_completed === 1 ? "" : "s"} completed with Lova</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-muted">The studio sets your tier, day rate and skills. Ask your manager to change them.</p>
        </Card>

        <Card title="Contact">
          <dl className="space-y-3 text-sm">
            <div className="flex items-center gap-3">
              <dt><Mail size={18} className="text-muted" aria-hidden="true" /><span className="sr-only">Email</span></dt>
              <dd className="min-w-0 break-all">{p.email}</dd>
            </div>
            <div className="flex items-center gap-3">
              <dt><Phone size={18} className="text-muted" aria-hidden="true" /><span className="sr-only">Phone</span></dt>
              <dd>{p.phone || <span className="text-muted">No phone number</span>}</dd>
            </div>
          </dl>
        </Card>

        <Card title="Portfolio" action={<Link href="/freelancer/portfolio" className="text-sm font-semibold text-burgundy underline-offset-2 hover:underline">Manage</Link>}>
          <p className="font-display text-4xl">{p.portfolio.total}</p>
          <p className="text-sm text-muted">pieces of work</p>
          <ul className="mt-3 space-y-1 text-sm">
            <li>{p.portfolio.verified} verified by the studio</li>
            <li>{p.portfolio.unverified} waiting for review</li>
            {p.portfolio.doubtful > 0 && <li className="text-burgundy">{p.portfolio.doubtful} could not be verified</li>}
          </ul>
        </Card>

        <Card title="Skills" className="lg:col-span-2">
          {p.skills.length === 0 ? (
            <p className="text-sm text-muted">No skills recorded yet. The studio adds them after reviewing your work.</p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {p.skills.map((s) => (
                <li
                  key={s.name}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${
                    s.verified ? "border-burgundy bg-peach/50" : "border-line bg-white text-muted"
                  }`}
                >
                  {s.verified && <BadgeCheck size={15} className="text-burgundy" aria-hidden="true" />}
                  {s.name}
                  <span className="text-xs">level {s.level}{s.verified ? "" : ", not verified"}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Licences">
          {p.licences.length === 0 ? (
            <p className="text-sm text-muted">No licences on record.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {p.licences.map((l) => (
                <li key={l.id} className="flex items-start gap-2">
                  <Award size={16} className="mt-0.5 shrink-0 text-gold" aria-hidden="true" />
                  <span>
                    <span className="font-semibold">{l.name}</span>
                    <span className={`block ${LICENCE_STYLE[l.status]}`}>
                      {l.expiry_date ? `${l.status === "expired" ? "Expired" : "Valid until"} ${formatDate(l.expiry_date, true)}` : "No expiry date"}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="How you are rated" className="lg:col-span-3">
          {p.rating_breakdown.length === 0 ? (
            <p className="text-sm text-muted">No ratings yet. They appear here after your first completed job.</p>
          ) : (
            <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
              {p.rating_breakdown.map((r) => (
                <li key={r.criterion}>
                  <div className="flex justify-between text-sm">
                    <span>{r.label}</span>
                    <span className="font-semibold">{r.score.toFixed(1)} / 5</span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-ivory" aria-hidden="true">
                    <div className="h-2 rounded-full bg-gold" style={{ width: `${(r.score / 5) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
