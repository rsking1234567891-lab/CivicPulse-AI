import { z } from "zod";

export const notificationEventTypeSchema = z.enum([
  "COMPLAINT_SUBMITTED",
  "COMPLAINT_ASSIGNED",
  "COMPLAINT_ASSIGNED_TO_OFFICER",
  "COMPLAINT_REASSIGNED",
  "COMPLAINT_STATUS_CHANGED",
  "COMPLAINT_RESOLVED",
  "COMPLAINT_PRIORITY_CHANGED",
]);

export type NotificationEventType = z.infer<typeof notificationEventTypeSchema>;

export interface NotificationEmailContent {
  subject: string;
  text: string;
  html: string;
}

export interface RenderedComplaintNotification {
  eventType: NotificationEventType;
  title: string;
  message: string;
  email: NotificationEmailContent;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeInlineText(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function renderComplaintNotificationEmail(params: {
  recipientName: string;
  title: string;
  message: string;
  complaintNumber?: string;
  eventType: NotificationEventType;
}): NotificationEmailContent {
  const safeName = sanitizeInlineText(params.recipientName || "Citizen");
  const safeTitle = sanitizeInlineText(params.title);
  const safeMessage = params.message.trim();
  const safeNumber = params.complaintNumber
    ? sanitizeInlineText(params.complaintNumber)
    : undefined;

  const subject = safeNumber
    ? `[CivicPulse AI] ${safeTitle}`
    : `[CivicPulse AI] ${safeTitle}`;

  const textLines = [
    `Hello ${safeName},`,
    "",
    safeMessage,
    ...(safeNumber ? ["", `Complaint Reference: ${safeNumber}`] : []),
    "",
    "Please sign in to your CivicPulse AI dashboard for full complaint details.",
  ];

  const html = [
    '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;line-height:1.5;">',
    '<div style="background:#0f2942;color:#ffffff;padding:16px 20px;border-radius:8px 8px 0 0;">',
    '<strong style="font-size:16px;">CivicPulse AI</strong>',
    "</div>",
    '<div style="border:1px solid #e2e8f0;border-top:none;padding:20px;border-radius:0 0 8px 8px;background:#ffffff;">',
    `<p style="margin:0 0 12px;">Hello ${escapeHtml(safeName)},</p>`,
    `<h2 style="margin:0 0 12px;font-size:18px;color:#0f2942;">${escapeHtml(safeTitle)}</h2>`,
    `<p style="margin:0 0 16px;color:#334155;">${escapeHtml(safeMessage)}</p>`,
    ...(safeNumber
      ? [
          `<p style="margin:0 0 16px;font-size:13px;color:#475569;">Reference: <strong>${escapeHtml(safeNumber)}</strong></p>`,
        ]
      : []),
    '<p style="margin:0;font-size:13px;color:#64748b;">Sign in to your CivicPulse AI account to view updates and history.</p>',
    "</div>",
    "</div>",
  ].join("");

  return {
    subject,
    text: textLines.join("\n"),
    html,
  };
}
