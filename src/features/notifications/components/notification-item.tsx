"use client";

import * as React from "react";
import Link from "next/link";
import { Check, ExternalLink, Mail, Bell } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { cn, formatIndianDateTime } from "@/utils";
import type { PublicNotificationItem } from "../types";

export interface NotificationItemProps {
  notification: PublicNotificationItem;
  onMarkAsRead?: (notificationId: string) => void;
  isMarking?: boolean;
  compact?: boolean;
  onNavigate?: () => void;
}

function getStatusBadge(status: PublicNotificationItem["status"]): {
  label: string;
  variant: "cyan" | "neutral" | "warning" | "danger";
} {
  switch (status) {
    case "SENT":
      return { label: "Unread", variant: "cyan" };
    case "READ":
      return { label: "Read", variant: "neutral" };
    case "PENDING":
      return { label: "Pending", variant: "warning" };
    case "FAILED":
      return { label: "Failed", variant: "danger" };
  }
}

export function NotificationItem({
  notification,
  onMarkAsRead,
  isMarking = false,
  compact = false,
  onNavigate,
}: NotificationItemProps) {
  const isUnreadInApp =
    notification.channel === "IN_APP" && notification.status === "SENT";
  const statusBadge = getStatusBadge(notification.status);
  const complaintNumber =
    typeof notification.metadata?.complaintNumber === "string"
      ? notification.metadata.complaintNumber
      : null;

  return (
    <article
      className={cn(
        "rounded-xl border transition-colors",
        isUnreadInApp
          ? "border-cyan-500/40 bg-cyan-50/40"
          : "border-grey-200 bg-white",
        compact ? "p-3" : "p-4 sm:p-5"
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md",
                isUnreadInApp
                  ? "bg-cyan-500/15 text-cyan-700"
                  : "bg-grey-100 text-grey-600"
              )}
            >
              {notification.channel === "EMAIL" ? (
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </span>
            <h3
              className={cn(
                "text-sm font-semibold text-navy-900 break-words",
                isUnreadInApp && "font-bold"
              )}
            >
              {notification.title}
            </h3>
            <Badge variant={statusBadge.variant}>
              {notification.channel === "EMAIL" && notification.status === "SENT"
                ? "Email Sent"
                : statusBadge.label}
            </Badge>
            {!compact ? (
              <Badge variant="neutral">{notification.channel}</Badge>
            ) : null}
            {complaintNumber ? (
              <Badge variant="navy" className="font-mono">
                {complaintNumber}
              </Badge>
            ) : null}
          </div>

          <p className="text-sm leading-relaxed text-grey-700 break-words">
            {notification.message}
          </p>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs text-grey-500">
            <time dateTime={notification.createdAt}>
              {formatIndianDateTime(notification.createdAt)}
            </time>
            {notification.readAt ? (
              <span>Read {formatIndianDateTime(notification.readAt)}</span>
            ) : null}
            {notification.complaintId ? (
              <Link
                href={`/complaints/${notification.complaintId}`}
                onClick={onNavigate}
                className="inline-flex items-center gap-1 font-semibold text-cyan-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 rounded-xs"
              >
                View Complaint
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </Link>
            ) : null}
          </div>
        </div>

        {isUnreadInApp && onMarkAsRead ? (
          <div className="flex shrink-0 items-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={isMarking}
              onClick={() => onMarkAsRead(notification.id)}
              leftIcon={<Check className="h-3.5 w-3.5" />}
            >
              Mark as read
            </Button>
          </div>
        ) : null}
      </div>
    </article>
  );
}
