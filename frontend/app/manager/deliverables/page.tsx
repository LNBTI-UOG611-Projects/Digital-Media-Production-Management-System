import type { Metadata } from "next";
import DeliverablesPage from "@/components/manager/DeliverablesPage";

export const metadata: Metadata = { title: "Deliverables | Lova Marketing" };

export default function Page() {
  return <DeliverablesPage />;
}
