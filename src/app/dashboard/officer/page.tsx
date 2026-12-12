import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { requirePageAuth } from "@/lib/auth";

async function OfficerDashboardContent() {
  const session = await requirePageAuth(["OFFICER", "ADMIN", "SUPER_ADMIN"]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Officer Resolution Desk"
      portalDescription="Review assigned ward/department complaints, update field progress, and upload resolution evidence."
    />
  );
}

export default function OfficerDashboardPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Officer Desk" />}>
      <OfficerDashboardContent />
    </Suspense>
  );
}
