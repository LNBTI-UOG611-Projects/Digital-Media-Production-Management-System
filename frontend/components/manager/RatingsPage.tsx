"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Btn } from "@/components/ui/Btn";
import { useConfirmedSubmit } from "@/components/ui/ConfirmSubmit";
import { Field, FormError, Select, Textarea } from "@/components/ui/Form";
import { Modal } from "@/components/ui/Modal";
import { PageHead } from "@/components/ui/PageHead";
import { Empty, ErrorBox, Loading } from "@/components/ui/State";
import { Tabs } from "@/components/ui/Tabs";
import { apiPost } from "@/lib/apiClient";
import { fmtDate, titleCase } from "@/lib/format";
import { useAction, useApi } from "@/lib/useApiClient";

type Person = { id: number; name: string; kind: string; composite: number | null; ratings: number; manager: number | null; client: number | null; peer: number | null; objective: number | null; recent: number[]; low: boolean };
type People = { results: Person[]; weights: Record<string, number> };
type Pending = { results: { assignment_id: number; person: string; kind: string; project: string; role: string; ended: string }[] };
const CRITERIA = ["quality", "punctuality", "communication", "professionalism"];

function RateModal({ item, onClose, onDone }: { item: Pending["results"][number]; onClose: () => void; onDone: () => void }) {
  const [overall, setOverall] = useState("4");
  const [comment, setComment] = useState("");
  const [stars, setStars] = useState<Record<string, string>>({});
  const act = useAction();
  const guard = useConfirmedSubmit();
  async function save() {
    const scores = Object.entries(stars).filter(([, v]) => v).map(([criterion, v]) => ({ criterion, stars: Number(v) }));
    if (await act.run(() => apiPost("/manager/ratings/", { assignment: item.assignment_id, overall, comment, scores }))) onDone();
  }
  return (
    <Modal title={`Rate ${item.person}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-sm text-muted">{item.project} · {item.role}</p>
        <FormError message={act.error} />
        <Field label="Overall (1 to 5)" htmlFor="overall"><Select id="overall" value={overall} onChange={(e) => setOverall(e.target.value)}>{[5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1].map((n) => (<option key={n} value={n}>{n}</option>))}</Select></Field>
        <fieldset><legend className="mb-1 text-sm font-semibold text-charcoal">Details (optional)</legend>
          <div className="grid grid-cols-2 gap-2">{CRITERIA.map((c) => (
            <div key={c}><label htmlFor={`c-${c}`} className="mb-0.5 block text-xs text-muted">{titleCase(c)}</label>
              <Select id={`c-${c}`} value={stars[c] ?? ""} onChange={(e) => setStars({ ...stars, [c]: e.target.value })}><option value="">Not rated</option>{[5, 4, 3, 2, 1].map((n) => (<option key={n} value={n}>{n} star{n > 1 ? "s" : ""}</option>))}</Select></div>
          ))}</div>
        </fieldset>
        <Field label={Number(overall) <= 2 ? "Comment (required for 2 stars or less)" : "Comment"} htmlFor="comment"><Textarea id="comment" rule="text" required={Number(overall) <= 2} value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn onClick={(e) => guard.request(e.currentTarget, {
          title: `Rate ${item.person} ${overall} out of 5?`,
          message: <p>A rating cannot be changed once saved. It counts towards their overall score.</p>,
          confirmLabel: "Save rating",
        }, save)} disabled={act.busy}>Save rating</Btn></div>
      </div>
      {guard.modal}
    </Modal>
  );
}

export default function RatingsPage() {
  const [tab, setTab] = useState<"people" | "rate">("people");
  const people = useApi<People>("/manager/ratings/people/");
  const pending = useApi<Pending>("/manager/ratings/to-rate/");
  const [rating, setRating] = useState<Pending["results"][number] | null>(null);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHead title="Ratings" subtitle="Scores combine your ratings, client ratings, peer ratings and on-time delivery" />
      <Tabs label="Ratings sections" value={tab} onChange={setTab} tabs={[{ value: "people", label: "Scores" }, { value: "rate", label: "To rate", count: pending.data?.results.length }]} />

      {tab === "people" && (<>
        {people.error && <ErrorBox message={people.error} onRetry={people.reload} />}
        {!people.data && people.loading && <Loading />}
        {people.data && (people.data.results.length === 0 ? <Empty>No people to show yet.</Empty> : (
          <div className="overflow-x-auto rounded-xl border border-line bg-white">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-ivory text-left text-xs uppercase tracking-wider text-muted"><tr><th scope="col" className="px-4 py-3">Person</th><th scope="col" className="px-4 py-3">Overall</th><th scope="col" className="px-4 py-3">You</th><th scope="col" className="px-4 py-3">Clients</th><th scope="col" className="px-4 py-3">Peers</th><th scope="col" className="px-4 py-3">On time and revisions</th><th scope="col" className="px-4 py-3">Recent</th></tr></thead>
              <tbody>
                {people.data.results.map((p) => (
                  <tr key={p.id} className="border-t border-line">
                    <td className="px-4 py-3"><span className="font-semibold text-charcoal">{p.name}</span><span className="block text-xs text-muted">{titleCase(p.kind)} · {p.ratings} rating{p.ratings === 1 ? "" : "s"}</span></td>
                    <td className="px-4 py-3">{p.composite === null ? <span className="text-muted">No ratings yet</span> : <span className={`font-display text-2xl ${p.low ? "text-burgundy" : "text-charcoal"}`}>{p.composite}</span>}{p.low && <span className="ml-2"><Badge tone="bad">Below 3.0</Badge></span>}</td>
                    <td className="px-4 py-3">{p.manager ?? "–"}</td><td className="px-4 py-3">{p.client ?? "–"}</td><td className="px-4 py-3">{p.peer ?? "–"}</td><td className="px-4 py-3">{p.objective ?? "–"}</td>
                    <td className="px-4 py-3"><div className="flex h-8 items-end gap-0.5" role="img" aria-label={`Last ratings: ${p.recent.join(", ") || "none"}`}>{p.recent.map((r, i) => (<span key={i} className="w-2 rounded-sm bg-gold" style={{ height: `${(r / 5) * 100}%` }} />))}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        <p className="text-xs text-muted">Overall = {Object.entries(people.data?.weights ?? {}).map(([k, v]) => `${Math.round(v * 100)}% ${k}`).join(", ")}. Sources a person does not have yet are left out and the rest count for more.</p>
      </>)}

      {tab === "rate" && (<>
        {pending.error && <ErrorBox message={pending.error} onRetry={pending.reload} />}
        {!pending.data && pending.loading && <Loading />}
        {pending.data && (pending.data.results.length === 0 ? <Empty>You have rated every finished job.</Empty> : (
          <ul className="space-y-2">
            {pending.data.results.map((a) => (
              <li key={a.assignment_id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 text-sm">
                <div><p className="font-semibold text-charcoal">{a.person} <span className="font-normal text-muted">· {titleCase(a.kind)}</span></p><p className="text-xs text-muted">{a.project} · {a.role} · finished {fmtDate(a.ended)}</p></div>
                <Btn small onClick={() => setRating(a)}>Rate</Btn>
              </li>
            ))}
          </ul>
        ))}
      </>)}
      {rating && <RateModal item={rating} onClose={() => setRating(null)} onDone={() => { setRating(null); pending.reload(); people.reload(); }} />}
    </div>
  );
}
