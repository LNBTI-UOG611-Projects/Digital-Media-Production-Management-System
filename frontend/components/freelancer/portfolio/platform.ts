import { FolderOpen, Image, Link2, Video, type LucideIcon } from "lucide-react";

const PLATFORMS: { match: RegExp; name: string; icon: LucideIcon }[] = [
  { match: /(^|\.)youtube\.com$|(^|\.)youtu\.be$/, name: "YouTube", icon: Video },
  { match: /(^|\.)vimeo\.com$/, name: "Vimeo", icon: Video },
  { match: /(^|\.)instagram\.com$/, name: "Instagram", icon: Image },
  { match: /(^|\.)behance\.net$/, name: "Behance", icon: Image },
  { match: /(^|\.)flickr\.com$/, name: "Flickr", icon: Image },
  { match: /(^|\.)drive\.google\.com$|(^|\.)dropbox\.com$|(^|\.)onedrive\.live\.com$/, name: "Shared folder", icon: FolderOpen },
];

/** Where a link points, for a label and an icon. */
export function platformOf(link: string): { name: string; host: string; icon: LucideIcon } {
  let host = "";
  try {
    host = new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return { name: "Link", host: link, icon: Link2 };
  }
  const p = PLATFORMS.find((x) => x.match.test(host));
  return { name: p?.name ?? host, host, icon: p?.icon ?? Link2 };
}
