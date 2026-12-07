import type { Metadata } from "next";
import ProjectsPage from "@/components/manager/ProjectsPage";

export const metadata: Metadata = { title: "Projects | Lova Marketing" };

export default function Page() {
  return <ProjectsPage />;
}
