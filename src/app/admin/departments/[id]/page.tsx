import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { Breadcrumbs } from "@/features/administration/components/breadcrumbs";
import { DepartmentDetailWorkspace } from "@/features/administration/components/department-detail-workspace";
import { requirePageAuth } from "@/lib/auth";

async function AdminDepartmentDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePageAuth(["ADMIN", "SUPER_ADMIN"]);
  const { id } = await params;

  return (
    <DashboardShell
      session={session}
      portalTitle="Department Details & Officer Roster"
      portalDescription="Inspect live department complaint statistics, update contact metadata, and manage active officer assignments."
    >
      <Breadcrumbs
        items={[
          { label: "Admin Dashboard", href: "/dashboard/admin" },
          { label: "Departments", href: "/admin/departments" },
          { label: "Department Workspace" },
        ]}
      />
      <DepartmentDetailWorkspace departmentId={id} />
    </DashboardShell>
  );
}

export default function AdminDepartmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState title="Loading Department Details" />}>
      <AdminDepartmentDetailContent params={params} />
    </Suspense>
  );
}
