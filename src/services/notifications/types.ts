export type NotificationChannel = "EMAIL" | "SMS" | "IN_APP" | "PUSH";

export interface NotificationPayload {
  recipientId: string;
  channel: NotificationChannel;
  subject?: string;
  message: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface NotificationDispatchResult {
  dispatched: boolean;
  channel: NotificationChannel;
  providerMessageId?: string;
}

export interface NotificationService {
  send(payload: NotificationPayload): Promise<NotificationDispatchResult>;
}
