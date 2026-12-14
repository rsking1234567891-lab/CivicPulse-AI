"use client";

import * as React from "react";
import Link from "next/link";
import { BellOff, CheckCheck, RefreshCw, Settings } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  FormField,
  LoadingState,
  PaginationBar,
  Select,
} from "@/components/ui";
import { FeedbackBanner } from "@/features/administration/components/feedback-banner";
import type { PaginationMeta } from "@/features/administration/module6-types";
import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  getNotificationErrorMessage,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from "../api";
import type {
  ListNotificationsParams,
  NotificationChannel,
  PublicNotificationItem,
} from "../types";
import { NotificationItem } from "./notification-item";

type StatusFilter = "ALL" | "UNREAD" | "READ" | "PENDING" | "FAILED";
type ChannelFilter = "ALL" | NotificationChannel;

const STATUS_FILTER_OPTIONS = [
  { label: "All notifications", value: "ALL" },
  { label: "Unread in-app", value: "UNREAD" },
  { label: "Read", value: "READ" },
  { label: "Pending delivery", value: "PENDING" },
  { label: "Failed delivery", value: "FAILED" },
];

const CHANNEL_FILTER_OPTIONS = [
  { label: "All channels", value: "ALL" },
  { label: "In-app alerts", value: "IN_APP" },
  { label: "Email alerts", value: "EMAIL" },
];

export function NotificationInbox() {
  const [notifications, setNotifications] = React.useState<
    PublicNotificationItem[]
  >([]);
  const [pagination, setPagination] = React.useState<PaginationMeta | null>(null);
  const [unreadCount, setUnreadCount] = React.useState<number>(0);

  const [page, setPage] = React.useState(1);
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("ALL");
  const [channelFilter, setChannelFilter] = React.useState<ChannelFilter>("ALL");
  const [refreshTick, setRefreshTick] = React.useState(0);

  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [markingId, setMarkingId] = React.useState<string | null>(null);
  const [isMarkingAll, setIsMarkingAll] = React.useState(false);

  const triggerReload = React.useCallback(() => {
    setIsLoading(true);
    setLoadError(null);
    setRefreshTick((t) => t + 1);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    const query: ListNotificationsParams = {
      page,
      pageSize: 15,
    };

    if (statusFilter === "UNREAD") {
      query.unreadOnly = true;
    } else {
      if (statusFilter !== "ALL") {
        query.status = statusFilter;
      }
      if (channelFilter !== "ALL") {
        query.channel = channelFilter;
      }
    }

    Promise.all([fetchNotifications(query), fetchUnreadNotificationCount()])
      .then(([listResult, count]) => {
        if (cancelled) return;
        setNotifications(listResult.notifications);
        setPagination(listResult.pagination);
        setUnreadCount(count);
        setLoadError(null);
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadError(
          getNotificationErrorMessage(
            error,
            "Unable to load your notification inbox."
          )
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [channelFilter, page, refreshTick, statusFilter]);

  const handleMarkAsRead = async (notificationId: string) => {
    setMarkingId(notificationId);
    setActionError(null);
    setFeedback(null);

    try {
      const updated = await markNotificationAsRead(notificationId);
      setNotifications((prev) =>
        statusFilter === "UNREAD"
          ? prev.filter((item) => item.id !== notificationId)
          : prev.map((item) => (item.id === notificationId ? updated : item))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      setFeedback("Notification marked as read.");
    } catch (error) {
      setActionError(
        getNotificationErrorMessage(
          error,
          "Unable to mark notification as read."
        )
      );
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAllAsRead = async () => {
    setIsMarkingAll(true);
    setActionError(null);
    setFeedback(null);

    try {
      const result = await markAllNotificationsAsRead();
      const readAt = result.readAt;
      setNotifications((prev) =>
        statusFilter === "UNREAD"
          ? []
          : prev.map((item) =>
              item.channel === "IN_APP" && item.status === "SENT"
                ? { ...item, status: "READ", readAt }
                : item
            )
      );
      setUnreadCount(0);
      setFeedback(
        result.updatedCount === 0
          ? "All in-app notifications are already read."
          : `Marked ${result.updatedCount} notification${
              result.updatedCount === 1 ? "" : "s"
            } as read.`
      );
    } catch (error) {
      setActionError(
        getNotificationErrorMessage(
          error,
          "Unable to mark all notifications as read."
        )
      );
    } finally {
      setIsMarkingAll(false);
    }
  };

  const handleStatusFilterChange = (value: string) => {
    const next = value as StatusFilter;
    setIsLoading(true);
    setLoadError(null);
    setStatusFilter(next);
    if (next === "UNREAD") {
      setChannelFilter("ALL");
    }
    setPage(1);
  };

  const handleChannelFilterChange = (value: string) => {
    setIsLoading(true);
    setLoadError(null);
    setChannelFilter(value as ChannelFilter);
    setPage(1);
  };

  const handlePageChange = (nextPage: number) => {
    setIsLoading(true);
    setLoadError(null);
    setPage(nextPage);
  };

  const hasFilters = statusFilter !== "ALL" || channelFilter !== "ALL";

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Notification Inbox</CardTitle>
              <Badge variant={unreadCount > 0 ? "cyan" : "neutral"}>
                {unreadCount} unread
              </Badge>
            </div>
            <CardDescription>
              Track complaint status updates, officer assignments, and review outcomes.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isLoading || isMarkingAll || unreadCount === 0}
              isLoading={isMarkingAll}
              onClick={() => void handleMarkAllAsRead()}
              leftIcon={<CheckCheck className="h-4 w-4" />}
            >
              Mark All as Read
            </Button>
            <Link
              href="/notifications/preferences"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-grey-300 bg-white px-3 text-xs font-semibold text-navy-900 hover:bg-grey-50 hover:border-navy-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Preferences</span>
            </Link>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isLoading}
              onClick={triggerReload}
              aria-label="Refresh notifications"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:max-w-xl">
            <FormField label="Status Filter" id="notifications-status-filter">
              <Select
                id="notifications-status-filter"
                value={statusFilter}
                options={STATUS_FILTER_OPTIONS}
                onChange={(e) => handleStatusFilterChange(e.target.value)}
              />
            </FormField>

            <FormField
              label="Channel Filter"
              id="notifications-channel-filter"
              hint={
                statusFilter === "UNREAD"
                  ? "Unread filter applies to in-app notifications."
                  : undefined
              }
            >
              <Select
                id="notifications-channel-filter"
                value={statusFilter === "UNREAD" ? "IN_APP" : channelFilter}
                disabled={statusFilter === "UNREAD"}
                options={CHANNEL_FILTER_OPTIONS}
                onChange={(e) => handleChannelFilterChange(e.target.value)}
              />
            </FormField>
          </div>

          {feedback ? (
            <FeedbackBanner
              variant="success"
              message={feedback}
              onDismiss={() => setFeedback(null)}
            />
          ) : null}

          {actionError ? (
            <FeedbackBanner
              variant="error"
              message={actionError}
              onDismiss={() => setActionError(null)}
            />
          ) : null}

          {isLoading ? (
            <LoadingState
              title="Loading notifications"
              description="Retrieving your recent civic alerts..."
            />
          ) : loadError ? (
            <ErrorState
              title="Could not load notifications"
              message={loadError}
              onRetry={triggerReload}
            />
          ) : notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-grey-300 bg-grey-50 px-6 py-12 text-center">
              <BellOff className="h-9 w-9 text-grey-400" aria-hidden="true" />
              <h3 className="mt-3 text-base font-bold text-navy-900">
                {hasFilters
                  ? "No notifications match these filters"
                  : "You have no notifications yet"}
              </h3>
              <p className="mt-1 max-w-md text-sm text-grey-600">
                {hasFilters
                  ? "Adjust or reset your status and channel filters to view more notifications."
                  : "When your complaints are registered, assigned, or updated, notifications will appear here."}
              </p>
              {hasFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => {
                    setIsLoading(true);
                    setLoadError(null);
                    setStatusFilter("ALL");
                    setChannelFilter("ALL");
                    setPage(1);
                  }}
                >
                  Clear Filters
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              {notifications.map((item) => (
                <NotificationItem
                  key={item.id}
                  notification={item}
                  isMarking={markingId === item.id}
                  onMarkAsRead={(id) => void handleMarkAsRead(id)}
                />
              ))}
            </div>
          )}

          {!isLoading && !loadError && notifications.length > 0 ? (
            <PaginationBar
              pagination={pagination}
              onPageChange={handlePageChange}
              isLoading={isLoading}
              itemLabel="notifications"
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
