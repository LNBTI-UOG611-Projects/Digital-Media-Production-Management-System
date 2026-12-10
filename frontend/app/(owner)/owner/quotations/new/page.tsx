import { Suspense } from "react";
import NewQuotation from "@/components/owner/quotations/NewQuotation";
import { PageLoading } from "@/components/shared/PageStatus";

// /owner/quotations/new?enquiry=<id>  (without ?enquiry the owner first picks an enquiry)
export default function NewQuotationPage() {
  return (
    <Suspense fallback={<PageLoading label="Loading the quotation builder" />}>
      <NewQuotation />
    </Suspense>
  );
}
