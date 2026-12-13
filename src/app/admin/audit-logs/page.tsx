import { Suspense } from "react";
import { LoadingState } from "@/components/ui";
import { AuditLogsViewer } from "@/features/administration/components/audit-logs-viewer";
import { Breadcrumbs } from "@/features/administration/components/breadcrumbs";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import { requirePageAuth } from "@/lib/auth";

async function AdminAuditLogsContent() {
  const session = await requirePageAuth(["ADMIN", "SUPER_ADMIN"]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Audit Logs"
      portalDescription="Inspect verified administrative and officer accountability logs with strict server-side pagination and sanitization."
    >
      <Breadcrumbs
        items={[
          { label: "Admin Dashboard", href: "/dashboard/admin" },
          { label: "Audit Logs" },
        ]}
      />
      <AuditLogsViewer />
    </DashboardShell>
  );
}

export default function AdminAuditLogsPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Audit Logs" />}>
      <AdminAuditLogsContent />
    </Suspense>
  );
}
