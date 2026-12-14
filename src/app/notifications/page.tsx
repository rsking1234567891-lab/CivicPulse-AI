import { Suspense } from "react";
import type { Metadata } from "next";
import { LoadingState } from "@/components/ui";
import { Breadcrumbs } from "@/features/administration/components/breadcrumbs";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { NotificationInbox } from "@/features/notifications";
import { getDashboardPathForRole, requirePageAuth } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Notifications",
};

async function NotificationsPageContent() {
  const session = await requirePageAuth();
  const dashboardHref = getDashboardPathForRole(session.user.role);

  return (
    <DashboardShell
      session={session}
      portalTitle="Notification Center"
      portalDescription="Review complaint updates, assignment notices, and alert delivery history for your account."
    >
      <Breadcrumbs
        items={[
          { label: "Dashboard", href: dashboardHref },
          { label: "Notifications" },
        ]}
      />
      <NotificationInbox />
    </DashboardShell>
  );
}

export default function NotificationsPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Notification Center" />}>
      <NotificationsPageContent />
    </Suspense>
  );
}
