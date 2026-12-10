import type { Metadata } from "next";
import EquipmentPage from "@/components/manager/EquipmentPage";

export const metadata: Metadata = { title: "Equipment | Lova Marketing" };

export default function Page() {
  return <EquipmentPage />;
}
