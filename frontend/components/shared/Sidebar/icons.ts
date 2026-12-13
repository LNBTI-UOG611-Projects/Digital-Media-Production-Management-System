import {
  Banknote, BadgeCheck, CalendarDays, ChartColumn, Circle, ClipboardList, FileText, FolderKanban, Handshake, Images, Inbox,
  LayoutDashboard, Mail, Package, Receipt, ScrollText, Search, Send, Star, TrendingUp, Upload, UserRound, Users,
  UserX, Wallet, type LucideIcon,
} from "lucide-react";

/** Icons the nav config can name. Add an icon here before using its name in lib/nav-config.ts. */
export const icons: Record<string, LucideIcon> = {
  Banknote, BadgeCheck, CalendarDays, ChartColumn, ClipboardList, FileText, FolderKanban, Handshake, Images, Inbox,
  LayoutDashboard, Mail, Package, Receipt, ScrollText, Search, Send, Star, TrendingUp, Upload, UserRound, Users,
  UserX, Wallet,
};

export const FallbackIcon = Circle;
