"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  ClipboardList,
  FilePlus2,
  LayoutDashboard,
  ScrollText,
  ShieldCheck,
  UserCheck,
  UserCog,
  Users,
} from "lucide-react";
import type { UserRole } from "@/types";
import { cn } from "@/utils";

export interface RoleNavLink {
  label: string;
  href: string;
  icon: "dashboard" | "complaints" | "create" | "departments" | "officers" | "audit" | "profile" | "admin" | "super-admin";
}

export function getNavLinksForRole(role: UserRole): readonly RoleNavLink[] {
  switch (role) {
    case "ADMIN":
      return [
        { label: "Admin Dashboard", href: "/dashboard/admin", icon: "dashboard" },
        { label: "Complaints", href: "/complaints", icon: "complaints" },
        { label: "Departments", href: "/admin/departments", icon: "departments" },
        { label: "Officers", href: "/admin/officers", icon: "officers" },
        { label: "Audit Logs", href: "/admin/audit-logs", icon: "audit" },
      ];
    case "SUPER_ADMIN":
      return [
        { label: "Super Admin", href: "/dashboard/super-admin", icon: "super-admin" },
        { label: "Admin Management", href: "/dashboard/super-admin/admins", icon: "admin" },
        { label: "Admin Desk", href: "/dashboard/admin", icon: "dashboard" },
        { label: "Complaints", href: "/complaints", icon: "complaints" },
        { label: "Departments", href: "/admin/departments", icon: "departments" },
        { label: "Officers", href: "/admin/officers", icon: "officers" },
        { label: "Audit Logs", href: "/admin/audit-logs", icon: "audit" },
      ];
    case "OFFICER":
      return [
        { label: "Officer Desk", href: "/dashboard/officer", icon: "dashboard" },
        { label: "Assigned Complaints", href: "/complaints", icon: "complaints" },
        { label: "My Profile", href: "/officer/profile", icon: "profile" },
        {
          label: "Assigned Departments",
          href: "/officer/profile#assigned-departments",
          icon: "departments",
        },
      ];
    case "CITIZEN":
    default:
      return [
        { label: "Dashboard", href: "/dashboard/citizen", icon: "dashboard" },
        { label: "Submit Complaint", href: "/complaints/new", icon: "create" },
        { label: "My Complaints", href: "/complaints", icon: "complaints" },
      ];
  }
}

function renderIcon(icon: RoleNavLink["icon"]) {
  const cls = "h-4 w-4 shrink-0";
  switch (icon) {
    case "dashboard":
      return <LayoutDashboard className={cls} aria-hidden="true" />;
    case "complaints":
      return <ClipboardList className={cls} aria-hidden="true" />;
    case "create":
      return <FilePlus2 className={cls} aria-hidden="true" />;
    case "departments":
      return <Building2 className={cls} aria-hidden="true" />;
    case "officers":
      return <Users className={cls} aria-hidden="true" />;
    case "audit":
      return <ScrollText className={cls} aria-hidden="true" />;
    case "profile":
      return <UserCog className={cls} aria-hidden="true" />;
    case "super-admin":
      return <ShieldCheck className={cls} aria-hidden="true" />;
    case "admin":
      return <UserCheck className={cls} aria-hidden="true" />;
  }
}

export interface RoleNavigationProps {
  role: UserRole;
  currentPath?: string;
}

export function RoleNavigation({ role, currentPath }: RoleNavigationProps) {
  const detectedPath = usePathname();
  const pathname = currentPath ?? detectedPath ?? "";
  const links = getNavLinksForRole(role);

  return (
    <nav
      aria-label="Portal Navigation"
      className="flex flex-wrap items-center gap-2 rounded-xl border border-grey-200 bg-white p-2 shadow-xs"
    >
      {links.map((item) => {
        const baseHref = item.href.split("#")[0];
        const isHashLink = item.href.includes("#");
        const isActive =
          !isHashLink &&
          (pathname === baseHref ||
            ((baseHref.startsWith("/admin/") ||
              baseHref === "/dashboard/super-admin/admins") &&
              pathname.startsWith(`${baseHref}/`)));

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500",
              isActive
                ? "bg-navy-900 text-white shadow-xs"
                : "text-navy-900 hover:bg-grey-100"
            )}
          >
            {renderIcon(item.icon)}
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
