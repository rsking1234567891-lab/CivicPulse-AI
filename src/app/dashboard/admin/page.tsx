import { Suspense } from "react";
import Link from "next/link";
import { Building2, CheckCircle2, ClipboardCheck, Layers } from "lucide-react";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  LoadingState,
  StatCard,
} from "@/components/ui";
import { DashboardShell } from "@/features/authentication/components/dashboard-shell";
import {
  ComplaintPriorityBadge,
  ComplaintStatusBadge,
} from "@/features/complaints/components/status-badge";
import { getPrismaClient } from "@/lib";
import { requirePageAuth } from "@/lib/auth";
import { ComplaintService } from "@/services";
import { formatIndianDateTime } from "@/utils";

async function AdminDashboardContent() {
  const session = await requirePageAuth(["ADMIN", "SUPER_ADMIN"]);
  const prisma = getPrismaClient();
  const complaintService = new ComplaintService(prisma);

  const [totalComplaints, pendingTriage, resolvedComplaints, activeDepartments, recent] =
    await Promise.all([
      prisma.complaint.count(),
      prisma.complaint.count({
        where: { status: { in: ["SUBMITTED", "UNDER_REVIEW", "REOPENED"] } },
      }),
      prisma.complaint.count({ where: { status: "RESOLVED" } }),
      prisma.department.count({ where: { isActive: true } }),
      complaintService.list({ page: 1, pageSize: 10 }),
    ]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Administration Command Dashboard"
      portalDescription="Verify civic complaints, assign department officers, and oversee SLA compliance."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Complaints"
          value={totalComplaints}
          icon={<Layers className="h-5 w-5" />}
          accent="navy"
        />
        <StatCard
          title="Awaiting Review / Triage"
          value={pendingTriage}
          icon={<ClipboardCheck className="h-5 w-5" />}
          accent="cyan"
        />
        <StatCard
          title="Resolved"
          value={resolvedComplaints}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="neutral"
        />
        <StatCard
          title="Active Departments"
          value={activeDepartments}
          icon={<Building2 className="h-5 w-5" />}
          accent="navy"
        />
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Complaint Triage &amp; Assignment Queue</CardTitle>
            <CardDescription>
              Inspect citizen grievances, verify details, and assign responsible officers.
            </CardDescription>
          </div>
          <Link href="/complaints">
            <Button variant="outline" size="sm">
              Browse All Complaints
            </Button>
          </Link>
        </CardHeader>
        <CardContent>
          {recent.items.length === 0 ? (
            <p className="text-sm text-grey-500 py-4">
              No citizen complaints have been submitted yet.
            </p>
          ) : (
            <div className="divide-y divide-grey-100">
              {recent.items.map((item) => (
                <Link
                  key={item.id}
                  href={`/complaints/${item.id}`}
                  className="flex flex-col gap-2 py-3 hover:bg-grey-50/70 px-2 rounded-lg transition-colors sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-cyan-700">
                        {item.complaintNumber}
                      </span>
                      <ComplaintStatusBadge status={item.status} />
                      <ComplaintPriorityBadge priority={item.priority} />
                    </div>
                    <p className="text-sm font-semibold text-navy-900">{item.title}</p>
                    <p className="text-xs text-grey-500">
                      {item.category.name}
                      {item.department ? ` • ${item.department.name}` : ""}
                      {item.assignedOfficer ? ` • Assigned: ${item.assignedOfficer.fullName}` : " • Unassigned"}
                    </p>
                  </div>
                  <span className="text-xs text-grey-500 shrink-0">
                    {formatIndianDateTime(item.submittedAt)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </DashboardShell>
  );
}

export default function AdminDashboardPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Admin Dashboard" />}>
      <AdminDashboardContent />
    </Suspense>
  );
}
