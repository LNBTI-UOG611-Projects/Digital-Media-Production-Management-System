import type { Metadata } from "next";
import { Suspense } from "react";
import JobBoardPage from "@/components/manager/JobBoardPage";

export const metadata: Metadata = { title: "Job board | Lova Marketing" };

export default function Page() {
  // The page reads ?post=1 from the address, which needs a Suspense boundary.
  return (
    <Suspense fallback={null}>
      <JobBoardPage />
    </Suspense>
  );
}
