
import { Suspense } from "react";
import EnquiriesPage from "@/components/owner/enquiries/EnquiriesPage";
import { PageLoading } from "@/components/shared/PageStatus";

export default function Page() {
  return (
    <Suspense fallback={<PageLoading label="Loading enquiries" />}>
      <EnquiriesPage role="owner" />
    </Suspense>
  );
}
