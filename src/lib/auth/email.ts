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

/**
 * Dispatches an authentication email via SMTP when configured.
 * Never claims email delivery succeeded unless the SMTP server confirms acceptance.
 * In development/test without SMTP credentials, stores a dev-only preview without logging raw tokens.
 */
export async function sendAuthEmail(
  input: SendAuthEmailInput
): Promise<SendAuthEmailResult> {
  const env = getServerEnv();

  if (env.NOTIFICATION_EMAIL_PROVIDER === "smtp" && env.SMTP_HOST) {
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth:
        env.SMTP_USER && env.SMTP_PASSWORD
          ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD }
          : undefined,
    });

    const info = await transporter.sendMail({
      from: env.SMTP_FROM,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
    });

    const accepted = Array.isArray(info.accepted) && info.accepted.length > 0;
    emailLogger.info("Auth email SMTP dispatch attempted", {
      purpose: input.purpose,
      delivered: accepted,
    });

    return {
      delivered: accepted,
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
