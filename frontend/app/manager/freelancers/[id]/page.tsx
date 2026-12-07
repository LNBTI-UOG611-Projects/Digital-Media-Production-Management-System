import type { Metadata } from "next";
import FreelancerDetail from "@/components/manager/FreelancerDetail";

export const metadata: Metadata = { title: "Freelancer | Lova Marketing" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FreelancerDetail id={id} />;
}
