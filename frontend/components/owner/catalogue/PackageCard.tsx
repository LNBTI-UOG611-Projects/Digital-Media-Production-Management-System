import { Archive, ArchiveRestore, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { formatLkr } from "@/components/owner/format";
import { catalogueStatus, type Package } from "@/lib/types/catalogue";
import { StatusBadge, dangerButton, quietButton, shortDate } from "./ui";

type Props = {
  pkg: Package;
  busy: boolean;
  onEdit: () => void;
  onToggleActive: () => void;
  onDelete: () => void;
  onRestoreDeleted: () => void;
};

const FRAME = {
  active: "border-t-4 border-t-gold",
  archived: "border-dashed opacity-80",
  deleted: "border-dashed bg-ivory/60",
} as const;

export default function PackageCard({ pkg, busy, onEdit, onToggleActive, onDelete, onRestoreDeleted }: Props) {
  const used = pkg.usage_count > 0;
  const status = catalogueStatus(pkg);
  const deleted = status === "deleted";
  return (
    <li className={`flex flex-col rounded-lg border border-line bg-white p-5 ${FRAME[status]}`}>
      <div className="flex items-start justify-between gap-3">
        <h3 className={`font-semibold ${deleted ? "text-muted line-through decoration-burgundy/40" : "text-charcoal"}`}>{pkg.name}</h3>
        {status !== "active" && <StatusBadge status={status} />}
      </div>
      <p className={`mt-2 font-display text-2xl ${deleted ? "text-muted" : "text-burgundy"}`}>{formatLkr(Number(pkg.base_price))}</p>
      <p className="text-sm text-muted">
        {pkg.revision_limit === 0 ? "No revisions included" : `${pkg.revision_limit} revision${pkg.revision_limit === 1 ? "" : "s"} included`}
      </p>
      {pkg.description && <p className={`mt-3 whitespace-pre-line text-sm ${deleted ? "text-muted" : ""}`}>{pkg.description}</p>}

      <p className="mt-auto pt-4 text-xs text-muted">
        {deleted && pkg.deleted_at
          ? `Deleted on ${shortDate(pkg.deleted_at)}`
          : used
            ? `Used on ${pkg.usage_count} quotation line${pkg.usage_count === 1 ? "" : "s"}`
            : "Not used on any quotation yet"}
      </p>

      <div className="mt-3 flex flex-wrap gap-1 border-t border-line pt-3">
        {deleted ? (
          <button type="button" className={quietButton} onClick={onRestoreDeleted} disabled={busy} aria-label={`Restore ${pkg.name}`}>
            <RotateCcw size={15} aria-hidden="true" /> {busy ? "Restoring…" : "Restore"}
          </button>
        ) : (
          <>
            <button type="button" className={quietButton} onClick={onEdit} disabled={busy} aria-label={`Edit ${pkg.name}`}>
              <Pencil size={15} aria-hidden="true" /> Edit
            </button>
            <button
              type="button"
              className={quietButton}
              onClick={onToggleActive}
              disabled={busy}
              aria-label={`${pkg.is_active ? "Archive" : "Restore"} ${pkg.name}`}
            >
              {pkg.is_active ? <Archive size={15} aria-hidden="true" /> : <ArchiveRestore size={15} aria-hidden="true" />}
              {pkg.is_active ? "Archive" : "Restore"}
            </button>
            <button type="button" className={`${dangerButton} ml-auto`} onClick={onDelete} disabled={busy} aria-label={`Delete ${pkg.name}`}>
              <Trash2 size={15} aria-hidden="true" /> Delete
            </button>
          </>
        )}
      </div>
    </li>
  );
}
