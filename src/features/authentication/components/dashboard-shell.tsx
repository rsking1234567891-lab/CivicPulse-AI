import * as React from "react";
import Link from "next/link";
import { CheckCircle2, MailWarning, Shield } from "lucide-react";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import type { ActiveAuthSession } from "@/lib/auth";
import { ROLE_PERMISSIONS } from "@/features/authentication";
import type { UserRole as DomainUserRole } from "@/types";
import { LogoutButton } from "./logout-button";
import { RoleNavigation } from "./role-navigation";

export interface DashboardShellProps {
  session: ActiveAuthSession;
  portalTitle: string;
  portalDescription: string;
  children?: React.ReactNode;
}

export function DashboardShell({
  session,
  portalTitle,
  portalDescription,
  children,
}: DashboardShellProps) {
  const permissions = ROLE_PERMISSIONS[session.user.role as DomainUserRole];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl bg-navy-900 p-6 text-white sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="cyan" className="bg-navy-800 text-cyan-400 border-cyan-400/30">
              Role: {session.user.role}
            </Badge>
            {session.user.isEmailVerified ? (
              <Badge variant="success" className="bg-emerald-950/60 text-emerald-300 border-emerald-500/40">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Verified Email
              </Badge>
            ) : (
              <Link href="/verify-email">
                <Badge variant="warning" className="bg-amber-950/60 text-amber-200 border-amber-500/40">
                  <MailWarning className="h-3.5 w-3.5" />
                  Email Verification Pending
                </Badge>
              </Link>
            )}
          </div>
          <h1 className="text-2xl font-bold text-white">{portalTitle}</h1>
          <p className="text-sm text-grey-200">{portalDescription}</p>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right hidden sm:block">
            <p className="text-sm font-semibold text-white">{session.user.fullName}</p>
            <p className="text-xs text-grey-300">{session.user.email}</p>
          </div>
          <LogoutButton className="bg-white text-navy-900 hover:bg-grey-100" />
        </div>
      </div>

      <RoleNavigation role={session.user.role as DomainUserRole} />

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-cyan-700" aria-hidden="true" />
            <CardTitle>Server-Enforced RBAC Capabilities</CardTitle>
          </div>
          <CardDescription>
            Permissions verified against PostgreSQL session and role records on every request.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {permissions.map((perm) => (
            <Badge key={perm} variant="navy">
              {perm}
            </Badge>
          ))}
        </CardContent>
      </Card>

      {children}
    </div>
  );
}
