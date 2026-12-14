import type { Metadata } from "next";
import { Suspense } from "react";
import BookingsPage from "@/components/manager/BookingsPage";
import { Loading } from "@/components/ui/State";

export const metadata: Metadata = { title: "Bookings | Lova Marketing" };

// Suspense: the page reads ?id= (from notification links) with useSearchParams.
export default function Page() {
  return (
    <Suspense fallback={<Loading />}>
      <BookingsPage />
    </Suspense>
  );
}
