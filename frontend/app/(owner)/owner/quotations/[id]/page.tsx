import { Suspense } from "react";
import QuotationView from "@/components/owner/quotations/QuotationView";
import { PageLoading } from "@/components/shared/PageStatus";

// /owner/quotations/<id>
export default function QuotationPage() {
  return (
    <Suspense fallback={<PageLoading label="Loading quotation" />}>
      <QuotationView />
    </Suspense>
  );
}
