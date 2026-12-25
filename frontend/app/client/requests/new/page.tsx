import { Suspense } from "react";
import { PageHeader } from "@/components/portal/ui";
import RequestForm from "./RequestForm";

export default function NewRequestPage() {
  return (
    <>
      <PageHeader
        title="New request"
      />
      {/* RequestForm reads ?package= from the URL, so it renders in the browser. */}
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl border border-line bg-white" />}>
        <RequestForm />
      </Suspense>
    </>
  );
}
