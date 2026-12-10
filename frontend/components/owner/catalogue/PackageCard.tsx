import { Archive, ArchiveRestore, Pencil, Trash2 } from "lucide-react";
import { formatLkr } from "@/components/owner/format";
import type { Package } from "@/lib/types/catalogue";
import { StatusBadge, dangerButton, quietButton } from "./ui";

type Props = {
  pkg: Package;
  busy: boolean;
  onEdit: () => void;
  onToggleActive: () => void;
  onDelete: () => void;
};

export default function PackageCard({ pkg, busy, onEdit, onToggleActive, onDelete }: Props) {
  const used = pkg.usage_count > 0;
  return (
    <li
      className={`flex flex-col rounded-lg border border-line bg-white p-5 ${
        pkg.is_active ? "border-t-4 border-t-gold" : "border-dashed opacity-75"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-semibold text-charcoal">{pkg.name}</h3>
        {!pkg.is_active && <StatusBadge active={false} />}
      </div>
      <p className="mt-2 font-display text-2xl text-burgundy">{formatLkr(Number(pkg.base_price))}</p>
      <p className="text-sm text-muted">
        {pkg.revision_limit === 0 ? "No revisions included" : `${pkg.revision_limit} revision${pkg.revision_limit === 1 ? "" : "s"} included`}
      </p>
      {pkg.description && <p className="mt-3 whitespace-pre-line text-sm">{pkg.description}</p>}

      <p className="mt-4 text-xs text-muted">
        {used ? `Used on ${pkg.usage_count} quotation line${pkg.usage_count === 1 ? "" : "s"}` : "Not used on any quotation yet"}
      </p>

      <div className="mt-3 flex flex-wrap gap-1 border-t border-line pt-3">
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
        {!used && (
          <button type="button" className={`${dangerButton} ml-auto`} onClick={onDelete} disabled={busy} aria-label={`Delete ${pkg.name}`}>
            <Trash2 size={15} aria-hidden="true" /> Delete
          </button>
        )}
      </div>
    </li>
  );
}
