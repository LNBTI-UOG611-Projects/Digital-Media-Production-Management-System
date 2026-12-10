import type { Metadata } from "next";
import RatingsPage from "@/components/manager/RatingsPage";

export const metadata: Metadata = { title: "Ratings | Lova Marketing" };

export default function Page() {
  return <RatingsPage />;
}
