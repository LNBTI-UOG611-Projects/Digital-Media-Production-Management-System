import type { Metadata } from "next";
import QuotationDetail from "@/components/manager/QuotationDetail";

export const metadata: Metadata = { title: "Quotation | Lova Marketing" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <QuotationDetail id={id} />;
}
