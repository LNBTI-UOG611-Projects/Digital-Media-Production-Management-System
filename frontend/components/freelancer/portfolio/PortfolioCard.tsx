import { ExternalLink, Pencil, Star, Trash2 } from "lucide-react";
import { quietButton } from "@/components/owner/catalogue/ui";
import type { PortfolioItem } from "@/lib/types/portfolio";
import { platformOf } from "./platform";
import VerificationBadge from "./VerificationBadge";

type Props = {
  item: PortfolioItem;
  canEdit: boolean;
  onEdit: () => void;
  onDelete: () => void;
};

export default function PortfolioCard({ item, canEdit, onEdit, onDelete }: Props) {
  const platform = platformOf(item.link);
  const Icon = platform.icon;
  const title = item.role_on_item || "Untitled work";
  const titleId = `item-${item.id}-title`;

  return (
    <li className="flex flex-col rounded-lg border border-line bg-white" aria-labelledby={titleId}>
      <a
        href={item.link}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-3 rounded-t-lg bg-gradient-to-br from-wine to-burgundy px-5 py-6 text-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-peach"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ivory/15">
          <Icon size={22} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{platform.name}</span>
          <span className="block truncate text-xs text-ivory/75">{platform.host}</span>
        </span>
        <ExternalLink size={16} className="opacity-70 group-hover:opacity-100" aria-hidden="true" />
        <span className="sr-only">Open {title} in a new tab</span>
      </a>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 id={titleId} className="font-semibold">{title}</h2>
          {item.score !== null && (
            <span className="inline-flex items-center gap-1 text-sm" aria-label={`Studio score ${item.score} out of 5`}>
              <Star size={14} className="fill-gold text-gold" aria-hidden="true" /> {item.score.toFixed(1)}
            </span>
          )}
        </div>
        <div className="mt-2"><VerificationBadge value={item.verification} /></div>

        {item.tags.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Tags">
            {item.tags.map((t) => (
              <li key={t} className="rounded-full bg-ivory px-2 py-0.5 text-xs">{t}</li>
            ))}
          </ul>
        )}

        {item.cited_count > 0 && (
          <p className="mt-3 text-xs text-muted">
            Shown in {item.cited_count} job application{item.cited_count === 1 ? "" : "s"}, so it is kept on record.
          </p>
        )}

        {canEdit && (
          <div className="mt-auto flex gap-1 pt-4">
            <button type="button" className={quietButton} onClick={onEdit} aria-describedby={titleId}>
              <Pencil size={15} aria-hidden="true" /> Edit
            </button>
            {item.cited_count === 0 && (
              <button type="button" className={`${quietButton} text-burgundy`} onClick={onDelete} aria-describedby={titleId}>
                <Trash2 size={15} aria-hidden="true" /> Remove
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
