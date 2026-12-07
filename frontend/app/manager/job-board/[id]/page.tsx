import type { Metadata } from "next";
import OpenRoleDetail from "@/components/manager/OpenRoleDetail";

export const metadata: Metadata = { title: "Open role | Lova Marketing" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OpenRoleDetail id={id} />;
}
