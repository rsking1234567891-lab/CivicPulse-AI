import { ApiClientError, getFriendlyApiErrorMessage } from "@/features/administration/api";
import type { PaginationMeta } from "@/features/administration/module6-types";
import type { ApiResponse } from "@/types";
import type {
  ListNotificationsParams,
  NotificationListResult,
  PublicNotificationItem,
  PublicNotificationPreferences,
  UpdateNotificationPreferencesPayload,
} from "./types";

export const NOTIFICATIONS_UPDATED_EVENT = "civicpulse:notifications-updated";

export function emitNotificationsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT));
  }
}

export function getNotificationErrorMessage(
  error: unknown,
  fallback = "Unable to process notification request. Please try again."
): string {
  if (error instanceof ApiClientError && error.statusCode === 429) {
    return "Too many notification requests. Please wait a moment and try again.";
  }
  return getFriendlyApiErrorMessage(error, fallback);
}

async function requestNotificationJson<T>(
  url: string,
  init: RequestInit = {}
): Promise<{ data: T; pagination?: PaginationMeta }> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      ...init,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError({
      message: "Network error while contacting notification services.",
      statusCode: 0,
      code: "NETWORK_ERROR",
    });
  }

  let payload: ApiResponse<T> | null = null;
  try {
    payload = (await response.json()) as ApiResponse<T>;
  } catch {
    throw new ApiClientError({
      message:
        response.status >= 500
          ? "A server error occurred while loading notifications."
          : "Unexpected server response received.",
      statusCode: response.status,
      code: "INVALID_RESPONSE",
    });
  }

  if (!response.ok || !payload || !payload.success) {
    const errPayload = payload && !payload.success ? payload.error : undefined;
    throw new ApiClientError({
      message:
        errPayload?.message ??
        (response.status === 401
          ? "Please sign in to view notifications."
          : response.status === 403
            ? "Request origin or permission was rejected."
            : response.status === 404
              ? "Notification was not found."
              : response.status === 429
                ? "Too many attempts. Please wait before trying again."
                : response.status >= 500
                  ? "An unexpected server error occurred. Please try again later."
                  : "Notification request failed."),
      statusCode: errPayload?.statusCode ?? response.status,
      code: errPayload?.code ?? "REQUEST_FAILED",
      details: errPayload?.details,
      requestId: errPayload?.requestId,
    });
  }

  return {
    data: payload.data,
    pagination: payload.meta?.pagination,
  };
}

export async function fetchNotifications(
  params: ListNotificationsParams = {}
): Promise<NotificationListResult> {
  const sp = new URLSearchParams();
  if (params.page !== undefined) sp.set("page", String(params.page));
  if (params.pageSize !== undefined) sp.set("pageSize", String(params.pageSize));
  if (params.status) sp.set("status", params.status);
  if (params.channel) sp.set("channel", params.channel);
  if (params.unreadOnly !== undefined) sp.set("unreadOnly", String(params.unreadOnly));

  const qs = sp.toString();
  const { data, pagination } = await requestNotificationJson<{
    notifications: PublicNotificationItem[];
  }>(`/api/notifications${qs ? `?${qs}` : ""}`);

  return {
    notifications: data.notifications,
    pagination: pagination ?? null,
  };
}

export async function fetchUnreadNotificationCount(): Promise<number> {
  const { data } = await requestNotificationJson<{ unreadCount: number }>(
    "/api/notifications/unread-count"
  );
  return typeof data.unreadCount === "number" ? data.unreadCount : 0;
}

export async function markNotificationAsRead(
  notificationId: string
): Promise<PublicNotificationItem> {
  const { data } = await requestNotificationJson<{
    notification: PublicNotificationItem;
  }>(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
    method: "PATCH",
  });
  emitNotificationsUpdated();
  return data.notification;
}

export async function markAllNotificationsAsRead(): Promise<{
  updatedCount: number;
  readAt: string;
}> {
  const { data } = await requestNotificationJson<{
    updatedCount: number;
    readAt: string;
  }>("/api/notifications/read-all", {
    method: "PATCH",
  });
  emitNotificationsUpdated();
  return data;
}

export async function fetchNotificationPreferences(): Promise<PublicNotificationPreferences> {
  const { data } = await requestNotificationJson<{
    preferences: PublicNotificationPreferences;
  }>("/api/notifications/preferences");
  return data.preferences;
}

export async function updateNotificationPreferences(
  payload: UpdateNotificationPreferencesPayload
): Promise<PublicNotificationPreferences> {
  const { data } = await requestNotificationJson<{
    preferences: PublicNotificationPreferences;
  }>("/api/notifications/preferences", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  return data.preferences;
}
