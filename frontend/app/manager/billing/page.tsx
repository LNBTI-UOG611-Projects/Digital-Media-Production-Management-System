import type { Metadata } from "next";
import BillingPage from "@/components/manager/BillingPage";

export const metadata: Metadata = { title: "Billing | Lova Marketing" };

export default function Page() {
  return <BillingPage />;
}
