import type { Metadata } from "next";
import NotificationsPage from "@/components/notifications/NotificationsPage";

export const metadata: Metadata = { title: "Notifications | Lova Marketing" };

export default function Page() {
  return <NotificationsPage />;
}
