import { Suspense } from "react";
import ProjectCostingDetail from "@/components/owner/projects/ProjectCostingDetail";
import { PageLoading } from "@/components/shared/PageStatus";

// /owner/projects/<id>
export default function ProjectCostingPage() {
  return (
    <Suspense fallback={<PageLoading label="Loading project" />}>
      <ProjectCostingDetail />
    </Suspense>
  );
}
