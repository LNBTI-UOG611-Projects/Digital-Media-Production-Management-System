import { Suspense } from "react";
import { PageHeader } from "@/components/portal/ui";
import RequestForm from "./RequestForm";

export default function NewRequestPage() {
  return (
    <>
      <PageHeader
        title="New request"
        subtitle="Book a service, ask for a quotation or just send us a question. Tell us about your project and we will reply within one working day."
      />
      {/* RequestForm reads ?package= from the URL, so it renders in the browser. */}
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl border border-line bg-white" />}>
        <RequestForm />
      </Suspense>
    </>
  );
}
