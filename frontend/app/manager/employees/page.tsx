import type { Metadata } from "next";
import EmployeesPage from "@/components/manager/EmployeesPage";

export const metadata: Metadata = { title: "Employees | Lova Marketing" };

export default function Page() {
  return <EmployeesPage />;
}
