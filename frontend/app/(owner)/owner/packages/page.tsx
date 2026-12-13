"use client";

import { useState } from "react";
import { Plus, Search, X } from "lucide-react";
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
import { ApiError, apiDelete, apiPatch, apiPost } from "@/lib/api";
import { catalogueStatus, type AddOn, type CatalogueStatus, type Package, type ServiceType, type ServiceTypeOption } from "@/lib/types/catalogue";
import { useApi } from "@/lib/useApi";

type Tab = "packages" | "addons";
type Target = { kind: "package"; item: Package } | { kind: "addon"; item: AddOn };
type Editing = { kind: "package"; item?: Package } | { kind: "addon"; item?: AddOn } | null;
type Notice = { tone: "success" | "error"; text: string } | null;
type StatusFilter = CatalogueStatus | "all";

const STATUS_FILTERS: { id: StatusFilter; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "archived", label: "Archived" },
  { id: "deleted", label: "Deleted" },
  { id: "all", label: "All" },
];
const STATUS_ORDER: Record<CatalogueStatus, number> = { active: 0, archived: 1, deleted: 2 };
type Item = { name: string; description: string; is_active: boolean; deleted_at: string | null };

/** How many items fall under each status filter. */
function countByStatus(items: Item[]): Record<StatusFilter, number> {
  const counts = { active: 0, archived: 0, deleted: 0, all: items.length };
  for (const x of items) counts[catalogueStatus(x)] += 1;
  return counts;
}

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
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<Target | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);

  const pkgList = packages.state.status === "ready" ? packages.state.data : [];
  const addonList = addons.state.status === "ready" ? addons.state.data : [];
  const serviceList = services.state.status === "ready" ? services.state.data : [];

  // Filtering happens in two steps: search (and service, for packages) first, then status. The status
  // chips show counts after the first step, so each number is exactly what clicking that chip will show.
  const term = search.trim().toLowerCase();
  const matchesSearch = (x: Item) =>
    !term || x.name.toLowerCase().includes(term) || x.description.toLowerCase().includes(term);
  const matchesStatus = (x: Item) => statusFilter === "all" || catalogueStatus(x) === statusFilter;
  const byStatus = (a: Item, b: Item) => STATUS_ORDER[catalogueStatus(a)] - STATUS_ORDER[catalogueStatus(b)];

  const searchedPackages = pkgList.filter((p) => (service === "all" || p.service_type === service) && matchesSearch(p));
  const searchedAddons = addonList.filter(matchesSearch);
  const statusCounts = countByStatus(tab === "packages" ? searchedPackages : searchedAddons);

  const groups = serviceList
    .filter((s) => service === "all" || s.value === service)
    .map((s) => {
      const live = pkgList.filter((p) => p.service_type === s.value && catalogueStatus(p) === "active");
      return {
        ...s,
        items: searchedPackages
          .filter((p) => p.service_type === s.value && matchesStatus(p))
          .sort((a, b) => byStatus(a, b) || Number(a.base_price) - Number(b.base_price) || a.name.localeCompare(b.name)),
        activeCount: live.length,
        from: live.length ? Math.min(...live.map((p) => Number(p.base_price))) : null,
      };
    });
  const visibleAddons = searchedAddons.filter(matchesStatus).sort((a, b) => byStatus(a, b) || a.name.localeCompare(b.name));

  const filtered = term !== "" || (tab === "packages" && service !== "all");
  function clearFilters() {
    setSearch("");
    setService("all");
  }
  const STATUS_WORD: Record<StatusFilter, string> = { active: "active", archived: "archived", deleted: "deleted", all: "" };
  function emptyText(kind: "packages" | "add-ons") {
    const what = `${STATUS_WORD[statusFilter]} ${kind}`.trim();
    if (filtered) return `No ${what} match your filters.`;
    if (statusFilter === "deleted") return `No deleted ${kind}. Anything you delete is kept here so you can restore it.`;
    if (statusFilter === "archived") return `No archived ${kind}.`;
    return kind === "packages"
      ? "No packages yet. Add your first package to start quoting."
      : "No add-ons yet. Add extras such as drone footage or rush delivery.";
  }

  for (const s of [packages.state, addons.state, services.state]) {
    if (s.status === "loading") return <PageLoading label="Loading packages and pricing" />;
  }
  for (const [s, retry] of [[packages.state, packages.retry], [addons.state, addons.retry], [services.state, services.retry]] as const) {
    if (s.status === "error") return <PageError error={s.error} onRetry={retry} />;
  }

  const activePackages = pkgList.filter((p) => catalogueStatus(p) === "active");
  const activeAddons = addonList.filter((a) => catalogueStatus(a) === "active");
  const allItems = [...pkgList, ...addonList];
  const archivedCount = allItems.filter((x) => catalogueStatus(x) === "archived").length;
  const deletedCount = allItems.filter((x) => catalogueStatus(x) === "deleted").length;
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
      // The server keeps the row and marks it deleted; mirror that so it shows under "Deleted".
      const mark = <T extends Package | AddOn>(x: T): T =>
        x.id === item.id ? { ...x, is_active: false, deleted_at: new Date().toISOString() } : x;
      if (kind === "package") packages.setData((list) => list.map(mark));
      else addons.setData((list) => list.map(mark));
      setNotice({ tone: "success", text: `Deleted "${item.name}". You can find it under Deleted and restore it from there.` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof ApiError ? err.message : "Something went wrong. Please try again." });
    } finally {
      setDeleting(null);
      setBusyKey(null);
    }
  }

  async function restoreDeleted(target: Target) {
    const { kind, item } = target;
    setBusyKey(`${kind}-${item.id}`);
    setNotice(null);
    try {
      const restored = await apiPost<Package & AddOn>(`${PATH[kind]}${item.id}/restore/`, {});
      if (kind === "package") packages.setData((list) => upsert(list, restored));
      else addons.setData((list) => upsert(list, restored));
      setNotice({ tone: "success", text: `Restored "${item.name}". It is active again and can be added to quotations.` });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof ApiError ? err.message : "Something went wrong. Please try again." });
    } finally {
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
        <KpiCard
          label="Archived and deleted"
          value={`${archivedCount + deletedCount}`}
          note={`${archivedCount} archived, ${deletedCount} deleted`}
        />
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
          {filtered && (
            <button type="button" onClick={clearFilters} className="inline-flex items-center gap-1 text-sm font-semibold text-burgundy hover:underline">
              <X size={14} aria-hidden="true" /> Clear filters
            </button>
          )}
        </div>

        <div role="group" aria-label="Show by status" className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
          {STATUS_FILTERS.map((f) => {
            const on = statusFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                aria-pressed={on}
                onClick={() => setStatusFilter(f.id)}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${
                  on ? "border-burgundy bg-burgundy text-white" : "border-line bg-white text-charcoal hover:border-burgundy/50"
                }`}
              >
                {f.label}
                <span className={`rounded-full px-1.5 text-xs ${on ? "bg-white/20" : "bg-ivory text-muted"}`}>{statusCounts[f.id]}</span>
              </button>
            );
          })}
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
            <EmptyNote>{emptyText("packages")}</EmptyNote>
          ) : (
            groups
              .filter((g) => g.items.length > 0)
              .map((g) => {
                return (
                  <section key={g.value} aria-labelledby={`svc-${g.value}`}>
                    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                      <h2 id={`svc-${g.value}`} className="font-display text-xl text-burgundy">{g.label}</h2>
                      <p className="text-sm text-muted">
                        {g.activeCount} active package{g.activeCount === 1 ? "" : "s"}
                        {g.from !== null && `, from ${formatLkr(g.from)}`}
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
                          onRestoreDeleted={() => restoreDeleted({ kind: "package", item: p })}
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
            <EmptyNote>{emptyText("add-ons")}</EmptyNote>
          ) : (
            <AddOnTable
              addons={visibleAddons}
              busyId={busyKey?.startsWith("addon-") ? Number(busyKey.slice(6)) : null}
              onEdit={(a) => setEditing({ kind: "addon", item: a })}
              onToggleActive={(a) => toggleActive({ kind: "addon", item: a })}
              onDelete={(a) => setDeleting({ kind: "addon", item: a })}
              onRestoreDeleted={(a) => restoreDeleted({ kind: "addon", item: a })}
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

      <Modal open={deleting !== null} onClose={() => setDeleting(null)} title="Delete this item?" size="narrow">
        {deleting && (
          <>
            <p>
              &ldquo;{deleting.item.name}&rdquo; will leave the price list and can&rsquo;t be added to new quotations.
              {deleting.item.usage_count > 0 && " Quotations that already include it keep it."} It moves to{" "}
              <strong>Deleted</strong>, where you can still see it and restore it.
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
