import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { AdminDetailWorkspace } from "@/features/administration/components/admin-detail-workspace";
import { Breadcrumbs } from "@/features/administration/components/breadcrumbs";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { requirePageAuth } from "@/lib/auth";

async function SuperAdminAdminDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePageAuth(["SUPER_ADMIN"]);
  const { id } = await params;

  return (
    <DashboardShell
      session={session}
      portalTitle="Administrator Account Details"
      portalDescription="Inspect safe administrator metadata, update permitted contact details, and manage active session status."
    >
      <Breadcrumbs
        items={[
          { label: "Super Admin", href: "/dashboard/super-admin" },
          { label: "Admin Management", href: "/dashboard/super-admin/admins" },
          { label: "Admin Details" },
        ]}
      />
      <AdminDetailWorkspace adminId={id} currentUserId={session.user.id} />
    </DashboardShell>
  );
}

export default function SuperAdminAdminDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState title="Loading Administrator Profile" />}>
      <SuperAdminAdminDetailContent params={params} />
    </Suspense>
  );
}
