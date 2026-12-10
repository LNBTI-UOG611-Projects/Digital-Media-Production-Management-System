import type { Metadata } from "next";
import ClientsPage from "@/components/manager/ClientsPage";

export const metadata: Metadata = { title: "Clients | Lova Marketing" };

export default function Page() {
  return <ClientsPage />;
}
