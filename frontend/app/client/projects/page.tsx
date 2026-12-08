import { Suspense } from "react";
import { PageHeader } from "@/components/portal/ui";
import ProjectsView from "./ProjectsView";

export default function ClientProjectsPage() {
  return (
    <>
      <PageHeader title="My projects" subtitle="Track progress, review proofs, approve scripts and rate your crew." />
      {/* ProjectsView reads ?id= from the URL, so it renders in the browser. */}
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl border border-line bg-white" />}>
        <ProjectsView />
      </Suspense>
    </>
  );
}
