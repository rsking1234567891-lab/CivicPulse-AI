import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { AdminsManager } from "@/features/administration/components/admins-manager";
import { Breadcrumbs } from "@/features/administration/components/breadcrumbs";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { getPrismaClient } from "@/lib";
import { requirePageAuth } from "@/lib/auth";

async function SuperAdminAdminsContent() {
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
      portalTitle="Admin Account Management"
      portalDescription="Create, review, update, and activate or deactivate ADMIN portal accounts with complete session and audit governance."
    >
      <Breadcrumbs
        items={[
          { label: "Super Admin", href: "/dashboard/super-admin" },
          { label: "Admin Management" },
        ]}
      />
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

export default function SuperAdminAdminsPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Admin Management" />}>
      <SuperAdminAdminsContent />
    </Suspense>
  );
}
