import type { Metadata } from "next";
import { Suspense } from "react";
import AuthShell from "@/components/auth/AuthShell";
import VerifyEmail from "@/components/auth/VerifyEmail";

export const metadata: Metadata = { title: "Confirm email | Lova Marketing" };

type SearchParams = Promise<{ token?: string | string[] }>;

/** Opened from the link emailed when someone changes their email address on the profile page. */
export default function VerifyEmailPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AuthShell>
      {/* The token comes from the URL, so only this part waits for the request; the shell is prerendered. */}
      <Suspense fallback={<div aria-busy="true" className="h-48 animate-pulse rounded-xl bg-ivory" />}>
        <VerifyEmailWithToken searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function VerifyEmailWithToken({ searchParams }: { searchParams: SearchParams }) {
  const { token } = await searchParams;
  return <VerifyEmail token={typeof token === "string" ? token : ""} />;
}
