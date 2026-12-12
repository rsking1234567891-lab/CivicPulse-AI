import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { requirePageAuth } from "@/lib/auth";

async function CitizenDashboardContent() {
  const session = await requirePageAuth(["CITIZEN", "SUPER_ADMIN"]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Citizen Dashboard"
      portalDescription="Submit civic grievances, monitor real-time status updates, and manage your profile."
    />
  );
}

export default function CitizenDashboardPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Citizen Dashboard" />}>
      <CitizenDashboardContent />
    </Suspense>
  );
}
