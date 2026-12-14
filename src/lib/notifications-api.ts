import { NextResponse } from "next/server";
import { z } from "zod";
import type {
  NotificationChannel,
  NotificationStatus,
} from "@/generated/prisma/client";
import {
  apiJsonSuccess,
  extractPaginationMeta,
  parseBooleanQueryParam,
  parsePositiveIntQueryParam,
} from "@/lib/api-helpers";
import { parseValidatedJsonBody } from "@/lib/ai-api";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { handleApiError, ValidationError } from "@/lib/errors";
import type { PaginatedResult } from "@/types";

export type NotificationMutationScope = "read" | "read-all" | "preferences";

export const NOTIFICATION_RATE_LIMITS: Record<
  NotificationMutationScope,
  { maxAttempts: number; windowMs: number; blockDurationMs: number }
> = {
  read: {
    maxAttempts: 60,
    windowMs: 60 * 1000,
    blockDurationMs: 60 * 1000,
  },
  "read-all": {
    maxAttempts: 15,
    windowMs: 60 * 1000,
    blockDurationMs: 2 * 60 * 1000,
  },
  preferences: {
    maxAttempts: 20,
    windowMs: 60 * 1000,
    blockDurationMs: 2 * 60 * 1000,
  },
};

const NOTIFICATION_ID_REGEX = /^[a-z0-9]{20,36}$/;

const ALLOWED_LIST_QUERY_KEYS = new Set([
  "page",
  "pageSize",
  "status",
  "channel",
  "unreadOnly",
]);

const notificationStatusQuerySchema = z.enum([
  "PENDING",
  "SENT",
  "FAILED",
  "READ",
]);

const notificationChannelQuerySchema = z.enum([
  "EMAIL",
  "SMS",
  "IN_APP",
  "PUSH",
]);

export const emptyMutationBodySchema = z.object({}).strict();

export const updateNotificationPreferenceBodySchema = z
  .object({
    emailEnabled: z.boolean().optional(),
    smsEnabled: z.boolean().optional(),
    inAppEnabled: z.boolean().optional(),
    pushEnabled: z.boolean().optional(),
    digestFrequency: z.enum(["IMMEDIATE", "DAILY", "WEEKLY"]).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one notification preference field to update.",
  });

const SAFE_PUBLIC_METADATA_KEYS = new Set([
  "complaintNumber",
  "eventType",
  "status",
  "previousStatus",
  "newStatus",
  "priority",
  "previousPriority",
  "reassigned",
]);

export interface PublicNotificationDto {
  id: string;
  complaintId: string | null;
  channel: NotificationChannel;
  status: NotificationStatus;
  title: string;
  message: string;
  metadata: Record<string, string | number | boolean> | null;
  sentAt: Date | null;
  readAt: Date | null;
  createdAt: Date;
}

export interface PublicNotificationPreferenceDto {
  emailEnabled: boolean;
  smsEnabled: boolean;
  inAppEnabled: boolean;
  pushEnabled: boolean;
  digestFrequency: string;
  updatedAt: Date;
}

export function validateNotificationIdParam(id: string): string {
  const trimmed = id.trim();
  if (!NOTIFICATION_ID_REGEX.test(trimmed)) {
    throw new ValidationError("Invalid notification ID format.", [
      { field: "id", message: "Notification ID must be a valid CUID identifier." },
    ]);
  }
  return trimmed;
}

export function parseListNotificationsQuery(url: string): {
  page: number;
  pageSize: number;
  status?: NotificationStatus;
  channel?: NotificationChannel;
  unreadOnly?: boolean;
} {
  const { searchParams } = new URL(url);

  for (const key of searchParams.keys()) {
    if (!ALLOWED_LIST_QUERY_KEYS.has(key)) {
      throw new ValidationError(`Unsupported query parameter "${key}".`, [
        { field: key, message: `Query parameter "${key}" is not supported.` },
      ]);
    }
  }

  const page = parsePositiveIntQueryParam(searchParams.get("page"), "page") ?? 1;
  const pageSize =
    parsePositiveIntQueryParam(searchParams.get("pageSize"), "pageSize") ?? 20;

  if (pageSize > 50) {
    throw new ValidationError('Query parameter "pageSize" cannot exceed 50.', [
      { field: "pageSize", message: "pageSize must be between 1 and 50." },
    ]);
  }

  const rawStatus = searchParams.get("status");
  let status: NotificationStatus | undefined;
  if (rawStatus !== null && rawStatus.trim() !== "") {
    const parsedStatus = notificationStatusQuerySchema.safeParse(rawStatus.trim());
    if (!parsedStatus.success) {
      throw new ValidationError('Invalid value for query parameter "status".', [
        {
          field: "status",
          message: "Expected one of PENDING, SENT, FAILED, or READ.",
        },
      ]);
    }
    status = parsedStatus.data;
  }

  const rawChannel = searchParams.get("channel");
  let channel: NotificationChannel | undefined;
  if (rawChannel !== null && rawChannel.trim() !== "") {
    const parsedChannel = notificationChannelQuerySchema.safeParse(
      rawChannel.trim()
    );
    if (!parsedChannel.success) {
      throw new ValidationError('Invalid value for query parameter "channel".', [
        {
          field: "channel",
          message: "Expected one of IN_APP, EMAIL, SMS, or PUSH.",
        },
      ]);
    }
    channel = parsedChannel.data;
  }

  const unreadOnly = parseBooleanQueryParam(
    searchParams.get("unreadOnly"),
    "unreadOnly"
  );

  return {
    page,
    pageSize,
    status,
    channel,
    unreadOnly,
  };
}

export async function parseNotificationJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  options: { allowEmpty?: boolean; maxBytes?: number } = {}
): Promise<T> {
  const maxBytes = options.maxBytes ?? 8192;
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const parsedLength = Number(contentLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new ValidationError("Request payload exceeds maximum allowed size.");
    }
  }

  const contentType = request.headers.get("content-type");
  if (
    contentType &&
    !contentType.toLowerCase().includes("application/json") &&
    !options.allowEmpty
  ) {
    throw new ValidationError('Content-Type must be "application/json".');
  }

  return parseValidatedJsonBody(request, schema, {
    allowEmpty: options.allowEmpty,
  });
}

export async function enforceNotificationMutationRateLimit(
  scope: NotificationMutationScope,
  userId: string,
  ipAddress?: string
): Promise<{ remaining: number; resetAt: Date }> {
  const config = NOTIFICATION_RATE_LIMITS[scope];

  if (ipAddress) {
    await consumeRateLimit({
      key: `notification:${scope}:ip:${ipAddress}`,
      maxAttempts: config.maxAttempts * 2,
      windowMs: config.windowMs,
      blockDurationMs: config.blockDurationMs,
    });
  }

  return consumeRateLimit({
    key: `notification:${scope}:user:${userId}`,
    maxAttempts: config.maxAttempts,
    windowMs: config.windowMs,
    blockDurationMs: config.blockDurationMs,
  });
}

export function toPublicNotificationDto(notification: {
  id: string;
  complaintId: string | null;
  channel: NotificationChannel;
  status: NotificationStatus;
  title: string;
  message: string;
  metadata: unknown;
  sentAt: Date | null;
  readAt: Date | null;
  createdAt: Date;
}): PublicNotificationDto {
  let publicMetadata: Record<string, string | number | boolean> | null = null;
  if (
    notification.metadata &&
    typeof notification.metadata === "object" &&
    !Array.isArray(notification.metadata)
  ) {
    const filtered: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(
      notification.metadata as Record<string, unknown>
    )) {
      if (
        SAFE_PUBLIC_METADATA_KEYS.has(key) &&
        (typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean")
      ) {
        filtered[key] = value;
      }
    }
    if (Object.keys(filtered).length > 0) {
      publicMetadata = filtered;
    }
  }

  return {
    id: notification.id,
    complaintId: notification.complaintId,
    channel: notification.channel,
    status: notification.status,
    title: notification.title,
    message: notification.message,
    metadata: publicMetadata,
    sentAt: notification.sentAt,
    readAt: notification.readAt,
    createdAt: notification.createdAt,
  };
}

export function toPublicNotificationPreferenceDto(pref: {
  emailEnabled: boolean;
  smsEnabled: boolean;
  inAppEnabled: boolean;
  pushEnabled: boolean;
  digestFrequency: string;
  updatedAt: Date;
}): PublicNotificationPreferenceDto {
  return {
    emailEnabled: pref.emailEnabled,
    smsEnabled: pref.smsEnabled,
    inAppEnabled: pref.inAppEnabled,
    pushEnabled: pref.pushEnabled,
    digestFrequency: pref.digestFrequency,
    updatedAt: pref.updatedAt,
  };
}

export function notificationApiSuccess<T>(
  data: T,
  requestId: string,
  options: {
    status?: number;
    paginated?: PaginatedResult<unknown>;
    rateLimit?: { remaining: number; resetAt: Date };
  } = {}
): NextResponse {
  const response = apiJsonSuccess(data, requestId, {
    status: options.status,
    pagination: options.paginated
      ? extractPaginationMeta(options.paginated)
      : undefined,
    cacheControl: "no-store",
  });

  if (options.rateLimit) {
    response.headers.set(
      "X-RateLimit-Remaining",
      String(options.rateLimit.remaining)
    );
    response.headers.set(
      "X-RateLimit-Reset",
      options.rateLimit.resetAt.toISOString()
    );
  }

  return response;
}

export function handleNotificationApiError(
  error: unknown,
  requestId: string
): NextResponse {
  const response = handleApiError(error, requestId);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
