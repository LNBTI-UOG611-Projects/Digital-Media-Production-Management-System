import { Archive, ArchiveRestore, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { formatLkr } from "@/components/owner/format";
import { catalogueStatus, type AddOn } from "@/lib/types/catalogue";
import { StatusBadge, dangerButton, quietButton, shortDate } from "./ui";

type Props = {
  addons: AddOn[];
  busyId: number | null;
  onEdit: (a: AddOn) => void;
  onToggleActive: (a: AddOn) => void;
  onDelete: (a: AddOn) => void;
  onRestoreDeleted: (a: AddOn) => void;
};

export default function AddOnTable({ addons, busyId, onEdit, onToggleActive, onDelete, onRestoreDeleted }: Props) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-white">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead className="border-b border-line bg-ivory text-xs uppercase tracking-wider text-muted">
          <tr>
            <th scope="col" className="px-4 py-3 font-semibold">Add-on</th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">Price</th>
            <th scope="col" className="px-4 py-3 font-semibold">Used on</th>
            <th scope="col" className="px-4 py-3 font-semibold">Status</th>
            <th scope="col" className="px-4 py-3 text-right font-semibold">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {addons.map((a) => {
            const busy = busyId === a.id;
            const status = catalogueStatus(a);
            return (
              <tr key={a.id} className={status === "active" ? "" : status === "deleted" ? "bg-ivory/60 text-muted" : "text-muted"}>
                <td className="px-4 py-3">
                  <p className={`font-semibold ${status === "deleted" ? "line-through decoration-burgundy/40" : "text-charcoal"}`}>{a.name}</p>
                  {a.description && <p className="text-muted">{a.description}</p>}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right font-semibold">{formatLkr(Number(a.price))}</td>
                <td className="whitespace-nowrap px-4 py-3">
                  {a.usage_count ? `${a.usage_count} quotation line${a.usage_count === 1 ? "" : "s"}` : "Not used yet"}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={status} />
                  {status === "deleted" && a.deleted_at && <p className="mt-1 text-xs">on {shortDate(a.deleted_at)}</p>}
                </td>
                <td className="px-4 py-3">
                  {status === "deleted" ? (
                    <div className="flex justify-end">
                      <button type="button" className={quietButton} onClick={() => onRestoreDeleted(a)} disabled={busy} aria-label={`Restore ${a.name}`}>
                        <RotateCcw size={15} aria-hidden="true" /> {busy ? "Restoring…" : "Restore"}
                      </button>
                    </div>
                  ) : (
                  <div className="flex justify-end gap-1">
                    <button type="button" className={quietButton} onClick={() => onEdit(a)} disabled={busy} aria-label={`Edit ${a.name}`}>
                      <Pencil size={15} aria-hidden="true" /> Edit
                    </button>
                    <button
                      type="button"
                      className={quietButton}
                      onClick={() => onToggleActive(a)}
                      disabled={busy}
                      aria-label={`${a.is_active ? "Archive" : "Restore"} ${a.name}`}
                    >
                      {a.is_active ? <Archive size={15} aria-hidden="true" /> : <ArchiveRestore size={15} aria-hidden="true" />}
                      {a.is_active ? "Archive" : "Restore"}
                    </button>
                    <button type="button" className={dangerButton} onClick={() => onDelete(a)} disabled={busy} aria-label={`Delete ${a.name}`}>
                      <Trash2 size={15} aria-hidden="true" /> Delete
                    </button>
                  </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
