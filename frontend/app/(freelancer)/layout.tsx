import DashboardShell from "@/components/shared/DashboardShell";

export default function FreelancerLayout({ children }: { children: React.ReactNode }) {
  return <DashboardShell role="freelancer">{children}</DashboardShell>;
}
