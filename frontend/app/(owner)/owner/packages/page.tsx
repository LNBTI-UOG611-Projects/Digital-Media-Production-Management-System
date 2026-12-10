"use client";

import { useState } from "react";
import { Plus, Search } from "lucide-react";
import AddOnForm from "@/components/owner/catalogue/AddOnForm";
import AddOnTable from "@/components/owner/catalogue/AddOnTable";
import PackageCard from "@/components/owner/catalogue/PackageCard";
import PackageForm from "@/components/owner/catalogue/PackageForm";
import { inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import KpiCard from "@/components/owner/KpiCard";
import { formatLkr } from "@/components/owner/format";
import Modal from "@/components/shared/Modal";
import { EmptyNote, PageError, PageLoading } from "@/components/shared/PageStatus";
import { Button } from "@/components/ui/Button";
import { ApiError, apiDelete, apiPatch } from "@/lib/api";
import type { AddOn, Package, ServiceType, ServiceTypeOption } from "@/lib/types/catalogue";
import { useApi } from "@/lib/useApi";

type Tab = "packages" | "addons";
type Target = { kind: "package"; item: Package } | { kind: "addon"; item: AddOn };
type Editing = { kind: "package"; item?: Package } | { kind: "addon"; item?: AddOn } | null;
type Notice = { tone: "success" | "error"; text: string } | null;

const PATH = { package: "/packages/", addon: "/addons/" } as const;

function upsert<T extends { id: number }>(list: T[], saved: T) {
  return list.some((x) => x.id === saved.id) ? list.map((x) => (x.id === saved.id ? saved : x)) : [...list, saved];
}

export default function PackagesPage() {
  const packages = useApi<Package[]>("/packages/");
  const addons = useApi<AddOn[]>("/addons/");
  const services = useApi<ServiceTypeOption[]>("/service-types/");

  const [tab, setTab] = useState<Tab>("packages");
  const [service, setService] = useState<ServiceType | "all">("all");
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<Target | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const pkgList = packages.state.status === "ready" ? packages.state.data : [];
  const addonList = addons.state.status === "ready" ? addons.state.data : [];
  const serviceList = services.state.status === "ready" ? services.state.data : [];

  const term = search.trim().toLowerCase();
  const matches = (x: { name: string; description: string; is_active: boolean }) =>
    (showArchived || x.is_active) &&
    (!term || x.name.toLowerCase().includes(term) || x.description.toLowerCase().includes(term));

  const groups = serviceList
    .filter((s) => service === "all" || s.value === service)
    .map((s) => ({
      ...s,
      items: pkgList
        .filter((p) => p.service_type === s.value && matches(p))
        .sort((a, b) => Number(a.base_price) - Number(b.base_price)),
      activeCount: pkgList.filter((p) => p.service_type === s.value && p.is_active).length,
    }));
  const visibleAddons = addonList.filter(matches).sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name));

  for (const s of [packages.state, addons.state, services.state]) {
    if (s.status === "loading") return <PageLoading label="Loading packages and pricing" />;
  }
  for (const [s, retry] of [[packages.state, packages.retry], [addons.state, addons.retry], [services.state, services.retry]] as const) {
    if (s.status === "error") return <PageError error={s.error} onRetry={retry} />;
  }

  const activePackages = pkgList.filter((p) => p.is_active);
  const activeAddons = addonList.filter((a) => a.is_active);
  const archivedCount = pkgList.length - activePackages.length + addonList.length - activeAddons.length;
  const servicesCovered = new Set(activePackages.map((p) => p.service_type)).size;
  const cheapest = activePackages.length ? Math.min(...activePackages.map((p) => Number(p.base_price))) : null;

  function saved(kind: "package" | "addon", item: Package | AddOn, isNew: boolean) {
    if (kind === "package") packages.setData((list) => upsert(list, item as Package));
    else addons.setData((list) => upsert(list, item as AddOn));
    setEditing(null);
    setNotice({ tone: "success", text: `${isNew ? "Added" : "Saved"} "${item.name}".` });
  }

  async function toggleActive(target: Target) {
    const { kind, item } = target;
    setBusyKey(`${kind}-${item.id}`);
    setNotice(null);
    try {
      const updated = await apiPatch<Package & AddOn>(`${PATH[kind]}${item.id}/`, { is_active: !item.is_active });
      if (kind === "package") packages.setData((list) => upsert(list, updated));
      else addons.setData((list) => upsert(list, updated));
      setNotice({
        tone: "success",
        text: updated.is_active
          ? `Restored "${item.name}". It can be added to quotations again.`
          : `Archived "${item.name}". Existing quotations keep it, but it can't be added to new ones.`,
      });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof ApiError ? err.message : "Something went wrong. Please try again." });
    } finally {
      setBusyKey(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    const { kind, item } = deleting;
    setBusyKey(`${kind}-${item.id}`);
    setNotice(null);
    try {
      await apiDelete(`${PATH[kind]}${item.id}/`);
      if (kind === "package") packages.setData((list) => list.filter((p) => p.id !== item.id));
      else addons.setData((list) => list.filter((a) => a.id !== item.id));
      setNotice({ tone: "success", text: `Deleted "${item.name}".` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof ApiError ? err.message : "Something went wrong. Please try again." });
    } finally {
      setDeleting(null);
      setBusyKey(null);
    }
  }

  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "packages", label: "Packages", count: activePackages.length },
    { id: "addons", label: "Add-ons", count: activeAddons.length },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-burgundy">Services, packages and pricing</h1>
          <p className="text-muted">The price list your team builds quotations from.</p>
        </div>
        <Button
          className="inline-flex items-center gap-2"
          onClick={() => setEditing(tab === "packages" ? { kind: "package" } : { kind: "addon" })}
        >
          <Plus size={18} aria-hidden="true" />
          {tab === "packages" ? "Add package" : "Add add-on"}
        </Button>
      </div>

      <section aria-label="Catalogue summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Active packages" value={`${activePackages.length}`} note={`Across ${servicesCovered} service${servicesCovered === 1 ? "" : "s"}`} />
        <KpiCard label="Active add-ons" value={`${activeAddons.length}`} note="Extras for any package" />
        <KpiCard label="Packages start from" value={cheapest === null ? "None yet" : formatLkr(cheapest)} note="Lowest active base price" />
        <KpiCard label="Archived" value={`${archivedCount}`} note="Kept on old quotations only" />
      </section>

      <div className="rounded-lg border border-line bg-white">
        <div role="tablist" aria-label="Catalogue" className="flex border-b border-line px-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              onClick={() => {
                setTab(t.id);
                setNotice(null);
              }}
              className={`-mb-px border-b-2 px-4 py-3 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
                tab === t.id ? "border-burgundy text-burgundy" : "border-transparent text-muted hover:text-charcoal"
              }`}
            >
              {t.label} <span className="ml-1 rounded-full bg-ivory px-2 py-0.5 text-xs">{t.count}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 p-4">
          <label className="relative min-w-56 flex-1">
            <span className="sr-only">Search {tab === "packages" ? "packages" : "add-ons"}</span>
            <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${tab === "packages" ? "packages" : "add-ons"}`}
              className={`${inputClass} pl-9`}
            />
          </label>
          {tab === "packages" && (
            <label className="flex items-center gap-2 text-sm">
              <span className="font-semibold">Service</span>
              <select
                value={service}
                onChange={(e) => setService(e.target.value as ServiceType | "all")}
                className="rounded-md border border-line bg-white px-3 py-2 focus:border-burgundy focus:outline-none focus:ring-2 focus:ring-burgundy/30"
              >
                <option value="all">All services</option>
                {serviceList.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </label>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="h-4 w-4 accent-burgundy"
            />
            Show archived
          </label>
        </div>
      </div>

      <div aria-live="polite">
        {notice && (
          <p
            className={`rounded-md border border-line border-l-4 bg-white p-3 text-sm ${
              notice.tone === "success" ? "border-l-gold" : "border-l-burgundy font-semibold"
            }`}
          >
            {notice.text}
          </p>
        )}
      </div>

      {tab === "packages" ? (
        <div id="panel-packages" role="tabpanel" aria-labelledby="tab-packages" className="space-y-8">
          {groups.every((g) => g.items.length === 0) ? (
            <EmptyNote>
              {term || service !== "all" ? "No packages match your filters." : "No packages yet. Add your first package to start quoting."}
            </EmptyNote>
          ) : (
            groups
              .filter((g) => g.items.length > 0)
              .map((g) => {
                const prices = g.items.filter((p) => p.is_active).map((p) => Number(p.base_price));
                return (
                  <section key={g.value} aria-labelledby={`svc-${g.value}`}>
                    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                      <h2 id={`svc-${g.value}`} className="font-display text-xl text-burgundy">{g.label}</h2>
                      <p className="text-sm text-muted">
                        {g.activeCount} active package{g.activeCount === 1 ? "" : "s"}
                        {prices.length > 0 && `, from ${formatLkr(Math.min(...prices))}`}
                      </p>
                    </div>
                    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {g.items.map((p) => (
                        <PackageCard
                          key={p.id}
                          pkg={p}
                          busy={busyKey === `package-${p.id}`}
                          onEdit={() => setEditing({ kind: "package", item: p })}
                          onToggleActive={() => toggleActive({ kind: "package", item: p })}
                          onDelete={() => setDeleting({ kind: "package", item: p })}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })
          )}
        </div>
      ) : (
        <div id="panel-addons" role="tabpanel" aria-labelledby="tab-addons">
          {visibleAddons.length === 0 ? (
            <EmptyNote>{term ? "No add-ons match your search." : "No add-ons yet. Add extras such as drone footage or rush delivery."}</EmptyNote>
          ) : (
            <AddOnTable
              addons={visibleAddons}
              busyId={busyKey?.startsWith("addon-") ? Number(busyKey.slice(6)) : null}
              onEdit={(a) => setEditing({ kind: "addon", item: a })}
              onToggleActive={(a) => toggleActive({ kind: "addon", item: a })}
              onDelete={(a) => setDeleting({ kind: "addon", item: a })}
            />
          )}
        </div>
      )}

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={
          editing?.kind === "package"
            ? editing.item ? `Edit ${editing.item.name}` : "Add a package"
            : editing?.item ? `Edit ${editing.item.name}` : "Add an add-on"
        }
      >
        {editing?.kind === "package" && (
          <PackageForm
            key={editing.item?.id ?? "new"}
            initial={editing.item}
            serviceTypes={serviceList}
            onSaved={(p) => saved("package", p, !editing.item)}
            onCancel={() => setEditing(null)}
          />
        )}
        {editing?.kind === "addon" && (
          <AddOnForm
            key={editing.item?.id ?? "new"}
            initial={editing.item}
            onSaved={(a) => saved("addon", a, !editing.item)}
            onCancel={() => setEditing(null)}
          />
        )}
      </Modal>

      <Modal open={deleting !== null} onClose={() => setDeleting(null)} title="Delete for good?" size="narrow">
        {deleting && (
          <>
            <p>
              &ldquo;{deleting.item.name}&rdquo; will be removed permanently. It isn&rsquo;t on any quotation, so nothing
              else changes.
            </p>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button type="button" className={secondaryButton} onClick={() => setDeleting(null)}>Keep it</button>
              <Button onClick={confirmDelete} disabled={busyKey !== null}>
                {busyKey ? "Deleting…" : `Delete ${deleting.kind === "package" ? "package" : "add-on"}`}
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
