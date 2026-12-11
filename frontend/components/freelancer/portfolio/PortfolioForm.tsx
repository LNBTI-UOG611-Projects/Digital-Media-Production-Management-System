"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { Field, FormError, describe, inputClass, secondaryButton } from "@/components/owner/catalogue/ui";
import { Button } from "@/components/ui/Button";
import { ApiError, apiPatch, apiPost } from "@/lib/api";
import type { PortfolioInput, PortfolioItem } from "@/lib/types/portfolio";

const MAX_TAGS = 10;
const SUGGESTED = ["wedding", "corporate", "event", "product", "music video", "documentary", "drone", "portrait"];

type Props = {
  initial?: PortfolioItem;
  onSaved: (item: PortfolioItem) => void;
  onCancel: () => void;
};

export default function PortfolioForm({ initial, onSaved, onCancel }: Props) {
  const [form, setForm] = useState<PortfolioInput>({
    link: initial?.link ?? "",
    role_on_item: initial?.role_on_item ?? "",
    tags: initial?.tags ?? [],
  });
  const [tagText, setTagText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const linkChanged = initial && form.link.trim() !== initial.link;
  const resetsVerification = linkChanged && initial.verification !== "unverified";

  function addTag(raw: string) {
    const tag = raw.trim().toLowerCase().replace(/,/g, " ");
    if (!tag || form.tags.includes(tag) || form.tags.length >= MAX_TAGS) return;
    setForm((f) => ({ ...f, tags: [...f.tags, tag] }));
  }

  function onTagKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTag(tagText);
      setTagText("");
    } else if (e.key === "Backspace" && !tagText && form.tags.length) {
      setForm((f) => ({ ...f, tags: f.tags.slice(0, -1) }));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = { ...form, tags: tagText.trim() ? [...form.tags, tagText.trim().toLowerCase()] : form.tags };
    try {
      onSaved(initial
        ? await apiPatch<PortfolioItem>(`/freelancer/portfolio/${initial.id}/`, body)
        : await apiPost<PortfolioItem>("/freelancer/portfolio/", body));
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  const f = error?.fields ?? {};
  const linkHint = "A public or shared link, e.g. YouTube, Vimeo, Instagram or a Google Drive folder.";
  const tagHint = `Press Enter after each tag. Up to ${MAX_TAGS}.`;
  const suggestions = SUGGESTED.filter((s) => !form.tags.includes(s));

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <FormError message={error && !f.link && !f.role_on_item && !f.tags ? error.message : undefined} />

      <Field id="pf-link" label="Link to the work" error={f.link} hint={linkHint}>
        <input
          {...describe("pf-link", f.link, linkHint)}
          type="url"
          inputMode="url"
          value={form.link}
          onChange={(e) => setForm((x) => ({ ...x, link: e.target.value }))}
          placeholder="https://vimeo.com/…"
          required
          className={inputClass}
        />
      </Field>
      {resetsVerification && (
        <p className="-mt-2 rounded-md border border-line border-l-4 border-l-gold bg-ivory p-3 text-sm">
          A new link goes back to &ldquo;waiting for review&rdquo; until the studio checks it again.
        </p>
      )}

      <Field id="pf-role" label="Your role on this work" error={f.role_on_item} hint="E.g. Director of photography, Second shooter, Drone operator.">
        <input
          {...describe("pf-role", f.role_on_item, "x")}
          value={form.role_on_item}
          onChange={(e) => setForm((x) => ({ ...x, role_on_item: e.target.value }))}
          maxLength={255}
          className={inputClass}
        />
      </Field>

      <Field id="pf-tags" label="Tags" error={f.tags} hint={tagHint}>
        <div className={`${inputClass} flex flex-wrap items-center gap-1.5`}>
          {form.tags.map((t) => (
            <span key={t} className="inline-flex items-center gap-1 rounded-full bg-peach/60 py-0.5 pl-2.5 pr-1 text-sm">
              {t}
              <button
                type="button"
                onClick={() => setForm((x) => ({ ...x, tags: x.tags.filter((y) => y !== t) }))}
                className="rounded-full p-0.5 hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
                aria-label={`Remove tag ${t}`}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
          <input
            {...describe("pf-tags", f.tags, tagHint)}
            value={tagText}
            onChange={(e) => setTagText(e.target.value)}
            onKeyDown={onTagKey}
            onBlur={() => {
              addTag(tagText);
              setTagText("");
            }}
            disabled={form.tags.length >= MAX_TAGS}
            placeholder={form.tags.length ? "" : "wedding, corporate…"}
            className="min-w-24 flex-1 border-0 bg-transparent p-0.5 focus:outline-none"
          />
        </div>
      </Field>
      {suggestions.length > 0 && form.tags.length < MAX_TAGS && (
        <div className="-mt-2 flex flex-wrap items-center gap-1.5 text-sm">
          <span className="text-muted">Suggestions:</span>
          {suggestions.slice(0, 6).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => addTag(s)}
              className="rounded-full border border-line px-2 py-0.5 hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy"
            >
              + {s}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className={secondaryButton} onClick={onCancel}>Cancel</button>
        <Button type="submit" disabled={busy || !form.link.trim()}>{busy ? "Saving…" : initial ? "Save changes" : "Add to portfolio"}</Button>
      </div>
    </form>
  );
}
