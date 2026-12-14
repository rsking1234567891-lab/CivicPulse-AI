import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AuthorizationError,
  clearDevEmailOutbox,
  getDevEmailOutbox,
  isSmtpEmailConfigured,
  NotFoundError,
  resetServerEnvCache,
  sanitizeEmailErrorCode,
  sendAuthEmail,
  sendSmtpEmail,
  ValidationError,
} from "@/lib";
import {
  NotificationService,
  sanitizeNotificationMetadata,
} from "@/services/backend/notification.service";
import {
  NotificationDispatcher,
  renderComplaintNotificationEmail,
} from "@/services/notifications";

describe("Module 7 Unit Tests: Email Transport, NotificationService & Dispatcher", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    clearDevEmailOutbox();
    resetServerEnvCache();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    resetServerEnvCache();
    clearDevEmailOutbox();
    vi.restoreAllMocks();
  });

  it("preserves sendAuthEmail dev-outbox fallback when SMTP is unconfigured", async () => {
    process.env.NOTIFICATION_EMAIL_PROVIDER = "none";
    delete process.env.SMTP_HOST;
    resetServerEnvCache();

    expect(isSmtpEmailConfigured()).toBe(false);

    const result = await sendAuthEmail({
      to: "citizen@example.in",
      subject: "Verify your account",
      text: "Verify here: https://civicpulse.test/verify?token=abc",
      html: "<p>Verify</p>",
      purpose: "EMAIL_VERIFICATION",
      actionUrl: "https://civicpulse.test/verify?token=abc",
    });

    expect(result.delivered).toBe(false);
    expect(result.provider).toBe("dev-outbox");
    expect(getDevEmailOutbox("citizen@example.in")).toHaveLength(1);
  });

  it("sanitizes SMTP errors safely without exposing raw error messages or credentials", () => {
    expect(sanitizeEmailErrorCode({ code: "EAUTH" })).toBe("SMTP_AUTH_FAILED");
    expect(sanitizeEmailErrorCode({ responseCode: 535 })).toBe("SMTP_AUTH_FAILED");
    expect(sanitizeEmailErrorCode({ code: "ETIMEDOUT" })).toBe("SMTP_TIMEOUT");
    expect(sanitizeEmailErrorCode({ code: "ECONNREFUSED" })).toBe(
      "SMTP_CONNECTION_ERROR"
    );
    expect(sanitizeEmailErrorCode({ responseCode: 550 })).toBe("SMTP_REJECTED");
    expect(sanitizeEmailErrorCode(new Error("password=supersecret"))).toBe(
      "SMTP_SEND_FAILED"
    );
  });

  it("returns SMTP_UNCONFIGURED without calling transport when SMTP is disabled", async () => {
    process.env.NOTIFICATION_EMAIL_PROVIDER = "none";
    delete process.env.SMTP_HOST;
    resetServerEnvCache();

    const transport = vi.fn();
    const res = await sendSmtpEmail(
      {
        to: "user@example.in",
        subject: "Line1\r\nInjected",
        text: "Hello",
        html: "<p>Hello</p>",
      },
      { transport }
    );

    expect(res).toEqual({
      attempted: false,
      delivered: false,
      provider: "none",
      errorCode: "SMTP_UNCONFIGURED",
    });
    expect(transport).not.toHaveBeenCalled();
  });

  it("sanitizes email headers and HTML content in complaint notification templates", () => {
    const email = renderComplaintNotificationEmail({
      recipientName: "Aarav\r\n<script>alert(1)</script>",
      title: "Complaint CP-2026-000001\nUpdated",
      message: 'Body with <b>html</b> & "quotes"',
      complaintNumber: "CP-2026-000001",
      eventType: "COMPLAINT_STATUS_CHANGED",
    });

    expect(email.subject).not.toContain("\n");
    expect(email.subject).not.toContain("\r");
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.html).toContain("&lt;b&gt;html&lt;/b&gt;");
  });

  it("strips sensitive keys from notification metadata", () => {
    const cleaned = sanitizeNotificationMetadata({
      complaintNumber: "CP-2026-000010",
      passwordHash: "$argon2id$secret",
      smtpPassword: "secret",
      rawPayload: { internal: true },
      nestedObjectIgnored: { deep: 1 },
      priority: "HIGH",
    });

    expect(cleaned).toEqual({
      complaintNumber: "CP-2026-000010",
      priority: "HIGH",
    });
  });

  it("rejects unknown or empty preference fields and cross-user preference updates", async () => {
    const mockDb = {
      $transaction: vi.fn(),
    } as never;
    const service = new NotificationService(mockDb);

    await expect(
      service.updatePreference("user_1", {} as never)
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.updatePreference("user_1", {
        emailEnabled: true,
        unexpectedRoleField: "ADMIN",
      } as never)
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      service.updatePreference("user_1", { emailEnabled: false }, "user_2")
    ).rejects.toBeInstanceOf(AuthorizationError);
  });

  it("throws NotFoundError when marking a non-owned or missing notification as read", async () => {
    const mockDb = {
      notification: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    } as never;
    const service = new NotificationService(mockDb);

    await expect(
      service.markAsRead("notif_missing", "user_1")
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("returns explicit unsupported skipped outcomes for SMS and PUSH without writing DB rows", async () => {
    const notificationCreate = vi.fn();
    const mockTx = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: "u1",
          email: "u1@example.in",
          fullName: "Citizen One",
          isActive: true,
          isEmailVerified: true,
        }),
      },
      notificationPreference: {
        findUnique: vi.fn().mockResolvedValue({
          inAppEnabled: true,
          emailEnabled: true,
        }),
      },
      notification: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: notificationCreate,
      },
    };

    const mockDb = {
      $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx)
      ),
    } as never;

    const dispatcher = new NotificationDispatcher(mockDb);
    const outcomes = await dispatcher.dispatch({
      userId: "u1",
      eventType: "COMPLAINT_SUBMITTED",
      eventKey: "COMPLAINT_SUBMITTED:c1:u1",
      title: "Complaint Submitted",
      message: "Complaint registered.",
      channels: ["SMS", "PUSH"],
    });

    expect(outcomes).toEqual([
      {
        channel: "SMS",
        status: "SKIPPED",
        dispatched: false,
        reason: "CHANNEL_UNSUPPORTED",
      },
      {
        channel: "PUSH",
        status: "SKIPPED",
        dispatched: false,
        reason: "CHANNEL_UNSUPPORTED",
      },
    ]);
    expect(notificationCreate).not.toHaveBeenCalled();
  });
});
