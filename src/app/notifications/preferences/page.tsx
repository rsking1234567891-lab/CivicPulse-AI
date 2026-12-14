import { Suspense } from "react";
import type { Metadata } from "next";
import { LoadingState } from "@/components/ui";
import { Breadcrumbs } from "@/features/administration/components/breadcrumbs";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { NotificationPreferencesForm } from "@/features/notifications";
import { getDashboardPathForRole, requirePageAuth } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Notification Preferences",
};

async function NotificationPreferencesContent() {
  const session = await requirePageAuth();
  const dashboardHref = getDashboardPathForRole(session.user.role);

  return (
    <DashboardShell
      session={session}
      portalTitle="Notification Preferences"
      portalDescription="Configure how CivicPulse AI delivers alerts and summary digests to your account."
    >
      <Breadcrumbs
        items={[
          { label: "Dashboard", href: dashboardHref },
          { label: "Notifications", href: "/notifications" },
          { label: "Preferences" },
        ]}
      />
      <NotificationPreferencesForm />
    </DashboardShell>
  );
}

export default function NotificationPreferencesPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Notification Preferences" />}>
      <NotificationPreferencesContent />
    </Suspense>
  );
}
