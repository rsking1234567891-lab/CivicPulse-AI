import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { Breadcrumbs } from "@/features/administration/components/breadcrumbs";
import { DepartmentsManager } from "@/features/administration/components/departments-manager";
import { requirePageAuth } from "@/lib/auth";

async function AdminDepartmentsContent() {
  const session = await requirePageAuth(["ADMIN", "SUPER_ADMIN"]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Department Management"
      portalDescription="Create civic departments, maintain helpline contacts, monitor complaint load, and manage active status."
    >
      <Breadcrumbs
        items={[
          { label: "Admin Dashboard", href: "/dashboard/admin" },
          { label: "Departments" },
        ]}
      />
      <DepartmentsManager />
    </DashboardShell>
  );
}

export default function AdminDepartmentsPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Department Management" />}>
      <AdminDepartmentsContent />
    </Suspense>
  );
}
