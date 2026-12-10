import type { Metadata } from "next";
import ManagerDashboard from "@/components/manager/ManagerDashboard";

export const metadata: Metadata = { title: "Manager dashboard | Lova Marketing" };

export default function ManagerDashboardPage() {
  return <ManagerDashboard />;
}
