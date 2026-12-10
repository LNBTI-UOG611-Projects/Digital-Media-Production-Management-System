import type { Metadata } from "next";
import ClientDetail from "@/components/manager/ClientDetail";

export const metadata: Metadata = { title: "Client | Lova Marketing" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClientDetail id={id} />;
}
