import type { Metadata } from "next";
import QuotationsPage from "@/components/manager/QuotationsPage";

export const metadata: Metadata = { title: "Quotations | Lova Marketing" };

export default function Page() {
  return <QuotationsPage />;
}
