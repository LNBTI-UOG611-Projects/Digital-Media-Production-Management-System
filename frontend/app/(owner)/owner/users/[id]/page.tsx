import { Suspense } from "react";
import UserDetail from "@/components/owner/users/UserDetail";
import { PageLoading } from "@/components/shared/PageStatus";

// /owner/users/<id>
export default function UserPage() {
  return (
    <Suspense fallback={<PageLoading label="Loading user" />}>
      <UserDetail />
    </Suspense>
  );
}
