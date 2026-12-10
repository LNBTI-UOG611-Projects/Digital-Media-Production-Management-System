"use client";

import Link from "next/link";
import { useState } from "react";
import { Btn } from "@/components/ui/Btn";
import { apiPost } from "@/lib/apiClient";
import { useSession } from "@/lib/session";
import { ROLE_HOME } from "@/lib/auth";

/**
 * Confirms an email change from its emailed link. Asks for a click rather than confirming on load,
 * so mail scanners that open links do not use it up.
 */
export default function VerifyEmail({ token }: { token: string }) {
  const [state, setState] = useState<{ busy?: boolean; done?: string; error?: string }>({});

  async function confirm() {
    setState({ busy: true });
    try {
      const r = await apiPost<{ email: string }>("/auth/verify-email/", { token });
      setState({ done: r.email });
    } catch (e) {
      setState({ error: e instanceof Error ? e.message : "Something went wrong. Please try again." });
    }
  }

  const session = useSession(); // undefined on the server, so the first render matches
  const next = session ? { href: ROLE_HOME[session.role], label: "Go to your dashboard" } : { href: "/login", label: "Sign in" };

  return (
    <div>
      <h1 className="text-3xl font-extrabold tracking-tight text-charcoal sm:text-4xl">
        Confirm your <span className="text-burgundy">email</span>
      </h1>
      <div aria-hidden="true" className="mb-6 mt-3 h-1 w-24 rounded-full bg-burgundy" />

      {!token && <p role="alert" className="text-burgundy">This link is not complete. Open the link from the email again, or ask for a new one from your profile.</p>}

      {token && !state.done && (
        <>
          <p className="text-charcoal/80">Confirm to start using this email address for your Lova account, for signing in and for messages.</p>
          {state.error && <p role="alert" className="mt-4 rounded-xl bg-peach/40 px-4 py-3 text-sm text-burgundy">{state.error}</p>}
          <Btn className="mt-6 w-full" onClick={confirm} disabled={state.busy}>{state.busy ? "Confirming…" : "Confirm my new email"}</Btn>
        </>
      )}

      {state.done && (
        <p role="status" className="text-charcoal">
          Your email address is now <strong className="break-all">{state.done}</strong>. Use it the next time you sign in.
        </p>
      )}

      <p className="mt-6 text-center">
        <Link href={next.href} className="font-bold text-burgundy underline-offset-2 hover:underline">{next.label}</Link>
      </p>
    </div>
  );
}
