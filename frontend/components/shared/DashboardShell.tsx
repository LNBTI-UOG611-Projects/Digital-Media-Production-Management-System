// components/shared/DashboardShell.tsx
import Image from "next/image";
import Sidebar from "./Sidebar/Sidebar";
import { getNavigation } from "@/lib/navigation";
import type { Role } from "@/lib/types/nav";

type Props = {
  role: Role;
  user?: { name: string; roleLabel: string };
  children: React.ReactNode;
};

export default async function DashboardShell({ role, user, children }: Props) {
  const items = await getNavigation(role);

  return (
    <div className="flex min-h-screen bg-ivory text-charcoal">
      <Sidebar
        items={items}
        logo={
          <Image
            src="/lova-mark.png"
            alt="Lova"
            width={110}
            height={28}
            priority
          />
        }
        footer={
          user && (
            <div className="text-sm">
              <p className="font-medium text-ivory">{user.name}</p>
              <p className="text-xs capitalize text-peach">{user.roleLabel}</p>
            </div>
          )
        }
      />
      <main className="min-w-0 flex-1 p-6 pt-16 md:p-8">{children}</main>
    </div>
  );
}