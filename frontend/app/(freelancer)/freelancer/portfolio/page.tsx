"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import ProfilePhoto from "@/components/freelancer/ProfilePhoto";
import PortfolioCard from "@/components/freelancer/portfolio/PortfolioCard";
import PortfolioForm from "@/components/freelancer/portfolio/PortfolioForm";
import { secondaryButton } from "@/components/owner/catalogue/ui";
import KpiCard from "@/components/owner/KpiCard";
import Modal from "@/components/shared/Modal";
import { PageError, PageLoading } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import { ApiError, apiDelete } from "@/lib/api";
import type { PortfolioItem, PortfolioList, Verification } from "@/lib/types/portfolio";
import { useApi } from "@/lib/useApi";

type Filter = "all" | Verification;
type Editing = { item?: PortfolioItem } | null;

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "verified", label: "Verified" },
  { id: "unverified", label: "Waiting for review" },
  { id: "doubtful", label: "Could not verify" },
];

export default function PortfolioPage() {
  const { state, retry, setData } = useApi<PortfolioList>("/freelancer/portfolio/");
  const [filter, setFilter] = useState<Filter>("all");
  const [editing, setEditing] = useState<Editing>(null);
  const [removing, setRemoving] = useState<PortfolioItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  if (state.status === "loading") return <PageLoading label="Loading your portfolio" />;
  if (state.status === "error") return <PageError error={state.error} onRetry={retry} />;
  const { items, can_edit, tier, max_items, owner } = state.data;

  const count = (v: Verification) => items.filter((i) => i.verification === v).length;
  const visible = items.filter((i) => filter === "all" || i.verification === filter);
  const full = items.length >= max_items;

  function saved(item: PortfolioItem, isNew: boolean) {
    setData((d) => ({ ...d, items: isNew ? [item, ...d.items] : d.items.map((i) => (i.id === item.id ? item : i)) }));
    setEditing(null);
    setNotice({ ok: true, text: isNew ? "Added to your portfolio. The studio will review it." : "Saved." });
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    setNotice(null);
    try {
      await apiDelete(`/freelancer/portfolio/${removing.id}/`);
      setData((d) => ({ ...d, items: d.items.filter((i) => i.id !== removing.id) }));
      setNotice({ ok: true, text: "Removed from your portfolio." });
    } catch (err) {
      setNotice({ ok: false, text: err instanceof ApiError ? err.message : "Something went wrong. Please try again." });
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-line bg-white p-5">
        <div className="flex flex-wrap items-center gap-5">
          <ProfilePhoto
            name={owner.name}
            photoUrl={owner.photo_url}
            canEdit={can_edit}
            size={96}
            onChange={(photo_url) => setData((d) => ({ ...d, owner: { ...d.owner, photo_url } }))}
          />
          <div className="min-w-0">
            <h1 className="font-display text-3xl text-burgundy">Portfolio</h1>
            <p className="font-semibold">{owner.name}{owner.location && <span className="font-normal text-muted"> · {owner.location}</span>}</p>
            <p className="max-w-xl text-muted">Your best work. The studio checks each piece, and you can show it when you apply for jobs.</p>
          </div>
        </div>
        {can_edit && (
          <Button className="inline-flex items-center gap-2" onClick={() => setEditing({})} disabled={full}>
            <Plus size={18} aria-hidden="true" /> Add work
          </Button>
        )}
      </div>

      {tier === "applicant" && (
        <p className="rounded-lg border border-line border-l-4 border-l-gold bg-white p-4">
          The studio looks at your portfolio before approving you, so add the pieces that show your skills best.
        </p>
      )}
      {!can_edit && (
        <p className="rounded-lg border border-line border-l-4 border-l-burgundy bg-white p-4">
          Your account cannot change its portfolio. Contact the studio if you think this is a mistake.
        </p>
      )}

      <section aria-label="Portfolio summary" className="grid gap-4 sm:grid-cols-3">
        <KpiCard label="Pieces of work" value={`${items.length}`} note={full ? `The limit is ${max_items}` : `Up to ${max_items}`} />
        <KpiCard label="Verified" value={`${count("verified")}`} note="Checked by the studio" />
        <KpiCard label="Waiting for review" value={`${count("unverified")}`} note="The studio will check these" />
      </section>

      <div aria-live="polite">
        {notice && (
          <p className={`rounded-md border border-line border-l-4 bg-white p-3 text-sm ${notice.ok ? "border-l-gold" : "border-l-burgundy font-semibold"}`}>
            {notice.text}
          </p>
        )}
      </div>

      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line bg-white p-10 text-center">
          <p className="font-display text-xl text-burgundy">No work added yet</p>
          <p className="mx-auto mt-2 max-w-md text-muted">
            Add links to videos, photo sets or shared folders of shoots you worked on, and say what you did on each.
          </p>
          {can_edit && <Button className="mt-4" onClick={() => setEditing({})}>Add your first piece</Button>}
        </div>
      ) : (
        <>
          <div role="group" aria-label="Filter by review" className="flex flex-wrap gap-2">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
                  filter === f.id ? "bg-burgundy text-white" : "border border-line bg-white hover:bg-ivory"
                }`}
              >
                {f.label} ({f.id === "all" ? items.length : count(f.id)})
              </button>
            ))}
          </div>
          <p className="sr-only" role="status">{visible.length} items shown</p>
          {visible.length === 0 ? (
            <p className="text-sm text-muted">Nothing here.</p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((i) => (
                <PortfolioCard
                  key={i.id}
                  item={i}
                  canEdit={can_edit}
                  onEdit={() => {
                    setNotice(null);
                    setEditing({ item: i });
                  }}
                  onDelete={() => setRemoving(i)}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing?.item ? "Edit work" : "Add work"}>
        {editing && (
          <PortfolioForm
            key={editing.item?.id ?? "new"}
            initial={editing.item}
            onSaved={(item) => saved(item, !editing.item)}
            onCancel={() => setEditing(null)}
          />
        )}
      </Modal>

      <Modal open={removing !== null} onClose={() => setRemoving(null)} title="Remove this work?" size="narrow">
        {removing && (
          <>
            <p>&ldquo;{removing.role_on_item || removing.link}&rdquo; will be removed from your portfolio.</p>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button type="button" className={secondaryButton} onClick={() => setRemoving(null)}>Keep it</button>
              <Button onClick={remove} disabled={busy}>{busy ? "Removing…" : "Remove"}</Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
