import type { UserRole } from "@/lib/types/users";

const STYLE: Record<UserRole, string> = {
  owner: "bg-burgundy text-white",
  manager: "bg-wine text-white",
  employee: "bg-peach text-charcoal",
  freelancer: "border border-gold bg-gold/15 text-charcoal",
  client: "border border-line bg-white text-charcoal",
};

export function RolePill({ role, label }: { role: UserRole; label: string }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${STYLE[role]}`}>{label}</span>;
}

export function AccountStatus({ status }: { status: string }) {
  const active = status === "active";
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm ${active ? "text-charcoal" : "font-semibold text-burgundy"}`}>
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${active ? "bg-gold" : "bg-burgundy"}`} />
      <span className="capitalize">{status}</span>
    </span>
  );
}
