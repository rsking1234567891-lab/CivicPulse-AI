import type { PaginationMeta } from "@/features/administration/module6-types";

export type NotificationChannel = "EMAIL" | "SMS" | "IN_APP" | "PUSH";
export type NotificationStatus = "PENDING" | "SENT" | "FAILED" | "READ";
export type NotificationDigestFrequency = "IMMEDIATE" | "DAILY" | "WEEKLY";

export interface PublicNotificationItem {
  id: string;
  complaintId: string | null;
  channel: NotificationChannel;
  status: NotificationStatus;
  title: string;
  message: string;
  metadata: Record<string, string | number | boolean> | null;
  sentAt: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface PublicNotificationPreferences {
  emailEnabled: boolean;
  smsEnabled: boolean;
  inAppEnabled: boolean;
  pushEnabled: boolean;
  digestFrequency: NotificationDigestFrequency;
  updatedAt: string;
}

export interface ListNotificationsParams {
  page?: number;
  pageSize?: number;
  status?: NotificationStatus;
  channel?: NotificationChannel;
  unreadOnly?: boolean;
}

export interface NotificationListResult {
  notifications: PublicNotificationItem[];
  pagination: PaginationMeta | null;
}

export interface UpdateNotificationPreferencesPayload {
  emailEnabled?: boolean;
  smsEnabled?: boolean;
  inAppEnabled?: boolean;
  pushEnabled?: boolean;
  digestFrequency?: NotificationDigestFrequency;
}
