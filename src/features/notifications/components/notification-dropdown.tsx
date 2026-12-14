"use client";

import * as React from "react";
import Link from "next/link";
import { BellOff, CheckCheck, Settings, ArrowRight } from "lucide-react";
import { Button, Spinner } from "@/components/ui";
import { formatIndianDateTime, cn } from "@/utils";
import type { PublicNotificationItem } from "../types";

export interface NotificationDropdownProps {
  isOpen: boolean;
  notifications: PublicNotificationItem[];
  unreadCount: number;
  isLoading: boolean;
  errorMessage: string | null;
  markingId: string | null;
  onSelectNotification: (notification: PublicNotificationItem) => void;
  onRetry: () => void;
  onClose: () => void;
}

export function NotificationDropdown({
  isOpen,
  notifications,
  unreadCount,
  isLoading,
  errorMessage,
  markingId,
  onSelectNotification,
  onRetry,
  onClose,
}: NotificationDropdownProps) {
  if (!isOpen) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-label="Recent Notifications"
      className={cn(
        "z-50 overflow-hidden rounded-xl border border-grey-200 bg-white text-foreground shadow-lg ring-1 ring-navy-900/10",
        "fixed left-4 right-4 top-18 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96"
      )}
    >
      <div className="flex items-center justify-between border-b border-grey-200 bg-navy-900 px-4 py-3 text-white">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-bold text-white">Notifications</h2>
          {unreadCount > 0 ? (
            <span className="rounded-full bg-cyan-500/20 px-2 py-0.5 text-[11px] font-semibold text-cyan-300">
              {unreadCount} unread
            </span>
          ) : null}
        </div>
        <Link
          href="/notifications/preferences"
          onClick={onClose}
          aria-label="Notification preferences"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-grey-200 hover:bg-navy-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
        >
          <Settings className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Preferences</span>
        </Link>
      </div>

      <div className="max-h-80 overflow-y-auto divide-y divide-grey-100">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2.5 px-4 py-8 text-sm text-grey-600">
            <Spinner size="sm" />
            <span>Loading notifications...</span>
          </div>
        ) : errorMessage ? (
          <div role="alert" className="px-4 py-6 text-center space-y-3">
            <p className="text-sm font-medium text-red-700">{errorMessage}</p>
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              Retry
            </Button>
          </div>
        ) : notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
            <BellOff className="h-7 w-7 text-grey-400" aria-hidden="true" />
            <p className="mt-2 text-sm font-semibold text-navy-900">
              No notifications yet
            </p>
            <p className="mt-1 text-xs text-grey-500">
              Complaint updates and official assignments will appear here.
            </p>
          </div>
        ) : (
          notifications.map((item) => {
            const isUnread = item.channel === "IN_APP" && item.status === "SENT";
            const isBusy = markingId === item.id;

            return (
              <button
                key={item.id}
                type="button"
                disabled={isBusy}
                onClick={() => onSelectNotification(item)}
                className={cn(
                  "w-full text-left px-4 py-3 transition-colors cursor-pointer",
                  "hover:bg-grey-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-500",
                  isUnread ? "bg-cyan-50/40" : "bg-white"
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      {isUnread ? (
                        <span
                          aria-label="Unread"
                          className="h-2 w-2 shrink-0 rounded-full bg-cyan-600"
                        />
                      ) : (
                        <CheckCheck
                          className="h-3.5 w-3.5 shrink-0 text-grey-400"
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={cn(
                          "truncate text-xs text-navy-900",
                          isUnread ? "font-bold" : "font-semibold"
                        )}
                      >
                        {item.title}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-xs text-grey-600">
                      {item.message}
                    </p>
                    <p className="text-[11px] text-grey-500">
                      {formatIndianDateTime(item.createdAt)}
                    </p>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between border-t border-grey-200 bg-grey-50 px-4 py-2.5">
        <Link
          href="/notifications"
          onClick={onClose}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-navy-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
        >
          <span>View All Notifications</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
