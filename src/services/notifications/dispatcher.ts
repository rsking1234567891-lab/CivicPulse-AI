import { z } from "zod";
import type {
  NotificationChannel,
  Prisma,
  PrismaClient,
} from "@/generated/prisma/client";
import {
  createModuleLogger,
  getPrismaClient,
  isSmtpEmailConfigured,
  sendSmtpEmail,
  withTransaction,
  type DbClient,
  type EmailTransportSender,
} from "@/lib";
import {
  NotificationService,
  sanitizeNotificationMetadata,
} from "@/services/backend/notification.service";
import {
  notificationEventTypeSchema,
  renderComplaintNotificationEmail,
  type NotificationEventType,
} from "./templates";

const dispatcherLogger = createModuleLogger("services.notifications.dispatcher");

const dispatchInputSchema = z.object({
  userId: z.string().min(1),
  complaintId: z.string().min(1).optional(),
  complaintNumber: z.string().trim().max(64).optional(),
  eventType: notificationEventTypeSchema,
  eventKey: z.string().trim().min(2).max(200),
  title: z.string().trim().min(2).max(160),
  message: z.string().trim().min(2).max(2000),
  channels: z
    .array(z.enum(["EMAIL", "SMS", "IN_APP", "PUSH"]))
    .min(1)
    .default(["IN_APP", "EMAIL"]),
  emailSubject: z.string().trim().min(2).max(200).optional(),
  emailText: z.string().trim().min(2).max(5000).optional(),
  emailHtml: z.string().trim().min(2).max(15000).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export type DispatchNotificationInput = z.input<typeof dispatchInputSchema>;

export interface NotificationDispatcherOptions {
  emailTransport?: EmailTransportSender;
  skipSmtpConfigCheck?: boolean;
}

export interface PreparedEmailDispatch {
  notificationId: string;
  userId: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  eventType: NotificationEventType;
  eventKey: string;
  baseMetadata: Record<string, unknown>;
}

export interface ChannelDispatchOutcome {
  channel: NotificationChannel;
  status: "SENT" | "PENDING" | "FAILED" | "SKIPPED";
  dispatched: boolean;
  notificationId?: string;
  reason?: string;
  errorCode?: string;
}

export interface PreparedTransactionNotifications {
  outcomes: ChannelDispatchOutcome[];
  pendingEmails: PreparedEmailDispatch[];
}

const VALID_EMAIL_SCHEMA = z.string().email();

export class NotificationDispatcher {
  private readonly notificationService: NotificationService;

  constructor(
    private readonly db: PrismaClient = getPrismaClient(),
    private readonly options: NotificationDispatcherOptions = {}
  ) {
    this.notificationService = new NotificationService(db);
  }

  /**
   * Phase 1 (inside domain transaction):
   * - Verifies user active status & per-channel NotificationPreference.
   * - Creates eligible IN_APP notifications as SENT immediately in the transaction.
   * - Creates eligible EMAIL notifications as PENDING in the transaction, queuing post-commit SMTP work.
   * - Rejects SMS/PUSH cleanly without fake SENT rows.
   * - Uses best-effort eventKey deduplication via metadata.eventKey.
   */
  async prepareInTransaction(
    tx: DbClient,
    input: DispatchNotificationInput
  ): Promise<PreparedTransactionNotifications> {
    const parsed = dispatchInputSchema.parse(input);
    const channels = Array.from(new Set(parsed.channels)) as NotificationChannel[];

    const user = await tx.user.findUnique({
      where: { id: parsed.userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        isActive: true,
        isEmailVerified: true,
      },
    });

    if (!user || !user.isActive) {
      return {
        outcomes: channels.map((channel) => ({
          channel,
          status: "SKIPPED",
          dispatched: false,
          reason: "USER_INACTIVE",
        })),
        pendingEmails: [],
      };
    }

    const preference = await tx.notificationPreference.findUnique({
      where: { userId: user.id },
      select: {
        inAppEnabled: true,
        emailEnabled: true,
      },
    });

    const inAppEnabled = preference?.inAppEnabled ?? true;
    const emailEnabled = preference?.emailEnabled ?? true;

    const baseMetadata: Record<string, unknown> = {
      ...(sanitizeNotificationMetadata(parsed.metadata) ?? {}),
      eventType: parsed.eventType,
      eventKey: parsed.eventKey,
      ...(parsed.complaintNumber ? { complaintNumber: parsed.complaintNumber } : {}),
    };

    const outcomes: ChannelDispatchOutcome[] = [];
    const pendingEmails: PreparedEmailDispatch[] = [];

    for (const channel of channels) {
      if (channel === "SMS" || channel === "PUSH") {
        outcomes.push({
          channel,
          status: "SKIPPED",
          dispatched: false,
          reason: "CHANNEL_UNSUPPORTED",
        });
        continue;
      }

      if (channel === "IN_APP") {
        if (!inAppEnabled) {
          outcomes.push({
            channel,
            status: "SKIPPED",
            dispatched: false,
            reason: "PREFERENCE_DISABLED",
          });
          continue;
        }

        const alreadyExists =
          await this.notificationService.hasExistingEventNotification(
            user.id,
            "IN_APP",
            parsed.eventKey,
            tx
          );
        if (alreadyExists) {
          outcomes.push({
            channel,
            status: "SKIPPED",
            dispatched: false,
            reason: "DUPLICATE_EVENT",
          });
          continue;
        }

        const created = await tx.notification.create({
          data: {
            userId: user.id,
            complaintId: parsed.complaintId,
            channel: "IN_APP",
            status: "SENT",
            title: parsed.title,
            message: parsed.message,
            metadata: baseMetadata as Prisma.InputJsonValue,
            sentAt: new Date(),
          },
          select: { id: true },
        });

        outcomes.push({
          channel: "IN_APP",
          status: "SENT",
          dispatched: true,
          notificationId: created.id,
        });
        continue;
      }

      if (channel === "EMAIL") {
        if (!emailEnabled) {
          outcomes.push({
            channel,
            status: "SKIPPED",
            dispatched: false,
            reason: "PREFERENCE_DISABLED",
          });
          continue;
        }

        if (!user.isEmailVerified) {
          outcomes.push({
            channel,
            status: "SKIPPED",
            dispatched: false,
            reason: "EMAIL_NOT_VERIFIED",
          });
          continue;
        }

        if (!VALID_EMAIL_SCHEMA.safeParse(user.email).success) {
          outcomes.push({
            channel,
            status: "SKIPPED",
            dispatched: false,
            reason: "INVALID_EMAIL",
          });
          continue;
        }

        const alreadyExists =
          await this.notificationService.hasExistingEventNotification(
            user.id,
            "EMAIL",
            parsed.eventKey,
            tx
          );
        if (alreadyExists) {
          outcomes.push({
            channel,
            status: "SKIPPED",
            dispatched: false,
            reason: "DUPLICATE_EVENT",
          });
          continue;
        }

        const created = await tx.notification.create({
          data: {
            userId: user.id,
            complaintId: parsed.complaintId,
            channel: "EMAIL",
            status: "PENDING",
            title: parsed.title,
            message: parsed.message,
            metadata: baseMetadata as Prisma.InputJsonValue,
            sentAt: null,
          },
          select: { id: true },
        });

        const rendered = renderComplaintNotificationEmail({
          recipientName: user.fullName,
          title: parsed.title,
          message: parsed.message,
          complaintNumber: parsed.complaintNumber,
          eventType: parsed.eventType,
        });

        pendingEmails.push({
          notificationId: created.id,
          userId: user.id,
          to: user.email,
          subject: parsed.emailSubject ?? rendered.subject,
          text: parsed.emailText ?? rendered.text,
          html: parsed.emailHtml ?? rendered.html,
          eventType: parsed.eventType,
          eventKey: parsed.eventKey,
          baseMetadata,
        });

        outcomes.push({
          channel: "EMAIL",
          status: "PENDING",
          dispatched: false,
          notificationId: created.id,
        });
      }
    }

    return { outcomes, pendingEmails };
  }

  /**
   * Phase 2 (strictly AFTER domain transaction commits):
   * Attempts SMTP delivery for PENDING email notifications without throwing back into domain callers.
   * Requires configured SMTP settings before attempting delivery; marks unconfigured or failed
   * deliveries as FAILED with sanitized error codes.
   */
  async dispatchPendingEmails(
    pendingEmails: PreparedEmailDispatch[]
  ): Promise<ChannelDispatchOutcome[]> {
    if (pendingEmails.length === 0) {
      return [];
    }

    const emailOutcomes: ChannelDispatchOutcome[] = [];
    const smtpReady =
      isSmtpEmailConfigured() ||
      Boolean(this.options.emailTransport && this.options.skipSmtpConfigCheck);

    for (const job of pendingEmails) {
      try {
        if (!smtpReady) {
          await this.db.notification.update({
            where: { id: job.notificationId },
            data: {
              status: "FAILED",
              metadata: {
                ...job.baseMetadata,
                errorCode: "SMTP_UNCONFIGURED",
              } as Prisma.InputJsonValue,
            },
          });

          emailOutcomes.push({
            channel: "EMAIL",
            status: "FAILED",
            dispatched: false,
            notificationId: job.notificationId,
            reason: "SMTP_UNCONFIGURED",
            errorCode: "SMTP_UNCONFIGURED",
          });
          continue;
        }

        const smtpResult = await sendSmtpEmail(
          {
            to: job.to,
            subject: job.subject,
            text: job.text,
            html: job.html,
          },
          {
            transport: this.options.emailTransport,
            skipConfigCheck: this.options.skipSmtpConfigCheck,
          }
        );

        if (smtpResult.delivered) {
          await this.db.notification.update({
            where: { id: job.notificationId },
            data: {
              status: "SENT",
              sentAt: new Date(),
              metadata: {
                ...job.baseMetadata,
                ...(smtpResult.providerMessageId
                  ? { providerMessageId: smtpResult.providerMessageId }
                  : {}),
              } as Prisma.InputJsonValue,
            },
          });

          emailOutcomes.push({
            channel: "EMAIL",
            status: "SENT",
            dispatched: true,
            notificationId: job.notificationId,
          });
        } else {
          const errorCode = smtpResult.errorCode ?? "SMTP_SEND_FAILED";
          await this.db.notification.update({
            where: { id: job.notificationId },
            data: {
              status: "FAILED",
              metadata: {
                ...job.baseMetadata,
                errorCode,
              } as Prisma.InputJsonValue,
            },
          });

          emailOutcomes.push({
            channel: "EMAIL",
            status: "FAILED",
            dispatched: false,
            notificationId: job.notificationId,
            errorCode,
          });
        }
      } catch (error) {
        dispatcherLogger.warn(
          "Post-commit email dispatch failed safely without impacting domain operation",
          {
            notificationId: job.notificationId,
            eventType: job.eventType,
            error,
          }
        );

        try {
          await this.db.notification.update({
            where: { id: job.notificationId },
            data: {
              status: "FAILED",
              metadata: {
                ...job.baseMetadata,
                errorCode: "DISPATCH_UPDATE_ERROR",
              } as Prisma.InputJsonValue,
            },
          });
        } catch {
          // Intentionally swallow DB failure during post-commit cleanup so domain transaction results stay intact.
        }

        emailOutcomes.push({
          channel: "EMAIL",
          status: "FAILED",
          dispatched: false,
          notificationId: job.notificationId,
          errorCode: "DISPATCH_UPDATE_ERROR",
        });
      }
    }

    return emailOutcomes;
  }

  /**
   * Standalone dispatch helper: runs Phase 1 transactionally, then Phase 2 post-commit.
   */
  async dispatch(
    input: DispatchNotificationInput
  ): Promise<ChannelDispatchOutcome[]> {
    const prepared = await withTransaction(
      (tx) => this.prepareInTransaction(tx, input),
      this.db,
      "Notification"
    );

    if (prepared.pendingEmails.length === 0) {
      return prepared.outcomes;
    }

    const emailOutcomes = await this.dispatchPendingEmails(prepared.pendingEmails);
    const emailOutcomeMap = new Map(
      emailOutcomes
        .filter((o) => Boolean(o.notificationId))
        .map((o) => [o.notificationId as string, o])
    );

    return prepared.outcomes.map((outcome) => {
      if (
        outcome.channel === "EMAIL" &&
        outcome.notificationId &&
        emailOutcomeMap.has(outcome.notificationId)
      ) {
        return emailOutcomeMap.get(outcome.notificationId)!;
      }
      return outcome;
    });
  }
}
