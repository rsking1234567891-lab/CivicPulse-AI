import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { requirePageAuth } from "@/lib/auth";

async function AdminDashboardContent() {
  const session = await requirePageAuth(["ADMIN", "SUPER_ADMIN"]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Administration Command Dashboard"
      portalDescription="Verify civic complaints, assign department officers, and oversee SLA compliance."
    />
  );
}

export default function AdminDashboardPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Admin Dashboard" />}>
      <AdminDashboardContent />
    </Suspense>
  );
}
