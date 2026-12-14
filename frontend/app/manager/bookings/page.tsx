import type { Metadata } from "next";
import BookingsPage from "@/components/manager/BookingsPage";

export const metadata: Metadata = { title: "Bookings | Lova Marketing" };

export default function Page() {
  return <BookingsPage />;
}
