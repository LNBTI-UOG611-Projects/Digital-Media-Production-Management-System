"use client";

import { useRouter } from "next/navigation";
import { clearSession } from "@/lib/api";

/** Forgets the saved tokens on this device and returns to the sign-in page. */
export default function LogoutButton({ className = "" }: { className?: string }) {
  const router = useRouter();

  function logout() {
    clearSession();
    router.replace("/login");
  }

  return (
    <button
      type="button"
      onClick={logout}
      className={`rounded-md border border-burgundy px-3 py-2 text-sm font-semibold text-burgundy hover:bg-ivory focus:outline-none focus-visible:ring-2 focus-visible:ring-burgundy ${className}`}
    >
      Log out
    </button>
  );
}
