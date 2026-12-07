import type { Metadata } from "next";
import ProjectDetail from "@/components/manager/ProjectDetail";

export const metadata: Metadata = { title: "Project | Lova Marketing" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectDetail id={id} />;
}
