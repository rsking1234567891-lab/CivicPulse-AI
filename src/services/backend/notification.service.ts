import { z } from "zod";
import type {
  NotificationChannel,
  NotificationStatus,
  Prisma,
  PrismaClient,
} from "@/generated/prisma/client";
import {
  createPaginatedResult,
  executeDbOperation,
  getPrismaClient,
  resolvePaginationParams,
  type DbClient,
} from "@/lib";
import type { PaginationParams } from "@/types";

const createNotificationSchema = z.object({
  userId: z.string().min(1),
  complaintId: z.string().min(1).optional(),
  channel: z.enum(["EMAIL", "SMS", "IN_APP", "PUSH"]),
  title: z.string().trim().min(2).max(160),
  message: z.string().trim().min(2).max(2000),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const updatePreferenceSchema = z.object({
  emailEnabled: z.boolean().optional(),
  smsEnabled: z.boolean().optional(),
  inAppEnabled: z.boolean().optional(),
  pushEnabled: z.boolean().optional(),
  digestFrequency: z.enum(["IMMEDIATE", "DAILY", "WEEKLY"]).optional(),
});

export type CreateNotificationInput = z.infer<typeof createNotificationSchema>;
export type UpdateNotificationPreferenceInput = z.infer<typeof updatePreferenceSchema>;

export class NotificationService {
  constructor(private readonly db: PrismaClient = getPrismaClient()) {}

  async createNotification(
    input: CreateNotificationInput,
    client: DbClient = this.db
  ) {
    const parsed = createNotificationSchema.parse(input);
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
            metadata: parsed.metadata as Prisma.InputJsonValue | undefined,
            sentAt: parsed.channel === "IN_APP" ? new Date() : null,
          },
        }),
      "Notification"
    );
  }

  async markAsRead(notificationId: string, userId: string) {
    return executeDbOperation(
      () =>
        this.db.notification.updateMany({
          where: { id: notificationId, userId },
          data: { status: "READ", readAt: new Date() },
        }),
      "Notification"
    );
  }

  async listForUser(userId: string, pagination?: Partial<PaginationParams>) {
    const { page, pageSize, skip, take } = resolvePaginationParams(pagination);
    const where = { userId };

    const [items, totalItems] = await executeDbOperation(
      () =>
        Promise.all([
          this.db.notification.findMany({
            where,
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
    return executeDbOperation(
      () =>
        this.db.notificationPreference.upsert({
          where: { userId },
          create: { userId },
          update: {},
        }),
      "NotificationPreference"
    );
  }

  async updatePreference(
    userId: string,
    input: UpdateNotificationPreferenceInput
  ) {
    const parsed = updatePreferenceSchema.parse(input);
    return executeDbOperation(
      () =>
        this.db.notificationPreference.upsert({
          where: { userId },
          create: { userId, ...parsed },
          update: parsed,
        }),
      "NotificationPreference"
    );
  }
}
