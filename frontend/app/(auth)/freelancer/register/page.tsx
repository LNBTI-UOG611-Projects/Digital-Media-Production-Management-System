import type { Metadata } from "next";
import Link from "next/link";
import AuthShell from "@/components/auth/AuthShell";
import FreelancerRegisterForm from "@/components/auth/FreelancerRegisterForm";

export const metadata: Metadata = { title: "Join our crew | Lova Marketing" };

export default function FreelancerRegisterPage() {
  return (
    <AuthShell wide>
      <h1 className="text-4xl font-extrabold tracking-tight text-charcoal sm:text-5xl">
        Join our <span className="text-burgundy">crew</span>
      </h1>
      <p className="mt-2 text-lg text-charcoal/80">
        Photographers, videographers, editors and more: apply to work on our shoots as a freelancer.
      </p>
      <div aria-hidden="true" className="mb-6 mt-3 h-1 w-24 rounded-full bg-burgundy" />

      <FreelancerRegisterForm />

      <div className="my-5 flex items-center gap-3 text-sm text-muted">
        <span aria-hidden="true" className="h-px flex-1 bg-line" />
        or
        <span aria-hidden="true" className="h-px flex-1 bg-line" />
      </div>
      <p className="text-center text-charcoal">
        Already applied?{" "}
        <Link href="/login" className="font-bold text-burgundy underline-offset-2 hover:underline">Sign in</Link>
      </p>
      <p className="mt-3 text-center text-sm text-muted">
        Looking to hire us instead?{" "}
        <Link href="/register" className="font-semibold text-burgundy underline-offset-2 hover:underline">Create a client account</Link>
      </p>
    </AuthShell>
  );
}
