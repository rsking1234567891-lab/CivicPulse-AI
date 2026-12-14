import { z } from "zod";
import type {
  NotificationChannel,
  NotificationStatus,
  Prisma,
  PrismaClient,
} from "@/generated/prisma/client";
import {
  AuthorizationError,
  createPaginatedResult,
  executeDbOperation,
  getPrismaClient,
  NotFoundError,
  resolvePaginationParams,
  ValidationError,
  withTransaction,
  type DbClient,
} from "@/lib";
import type { PaginationParams } from "@/types";
import { AuditService } from "./audit.service";

const createNotificationSchema = z.object({
  userId: z.string().min(1),
  complaintId: z.string().min(1).optional(),
  channel: z.enum(["EMAIL", "SMS", "IN_APP", "PUSH"]),
  title: z.string().trim().min(2).max(160),
  message: z.string().trim().min(2).max(2000),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const listNotificationsSchema = z.object({
  page: z.number().int().positive().optional(),
  pageSize: z.number().int().positive().max(100).optional(),
  status: z.enum(["PENDING", "SENT", "FAILED", "READ"]).optional(),
  channel: z.enum(["EMAIL", "SMS", "IN_APP", "PUSH"]).optional(),
  unreadOnly: z.boolean().optional(),
});

const updatePreferenceSchema = z
  .object({
    emailEnabled: z.boolean().optional(),
    smsEnabled: z.boolean().optional(),
    inAppEnabled: z.boolean().optional(),
    pushEnabled: z.boolean().optional(),
    digestFrequency: z.enum(["IMMEDIATE", "DAILY", "WEEKLY"]).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one notification preference field must be provided.",
  });

const SAFE_METADATA_BLOCKLIST = new Set([
  "password",
  "passwordHash",
  "token",
  "secret",
  "smtpPassword",
  "apiKey",
  "rawPayload",
]);

export const NOTIFICATION_PUBLIC_SELECT = {
  id: true,
  userId: true,
  complaintId: true,
  channel: true,
  status: true,
  title: true,
  message: true,
  metadata: true,
  sentAt: true,
  readAt: true,
  createdAt: true,
} as const;

export const NOTIFICATION_PREFERENCE_SELECT = {
  id: true,
  userId: true,
  emailEnabled: true,
  smsEnabled: true,
  inAppEnabled: true,
  pushEnabled: true,
  digestFrequency: true,
  updatedAt: true,
} as const;

export type CreateNotificationInput = z.infer<typeof createNotificationSchema>;
export type ListUserNotificationsInput = Partial<PaginationParams> & {
  status?: NotificationStatus;
  channel?: NotificationChannel;
  unreadOnly?: boolean;
};
export type UpdateNotificationPreferenceInput = z.infer<typeof updatePreferenceSchema>;

export function sanitizeNotificationMetadata(
  metadata?: Record<string, unknown>
): Record<string, unknown> | undefined {
  if (!metadata) {
    return undefined;
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (SAFE_METADATA_BLOCKLIST.has(key)) {
      continue;
    }
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      sanitized[key] = value;
    }
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

export class NotificationService {
  private readonly auditService: AuditService;

  constructor(private readonly db: PrismaClient = getPrismaClient()) {
    this.auditService = new AuditService(db);
  }

  async createNotification(
    input: CreateNotificationInput,
    client: DbClient = this.db
  ) {
    const parsed = createNotificationSchema.parse(input);
    const sanitizedMetadata = sanitizeNotificationMetadata(parsed.metadata);

    return executeDbOperation(
      () =>
        client.notification.create({
          data: {
            userId: parsed.userId,
            complaintId: parsed.complaintId,
            channel: parsed.channel as NotificationChannel,
            status: (parsed.channel === "IN_APP" ? "SENT" : "PENDING") as NotificationStatus,
            title: parsed.title,
            message: parsed.message,
            metadata: sanitizedMetadata as Prisma.InputJsonValue | undefined,
            sentAt: parsed.channel === "IN_APP" ? new Date() : null,
          },
          select: NOTIFICATION_PUBLIC_SELECT,
        }),
      "Notification"
    );
  }

  /**
   * Best-effort check to avoid dispatching duplicate notifications for the same domain event.
   * Because Notification does not enforce a DB-level unique index on metadata.eventKey,
   * extreme concurrent callers may still observe a small race window.
   */
  async hasExistingEventNotification(
    userId: string,
    channel: NotificationChannel,
    eventKey: string,
    client: DbClient = this.db
  ): Promise<boolean> {
    if (!eventKey.trim()) {
      return false;
    }

    const existing = await executeDbOperation(
      () =>
        client.notification.findFirst({
          where: {
            userId,
            channel,
            metadata: {
              path: ["eventKey"],
              equals: eventKey,
            },
          },
          select: { id: true },
        }),
      "Notification"
    );

    return Boolean(existing);
  }

  async getUnreadCount(userId: string): Promise<number> {
    const validUserId = z.string().min(1).parse(userId);
    return executeDbOperation(
      () =>
        this.db.notification.count({
          where: {
            userId: validUserId,
            channel: "IN_APP",
            status: "SENT",
          },
        }),
      "Notification"
    );
  }

  async markAsRead(notificationId: string, userId: string) {
    const validNotificationId = z.string().min(1).parse(notificationId);
    const validUserId = z.string().min(1).parse(userId);

    const existing = await executeDbOperation(
      () =>
        this.db.notification.findFirst({
          where: { id: validNotificationId, userId: validUserId },
          select: NOTIFICATION_PUBLIC_SELECT,
        }),
      "Notification"
    );

    if (!existing) {
      throw new NotFoundError("Notification");
    }

    if (existing.status === "READ") {
      return existing;
    }

    return executeDbOperation(
      () =>
        this.db.notification.update({
          where: { id: existing.id },
          data: { status: "READ", readAt: existing.readAt ?? new Date() },
          select: NOTIFICATION_PUBLIC_SELECT,
        }),
      "Notification"
    );
  }

  async markAllAsRead(userId: string) {
    const validUserId = z.string().min(1).parse(userId);
    const readAt = new Date();

    const result = await executeDbOperation(
      () =>
        this.db.notification.updateMany({
          where: {
            userId: validUserId,
            channel: "IN_APP",
            status: "SENT",
          },
          data: {
            status: "READ",
            readAt,
          },
        }),
      "Notification"
    );

    return {
      updatedCount: result.count,
      readAt,
    };
  }

  async listForUser(
    userId: string,
    options?: ListUserNotificationsInput
  ) {
    const validUserId = z.string().min(1).parse(userId);
    const parsedOptions = listNotificationsSchema.parse(options ?? {});
    const { page, pageSize, skip, take } = resolvePaginationParams({
      page: parsedOptions.page,
      pageSize: parsedOptions.pageSize,
    });

    const where: Prisma.NotificationWhereInput = {
      userId: validUserId,
      ...(parsedOptions.unreadOnly
        ? {
            channel: "IN_APP",
            status: "SENT",
          }
        : {
            ...(parsedOptions.channel ? { channel: parsedOptions.channel } : {}),
            ...(parsedOptions.status ? { status: parsedOptions.status } : {}),
          }),
    };

    const [items, totalItems] = await executeDbOperation(
      () =>
        Promise.all([
          this.db.notification.findMany({
            where,
            select: NOTIFICATION_PUBLIC_SELECT,
            orderBy: { createdAt: "desc" },
            skip,
            take,
          }),
          this.db.notification.count({ where }),
        ]),
      "Notification"
    );

    return createPaginatedResult(items, totalItems, page, pageSize);
  }

  async getOrCreatePreference(userId: string) {
    const validUserId = z.string().min(1).parse(userId);
    return executeDbOperation(
      () =>
        this.db.notificationPreference.upsert({
          where: { userId: validUserId },
          create: { userId: validUserId },
          update: {},
          select: NOTIFICATION_PREFERENCE_SELECT,
        }),
      "NotificationPreference"
    );
  }

  async updatePreference(
    userId: string,
    input: UpdateNotificationPreferenceInput,
    actorId: string = userId
  ) {
    const validUserId = z.string().min(1).parse(userId);
    const validActorId = z.string().min(1).parse(actorId);

    if (validActorId !== validUserId) {
      throw new AuthorizationError(
        "Users can only modify their own notification preferences."
      );
    }

    const result = updatePreferenceSchema.safeParse(input);
    if (!result.success) {
      throw new ValidationError(
        result.error.issues[0]?.message ?? "Invalid notification preference payload"
      );
    }

    const parsed = result.data;

    return withTransaction(
      async (tx) => {
        const previous = await tx.notificationPreference.findUnique({
          where: { userId: validUserId },
          select: NOTIFICATION_PREFERENCE_SELECT,
        });

        const updated = await tx.notificationPreference.upsert({
          where: { userId: validUserId },
          create: { userId: validUserId, ...parsed },
          update: parsed,
          select: NOTIFICATION_PREFERENCE_SELECT,
        });

        await this.auditService.record(
          {
            actorId: validActorId,
            action: "NOTIFICATION_PREFERENCE_UPDATED",
            entityType: "NotificationPreference",
            entityId: updated.id,
            previousData: previous
              ? {
                  emailEnabled: previous.emailEnabled,
                  smsEnabled: previous.smsEnabled,
                  inAppEnabled: previous.inAppEnabled,
                  pushEnabled: previous.pushEnabled,
                  digestFrequency: previous.digestFrequency,
                }
              : undefined,
            newData: {
              emailEnabled: updated.emailEnabled,
              smsEnabled: updated.smsEnabled,
              inAppEnabled: updated.inAppEnabled,
              pushEnabled: updated.pushEnabled,
              digestFrequency: updated.digestFrequency,
            },
          },
          tx
        );

        return updated;
      },
      this.db,
      "NotificationPreference"
    );
  }
}
