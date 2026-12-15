import { Suspense } from "react";
import Link from "next/link";
import { Building2, ScrollText, ShieldCheck, Users } from "lucide-react";
import { Card, CardContent, LoadingState } from "@/components/ui";
import { AdminsManager } from "@/features/administration/components/admins-manager";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { getPrismaClient } from "@/lib";
import { requirePageAuth } from "@/lib/auth";

async function SuperAdminDashboardContent() {
  const session = await requirePageAuth(["SUPER_ADMIN"]);
  const prisma = getPrismaClient();

  const [totalAdmins, activeAdmins, inactiveAdmins] = await Promise.all([
    prisma.user.count({ where: { role: "ADMIN" } }),
    prisma.user.count({ where: { role: "ADMIN", isActive: true } }),
    prisma.user.count({ where: { role: "ADMIN", isActive: false } }),
  ]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Super Admin Governance Console"
      portalDescription="Manage platform administrators, enforce least-privilege access, and oversee system governance."
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/dashboard/super-admin/admins"
          className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
        >
          <Card className="h-full border-cyan-500/30 bg-cyan-50/40 transition-colors hover:border-cyan-500/60">
            <CardContent className="flex items-center gap-3 py-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-cyan-400">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-navy-900">Admin Management</p>
                <p className="text-xs text-grey-600">Provision &amp; audit ADMIN accounts</p>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link
          href="/admin/departments"
          className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
        >
          <Card className="h-full transition-colors hover:border-grey-300">
            <CardContent className="flex items-center gap-3 py-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy-100 text-navy-900">
                <Building2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-navy-900">Departments</p>
                <p className="text-xs text-grey-600">Civic departments &amp; SLAs</p>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link
          href="/admin/officers"
          className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
        >
          <Card className="h-full transition-colors hover:border-grey-300">
            <CardContent className="flex items-center gap-3 py-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-navy-100 text-navy-900">
                <Users className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-navy-900">Officers</p>
                <p className="text-xs text-grey-600">Field officer directory</p>
              </div>
            </CardContent>
          </Card>
        </Link>

        <Link
          href="/admin/audit-logs"
          className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
        >
          <Card className="h-full transition-colors hover:border-grey-300">
            <CardContent className="flex items-center gap-3 py-4">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-grey-100 text-grey-700">
                <ScrollText className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-bold text-navy-900">Audit Logs</p>
                <p className="text-xs text-grey-600">Governance &amp; security events</p>
              </div>
            </CardContent>
          </Card>
        </Link>
      </div>

      <AdminsManager
        currentUserId={session.user.id}
        initialCounts={{
          total: totalAdmins,
          active: activeAdmins,
          inactive: inactiveAdmins,
        }}
      />
    </DashboardShell>
  );
}

export default function SuperAdminDashboardPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Super Admin Console" />}>
      <SuperAdminDashboardContent />
    </Suspense>
  );
}
