import type { Metadata } from "next";
import InvoiceDetail from "@/components/manager/InvoiceDetail";

export const metadata: Metadata = { title: "Invoice | Lova Marketing" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InvoiceDetail id={id} />;
}
