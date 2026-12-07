import type { Metadata } from "next";
import SchedulePage from "@/components/manager/SchedulePage";

export const metadata: Metadata = { title: "Schedule | Lova Marketing" };

export default function Page() {
  return <SchedulePage />;
}
