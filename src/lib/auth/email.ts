import nodemailer from "nodemailer";
import { getServerEnv } from "@/lib/env";
import { createModuleLogger } from "@/lib/logger";

const emailLogger = createModuleLogger("auth.email");

export interface DevEmailPreview {
  id: string;
  to: string;
  subject: string;
  actionUrl: string;
  purpose: "EMAIL_VERIFICATION" | "PASSWORD_RESET";
  createdAt: string;
}

const globalForDevEmail = globalThis as unknown as {
  devEmailOutbox?: DevEmailPreview[];
};

const MAX_DEV_OUTBOX = 25;

export interface SendSmtpEmailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface SmtpTransportInfo {
  accepted?: unknown[];
  rejected?: unknown[];
  messageId?: string;
}

export type EmailTransportSender = (message: {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}) => Promise<SmtpTransportInfo>;

export interface SendSmtpEmailOptions {
  transport?: EmailTransportSender;
  skipConfigCheck?: boolean;
}

export interface SendSmtpEmailResult {
  attempted: boolean;
  delivered: boolean;
  provider: "smtp" | "none";
  providerMessageId?: string;
  errorCode?: string;
}

export interface SendAuthEmailInput {
  to: string;
  subject: string;
  text: string;
  html: string;
  purpose: "EMAIL_VERIFICATION" | "PASSWORD_RESET";
  actionUrl: string;
}

export interface SendAuthEmailResult {
  delivered: boolean;
  provider: "smtp" | "dev-outbox" | "none";
  devOutboxId?: string;
}

export function isSmtpEmailConfigured(): boolean {
  const env = getServerEnv();
  return env.NOTIFICATION_EMAIL_PROVIDER === "smtp" && Boolean(env.SMTP_HOST?.trim());
}

export function sanitizeEmailErrorCode(error: unknown): string {
  if (!error || typeof error !== "object") {
    return "SMTP_SEND_FAILED";
  }

  const record = error as { code?: unknown; responseCode?: unknown };
  const code = typeof record.code === "string" ? record.code.toUpperCase() : "";
  const responseCode =
    typeof record.responseCode === "number" ? record.responseCode : undefined;

  if (code === "EAUTH" || responseCode === 535 || responseCode === 534) {
    return "SMTP_AUTH_FAILED";
  }
  if (code === "ETIMEDOUT" || code === "ESOCKET" || code === "ECONNABORTED") {
    return "SMTP_TIMEOUT";
  }
  if (code === "ECONNREFUSED" || code === "EHOSTUNREACH" || code === "ENOTFOUND") {
    return "SMTP_CONNECTION_ERROR";
  }
  if (responseCode && responseCode >= 500) {
    return "SMTP_REJECTED";
  }
  if (responseCode && responseCode >= 400) {
    return "SMTP_TEMP_FAILURE";
  }

  return "SMTP_SEND_FAILED";
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

/**
 * Reusable SMTP dispatch helper shared by authentication and notification emails.
 * Never logs SMTP credentials, passwords, or raw provider error payloads.
 */
export async function sendSmtpEmail(
  input: SendSmtpEmailInput,
  options?: SendSmtpEmailOptions
): Promise<SendSmtpEmailResult> {
  const env = getServerEnv();
  const configured = isSmtpEmailConfigured();

  if (!configured && !(options?.transport && options.skipConfigCheck)) {
    return {
      attempted: false,
      delivered: false,
      provider: "none",
      errorCode: "SMTP_UNCONFIGURED",
    };
  }

  const sender: EmailTransportSender =
    options?.transport ??
    (async (message) => {
      const transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_PORT === 465,
        auth:
          env.SMTP_USER && env.SMTP_PASSWORD
            ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
            : undefined,
      });
      return transporter.sendMail(message);
    });

  try {
    const info = await sender({
      from: sanitizeHeaderValue(env.SMTP_FROM),
      to: sanitizeHeaderValue(input.to),
      subject: sanitizeHeaderValue(input.subject),
      text: input.text,
      html: input.html,
    });

    const accepted = Array.isArray(info.accepted) && info.accepted.length > 0;
    return {
      attempted: true,
      delivered: accepted,
      provider: "smtp",
      providerMessageId:
        typeof info.messageId === "string" ? info.messageId : undefined,
      ...(accepted ? {} : { errorCode: "SMTP_REJECTED" }),
    };
  } catch (error) {
    const errorCode = sanitizeEmailErrorCode(error);
    emailLogger.warn("SMTP email dispatch failed", { errorCode });
    return {
      attempted: true,
      delivered: false,
      provider: "smtp",
      errorCode,
    };
  }
}

/**
 * Dispatches an authentication email via SMTP when configured.
 * Never claims email delivery succeeded unless the SMTP server confirms acceptance.
 * In development/test without SMTP credentials, stores a dev-only preview without logging raw tokens.
 */
export async function sendAuthEmail(
  input: SendAuthEmailInput
): Promise<SendAuthEmailResult> {
  const env = getServerEnv();

  if (isSmtpEmailConfigured()) {
    const smtpResult = await sendSmtpEmail({
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });

    emailLogger.info("Auth email SMTP dispatch attempted", {
      purpose: input.purpose,
      delivered: smtpResult.delivered,
    });

    return {
      delivered: smtpResult.delivered,
      provider: "smtp",
    };
  }

  if (env.NODE_ENV !== "production") {
    const outbox = globalForDevEmail.devEmailOutbox ?? [];
    const entry: DevEmailPreview = {
      id: `devmail_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      to: input.to,
      subject: input.subject,
      actionUrl: input.actionUrl,
      purpose: input.purpose,
      createdAt: new Date().toISOString(),
    };

    globalForDevEmail.devEmailOutbox = [entry, ...outbox].slice(0, MAX_DEV_OUTBOX);
    emailLogger.info("SMTP unconfigured; stored auth email in dev-only outbox", {
      purpose: input.purpose,
      devOutboxId: entry.id,
    });

    return {
      delivered: false,
      provider: "dev-outbox",
      devOutboxId: entry.id,
    };
  }

  emailLogger.warn("Auth email could not be delivered because SMTP is not configured", {
    purpose: input.purpose,
  });

  return {
    delivered: false,
    provider: "none",
  };
}

export function getDevEmailOutbox(emailFilter?: string): DevEmailPreview[] {
  if (process.env.NODE_ENV === "production") {
    return [];
  }
  const items = globalForDevEmail.devEmailOutbox ?? [];
  if (!emailFilter) {
    return items;
  }
  const normalized = emailFilter.trim().toLowerCase();
  return items.filter((item) => item.to.toLowerCase() === normalized);
}

export function clearDevEmailOutbox(): void {
  globalForDevEmail.devEmailOutbox = [];
}
