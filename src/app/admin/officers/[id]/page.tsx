import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { Breadcrumbs } from "@/features/administration/components/breadcrumbs";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { OfficerDetailWorkspace } from "@/features/officers/components/officer-detail-workspace";
import { requirePageAuth } from "@/lib/auth";

async function AdminOfficerDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePageAuth(["ADMIN", "SUPER_ADMIN"]);
  const { id } = await params;

  return (
    <DashboardShell
      session={session}
      portalTitle="Officer Profile & Membership History"
      portalDescription="Update officer jurisdiction, contact details, duty availability, and inspect full department membership history."
    >
      <Breadcrumbs
        items={[
          { label: "Admin Dashboard", href: "/dashboard/admin" },
          { label: "Officers", href: "/admin/officers" },
          { label: "Officer Details" },
        ]}
      />
      <OfficerDetailWorkspace officerId={id} />
    </DashboardShell>
  );
}

export default function AdminOfficerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState title="Loading Officer Profile" />}>
      <AdminOfficerDetailContent params={params} />
    </Suspense>
  );
}
