import PortalShell, { Icon, type NavItem } from "@/components/portal/PortalShell";
import ChatWidget from "@/components/chatbot/ChatWidget";

const nav: NavItem[] = [
  { href: "/client", label: "Dashboard", icon: <Icon d={["M3 12l9-8 9 8", "M5 10v10h14V10"]} /> },
  { href: "/client/projects", label: "My projects", icon: <Icon d={["M4 6h16v12H4z", "M10 9l5 3-5 3z"]} /> },
  { href: "/client/requests/new", label: "New request", icon: <Icon d={["M12 5v14", "M5 12h14"]} /> },
  { href: "/client/quotations", label: "Quotations", icon: <Icon d={["M7 3h8l4 4v14H7z", "M15 3v4h4", "M10 12h6", "M10 16h6"]} /> },
  { href: "/client/invoices", label: "Invoices", icon: <Icon d={["M3 7h18v10H3z", "M3 11h18", "M7 15h3"]} /> },
  { href: "/client/support", label: "Help & chat", icon: <Icon d={["M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z"]} /> },
];

export const metadata = { title: "Client portal | Lova Studio" };

export default function ClientLayout({ children }: LayoutProps<"/client">) {
  return (
    <PortalShell title="Client portal" nav={nav} requireRole="client">
      {children}
      <ChatWidget />
    </PortalShell>
  );
}
