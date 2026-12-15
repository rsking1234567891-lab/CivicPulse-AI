"use client";

import * as React from "react";
import Link from "next/link";
import { Menu, ShieldCheck, X } from "lucide-react";
import { NotificationBell } from "@/features/notifications";
import type { UserRole } from "@/types";
import { cn } from "@/utils";

export interface NavItem {
  label: string;
  href: string;
  badge?: string;
}

const DEFAULT_NAV_ITEMS: readonly NavItem[] = [
  { label: "Overview", href: "/" },
  { label: "Submit Complaint", href: "/complaints/new" },
  { label: "My Complaints", href: "/complaints" },
  { label: "Citizen Login", href: "/login" },
  { label: "Officer Login", href: "/login/officer" },
  { label: "Admin Login", href: "/login/admin" },
];

export function getNavbarItemsForRole(role: UserRole): readonly NavItem[] {
  switch (role) {
    case "ADMIN":
      return [
        { label: "Dashboard", href: "/dashboard/admin" },
        { label: "Departments", href: "/admin/departments" },
        { label: "Officers", href: "/admin/officers" },
        { label: "Audit Logs", href: "/admin/audit-logs" },
        { label: "Complaints", href: "/complaints" },
      ];
    case "SUPER_ADMIN":
      return [
        { label: "Super Admin", href: "/dashboard/super-admin" },
        { label: "Admin Management", href: "/dashboard/super-admin/admins" },
        { label: "Departments", href: "/admin/departments" },
        { label: "Officers", href: "/admin/officers" },
        { label: "Audit Logs", href: "/admin/audit-logs" },
        { label: "Complaints", href: "/complaints" },
      ];
    case "OFFICER":
      return [
        { label: "Officer Desk", href: "/dashboard/officer" },
        { label: "Complaints", href: "/complaints" },
        { label: "My Profile", href: "/officer/profile" },
        {
          label: "Assigned Departments",
          href: "/officer/profile#assigned-departments",
        },
      ];
    case "CITIZEN":
      return [
        { label: "Dashboard", href: "/dashboard/citizen" },
        { label: "Submit Complaint", href: "/complaints/new" },
        { label: "My Complaints", href: "/complaints" },
      ];
  }
}

export interface NavbarProps {
  items?: readonly NavItem[];
  userRole?: UserRole | null;
}

export function Navbar({ items, userRole }: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [detectedRole, setDetectedRole] = React.useState<UserRole | null>(
    userRole ?? null
  );

  React.useEffect(() => {
    if (userRole !== undefined || items || typeof window === "undefined" || typeof fetch !== "function") {
      return;
    }

    let cancelled = false;
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then(async (res) => {
        if (!res.ok) return null;
        const json = (await res.json()) as {
          success?: boolean;
          data?: { user?: { role?: UserRole } };
        };
        return json?.success ? (json.data?.user?.role ?? null) : null;
      })
      .then((role) => {
        if (!cancelled && role) {
          setDetectedRole(role);
        }
      })
      .catch(() => {
        // Ignore unauthenticated/network checks on public shell
      });

    return () => {
      cancelled = true;
    };
  }, [items, userRole]);

  const effectiveRole = userRole !== undefined ? userRole : detectedRole;
  const resolvedItems =
    items ?? (effectiveRole ? getNavbarItemsForRole(effectiveRole) : DEFAULT_NAV_ITEMS);

  return (
    <header className="sticky top-0 z-40 border-b border-navy-800/80 bg-navy-900 text-white">
      <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-md"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 ring-1 ring-cyan-400/40 text-cyan-400">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="flex flex-col whitespace-nowrap">
            <span className="text-base font-bold tracking-tight text-white">
              CivicPulse <span className="text-cyan-400">AI</span>
            </span>
            <span className="hidden sm:block text-[11px] font-medium text-grey-300">
              National Civic Resolution Grid
            </span>
          </span>
        </Link>

        <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-1">
          {resolvedItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-grey-200 transition-colors",
                "hover:bg-navy-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {effectiveRole ? <NotificationBell /> : null}

          <Link
            href={
              effectiveRole === "SUPER_ADMIN"
                ? "/dashboard/super-admin"
                : effectiveRole === "ADMIN"
                  ? "/dashboard/admin"
                  : effectiveRole === "OFFICER"
                    ? "/dashboard/officer"
                    : effectiveRole === "CITIZEN"
                      ? "/dashboard/citizen"
                      : "/register"
            }
            className="hidden lg:inline-flex whitespace-nowrap items-center gap-1.5 rounded-full border border-cyan-400/30 bg-navy-800 px-3.5 py-1.5 text-xs font-semibold text-cyan-400 hover:bg-navy-700 transition-colors"
          >
            {effectiveRole === "SUPER_ADMIN"
              ? "Super Admin"
              : effectiveRole === "ADMIN"
                ? "Admin Portal"
                : effectiveRole === "OFFICER"
                  ? "Officer Portal"
                  : effectiveRole === "CITIZEN"
                    ? "Citizen Dashboard"
                    : "Citizen Portal"}
          </Link>

          <button
            type="button"
            aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="inline-flex items-center justify-center rounded-lg p-2 text-grey-200 hover:bg-navy-800 hover:text-white lg:hidden"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen ? (
        <nav
          aria-label="Mobile Navigation"
          className="border-t border-navy-800 bg-navy-950 px-4 py-3 lg:hidden"
        >
          <ul className="flex flex-col gap-1">
            {resolvedItems.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block rounded-lg px-3 py-2 text-sm font-medium text-grey-200 hover:bg-navy-800 hover:text-white"
                >
                  {item.label}
                </Link>
              </li>
            ))}
            {effectiveRole ? (
              <>
                <li>
                  <Link
                    href="/notifications"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block rounded-lg px-3 py-2 text-sm font-medium text-grey-200 hover:bg-navy-800 hover:text-white"
                  >
                    Notifications
                  </Link>
                </li>
                <li>
                  <Link
                    href="/notifications/preferences"
                    onClick={() => setMobileMenuOpen(false)}
                    className="block rounded-lg px-3 py-2 text-sm font-medium text-grey-200 hover:bg-navy-800 hover:text-white"
                  >
                    Notification Preferences
                  </Link>
                </li>
              </>
            ) : null}
          </ul>
        </nav>
      ) : null}
    </header>
  );
}
