import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { requirePageAuth } from "@/lib/auth";

async function SuperAdminDashboardContent() {
  const session = await requirePageAuth(["SUPER_ADMIN"]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Super Admin Governance Console"
      portalDescription="Manage platform administrators, officers, jurisdiction policies, and system configuration."
    />
  );
}

export default function SuperAdminDashboardPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Super Admin Console" />}>
      <SuperAdminDashboardContent />
    </Suspense>
  );
}
