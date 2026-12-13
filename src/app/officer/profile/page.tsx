import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { Breadcrumbs } from "@/features/administration/components/breadcrumbs";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { OfficerSelfProfileManager } from "@/features/officers/components/officer-self-profile-manager";
import { requirePageAuth } from "@/lib/auth";

async function OfficerProfileContent() {
  const session = await requirePageAuth(["OFFICER"]);

  return (
    <DashboardShell
      session={session}
      portalTitle="My Officer Profile"
      portalDescription="Review your official credentials, assigned civic departments, and update your duty contact preferences."
    >
      <Breadcrumbs
        items={[
          { label: "Officer Desk", href: "/dashboard/officer" },
          { label: "My Profile" },
        ]}
      />
      <OfficerSelfProfileManager />
    </DashboardShell>
  );
}

export default function OfficerProfilePage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Officer Profile" />}>
      <OfficerProfileContent />
    </Suspense>
  );
}
