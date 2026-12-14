"use client";

import * as React from "react";
import { Bell } from "lucide-react";
import {
  fetchNotifications,
  fetchUnreadNotificationCount,
  getNotificationErrorMessage,
  markNotificationAsRead,
  NOTIFICATIONS_UPDATED_EVENT,
} from "../api";
import type { PublicNotificationItem } from "../types";
import { NotificationDropdown } from "./notification-dropdown";

const REFRESH_INTERVAL_MS = 60_000;

export function formatBadgeCount(count: number): string {
  if (count > 99) {
    return "99+";
  }
  return String(count);
}

export function NotificationBell() {
  const [unreadCount, setUnreadCount] = React.useState<number>(0);
  const [isOpen, setIsOpen] = React.useState(false);
  const [recentNotifications, setRecentNotifications] = React.useState<
    PublicNotificationItem[]
  >([]);
  const [isLoadingDropdown, setIsLoadingDropdown] = React.useState(false);
  const [dropdownError, setDropdownError] = React.useState<string | null>(null);
  const [markingId, setMarkingId] = React.useState<string | null>(null);

  const containerRef = React.useRef<HTMLDivElement>(null);

  const loadRecentNotifications = React.useCallback(async () => {
    if (typeof window === "undefined" || typeof fetch !== "function") {
      return;
    }
    setIsLoadingDropdown(true);
    setDropdownError(null);
    try {
      const [listResult, count] = await Promise.all([
        fetchNotifications({ page: 1, pageSize: 6 }),
        fetchUnreadNotificationCount(),
      ]);
      setRecentNotifications(listResult.notifications);
      setUnreadCount(count);
    } catch (error) {
      setDropdownError(
        getNotificationErrorMessage(error, "Unable to load notifications.")
      );
    } finally {
      setIsLoadingDropdown(false);
    }
  }, []);

  React.useEffect(() => {
    if (typeof window === "undefined" || typeof fetch !== "function") {
      return;
    }

    let cancelled = false;
    const syncCount = () => {
      fetchUnreadNotificationCount()
        .then((count) => {
          if (!cancelled) {
            setUnreadCount(count);
          }
        })
        .catch(() => {
          // Keep badge quiet if transient error or session expiry occurs
        });
    };

    syncCount();

    const handleUpdated = () => {
      syncCount();
    };
    window.addEventListener(NOTIFICATIONS_UPDATED_EVENT, handleUpdated);

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        syncCount();
      }
    }, REFRESH_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, handleUpdated);
      window.clearInterval(timer);
    };
  }, []);

  React.useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [isOpen]);

  const handleToggle = () => {
    setIsOpen((prev) => {
      const next = !prev;
      if (next) {
        void loadRecentNotifications();
      }
      return next;
    });
  };

  const handleSelectNotification = async (item: PublicNotificationItem) => {
    const isUnreadInApp = item.channel === "IN_APP" && item.status === "SENT";
    if (!isUnreadInApp) {
      return;
    }

    setMarkingId(item.id);
    try {
      const updated = await markNotificationAsRead(item.id);
      setRecentNotifications((prev) =>
        prev.map((entry) => (entry.id === item.id ? updated : entry))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (error) {
      setDropdownError(
        getNotificationErrorMessage(error, "Unable to update notification.")
      );
    } finally {
      setMarkingId(null);
    }
  };

  const ariaLabel =
    unreadCount > 0
      ? `Notifications (${unreadCount} unread)`
      : "Notifications";

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={handleToggle}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-navy-700 bg-navy-800/80 text-grey-200 transition-colors hover:bg-navy-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 cursor-pointer"
      >
        <Bell className="h-4.5 w-4.5" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            data-testid="notification-unread-badge"
            className="absolute -right-1.5 -top-1.5 inline-flex min-w-5 h-5 items-center justify-center rounded-full bg-cyan-500 px-1 text-[10px] font-bold text-navy-950 ring-2 ring-navy-900"
          >
            {formatBadgeCount(unreadCount)}
          </span>
        ) : null}
      </button>

      <NotificationDropdown
        isOpen={isOpen}
        notifications={recentNotifications}
        unreadCount={unreadCount}
        isLoading={isLoadingDropdown}
        errorMessage={dropdownError}
        markingId={markingId}
        onSelectNotification={(item) => void handleSelectNotification(item)}
        onRetry={() => void loadRecentNotifications()}
        onClose={() => setIsOpen(false)}
      />
    </div>
  );
}
