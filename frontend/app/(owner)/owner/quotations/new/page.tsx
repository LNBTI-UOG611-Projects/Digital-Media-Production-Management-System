import { Suspense } from "react";
import NewQuotation from "@/components/owner/quotations/NewQuotation";
import { PageLoading } from "@/components/shared/PageStatus";

// /owner/quotations/new?enquiry=<id>  (without ?enquiry the owner picks an enquiry or quotes a client directly)
export default function NewQuotationPage() {
  return (
    <Suspense fallback={<PageLoading label="Loading the quotation builder" />}>
      <NewQuotation />
    </Suspense>
  );
}
