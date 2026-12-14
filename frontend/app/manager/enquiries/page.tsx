import type { Metadata } from "next";
import { Suspense } from "react";
import EnquiriesPage from "@/components/owner/enquiries/EnquiriesPage";
import { PageLoading } from "@/components/shared/PageStatus";

export const metadata: Metadata = { title: "Booking requests | Lova Marketing" };

export default function Page() {
  return (
    <Suspense fallback={<PageLoading label="Loading requests" />}>
      <EnquiriesPage role="manager" />
    </Suspense>
  );
}
