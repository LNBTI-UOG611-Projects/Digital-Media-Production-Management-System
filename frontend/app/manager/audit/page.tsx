import type { Metadata } from "next";
import AuditPage from "@/components/manager/AuditPage";

export const metadata: Metadata = { title: "Audit log | Lova Marketing" };

export default function Page() {
  return <AuditPage />;
}
