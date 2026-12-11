"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { Camera, Trash2, Upload } from "lucide-react";
import { FormError, quietButton, secondaryButton } from "@/components/owner/catalogue/ui";
import Modal from "@/components/shared/Modal";
import { Button } from "@/components/ui/Button";
import { ApiError, apiDelete, apiUpload } from "@/lib/api";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;
const ENDPOINT = "/freelancer/profile/photo/";

function initials(name: string) {
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase() || "?";
}

/** The round picture itself: the photo, or the person's initials. */
export function Avatar({ name, photoUrl, size }: { name: string; photoUrl: string | null; size: number }) {
  return (
    <span
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-burgundy font-display text-ivory ring-4 ring-white"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {photoUrl ? (
        // The API serves a ready-made 512x512 JPEG, so Next's optimiser is not needed (and the host may vary).
        <Image src={photoUrl} alt={`Profile picture of ${name}`} fill sizes={`${size}px`} unoptimized className="object-cover" />
      ) : (
        <span aria-hidden="true">{initials(name)}</span>
      )}
    </span>
  );
}

type Props = {
  name: string;
  photoUrl: string | null;
  canEdit: boolean;
  size?: number;
  onChange: (photoUrl: string | null) => void;
};

/** Avatar with buttons to add, change or remove the profile picture. */
export default function ProfilePhoto({ name, photoUrl, canEdit, size = 112, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Free the browser's copy of the preview image when it is no longer shown.
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  function choose(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = ""; // so choosing the same file again still fires
    if (!picked) return;
    setError(null);
    if (!TYPES.includes(picked.type)) {
      setError("Use a JPEG, PNG or WebP picture.");
      return;
    }
    if (picked.size > MAX_BYTES) {
      setError("The picture is larger than 5 MB. Choose a smaller one.");
      return;
    }
    setFile(picked);
    setPreview(URL.createObjectURL(picked));
  }

  function closePreview() {
    setFile(null);
    setPreview(null);
  }

  async function upload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("photo", file);
      const res = await apiUpload<{ photo_url: string }>(ENDPOINT, form);
      onChange(res.photo_url);
      closePreview();
    } catch (err) {
      setError(err instanceof ApiError ? err.fields.photo ?? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await apiDelete(ENDPOINT);
      onChange(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
      setConfirmRemove(false);
    }
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative">
        <Avatar name={name} photoUrl={photoUrl} size={size} />
        {canEdit && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-charcoal text-white shadow hover:bg-wine focus:outline-none focus-visible:ring-2 focus-visible:ring-peach"
            aria-label={photoUrl ? "Change profile picture" : "Add a profile picture"}
            aria-describedby={hintId}
            title={photoUrl ? "Change picture" : "Add a picture"}
          >
            <Camera size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {canEdit && (
        <>
          <input ref={input} type="file" accept={TYPES.join(",")} onChange={choose} className="sr-only" tabIndex={-1} aria-hidden="true" />
          <p id={hintId} className="sr-only">JPEG, PNG or WebP, up to 5 MB.</p>
          <div className="flex flex-wrap justify-center gap-1">
            <button type="button" className={`${quietButton} text-xs`} onClick={() => input.current?.click()} disabled={busy}>
              <Upload size={13} aria-hidden="true" /> {photoUrl ? "Change photo" : "Upload photo"}
            </button>
            {photoUrl && (
              <button type="button" className={`${quietButton} text-xs`} onClick={() => setConfirmRemove(true)} disabled={busy}>
                <Trash2 size={13} aria-hidden="true" /> Remove
              </button>
            )}
          </div>
          <div aria-live="polite" className="max-w-56 text-center">
            {error && !preview && <p className="text-sm font-semibold text-burgundy">{error}</p>}
          </div>
        </>
      )}

      <Modal open={preview !== null} onClose={closePreview} title="Your new profile picture" size="narrow">
        {preview && (
          <div className="space-y-4">
            <div className="flex justify-center">
              <span className="relative block h-48 w-48 overflow-hidden rounded-full ring-4 ring-ivory">
                <Image src={preview} alt="Preview of your new profile picture" fill sizes="192px" unoptimized className="object-cover object-[50%_40%]" />
              </span>
            </div>
            <p className="text-center text-sm text-muted">
              It is cropped to a circle like this. The studio and clients you work with will see it.
            </p>
            <FormError message={error ?? undefined} />
            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" className={secondaryButton} onClick={() => input.current?.click()} disabled={busy}>
                Choose another
              </button>
              <Button onClick={upload} disabled={busy}>{busy ? "Uploading…" : "Save picture"}</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={confirmRemove} onClose={() => setConfirmRemove(false)} title="Remove your picture?" size="narrow">
        <p>Your initials will show instead. You can add a new picture at any time.</p>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" className={secondaryButton} onClick={() => setConfirmRemove(false)}>Keep it</button>
          <Button onClick={remove} disabled={busy}>{busy ? "Removing…" : "Remove"}</Button>
        </div>
      </Modal>
    </div>
  );
}
