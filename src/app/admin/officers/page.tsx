import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { Breadcrumbs } from "@/features/administration/components/breadcrumbs";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { OfficersManager } from "@/features/officers/components/officers-manager";
import { requirePageAuth } from "@/lib/auth";

async function AdminOfficersContent() {
  const session = await requirePageAuth(["ADMIN", "SUPER_ADMIN"]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Officer Management"
      portalDescription="Register field officers, inspect active department postings, and manage account activation safely."
    >
      <Breadcrumbs
        items={[
          { label: "Admin Dashboard", href: "/dashboard/admin" },
          { label: "Officers" },
        ]}
      />
      <OfficersManager />
    </DashboardShell>
  );
}

export default function AdminOfficersPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Officer Management" />}>
      <AdminOfficersContent />
    </Suspense>
  );
}
