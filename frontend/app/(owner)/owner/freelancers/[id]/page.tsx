import { Suspense } from "react";
import FreelancerDetail from "@/components/owner/freelancers/FreelancerDetail";
import { PageLoading } from "@/components/shared/PageStatus";

// /owner/freelancers/<id>
export default function FreelancerPage() {
  return (
    <Suspense fallback={<PageLoading label="Loading freelancer" />}>
      <FreelancerDetail />
    </Suspense>
  );
}
