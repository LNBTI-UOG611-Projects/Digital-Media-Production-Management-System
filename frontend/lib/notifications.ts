// Notifications API (backend/apps/notifications): the bell in every portal.

import { api } from "./api";

export type Notification = { id: number; kind: string; title: string; message: string; link: string; is_read: boolean; created_at: string };

export const getNotifications = () => api<{ count: number; results: Notification[] }>("/notifications/?page_size=10");
export const getUnreadCount = () => api<{ unread: number }>("/notifications/unread-count/");
export const markAllRead = () => api<{ updated: number }>("/notifications/read-all/", { method: "POST" });
