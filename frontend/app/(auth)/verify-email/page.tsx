import type { Metadata } from "next";
import AuthShell from "@/components/auth/AuthShell";
import VerifyEmail from "@/components/auth/VerifyEmail";

export const metadata: Metadata = { title: "Confirm email | Lova Marketing" };

/** Opened from the link emailed when someone changes their email address on the profile page. */
export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  return (
    <AuthShell>
      <VerifyEmail token={typeof token === "string" ? token : ""} />
    </AuthShell>
  );
}
