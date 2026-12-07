import type { Metadata } from "next";
import FreelancersPage from "@/components/manager/FreelancersPage";

export const metadata: Metadata = { title: "Freelancers | Lova Marketing" };

export default function Page() {
  return <FreelancersPage />;
}
