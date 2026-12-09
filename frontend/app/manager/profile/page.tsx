import type { Metadata } from "next";
import ProfilePage from "@/components/account/ProfilePage";

export const metadata: Metadata = { title: "Profile & settings | Lova Marketing" };

export default function Page() {
  return <ProfilePage />;
}
