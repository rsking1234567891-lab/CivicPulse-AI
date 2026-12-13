import { Suspense } from "react";
import Link from "next/link";
import { CheckCircle2, ClipboardList, Wrench } from "lucide-react";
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

async function OfficerDashboardContent() {
  const session = await requirePageAuth(["OFFICER", "ADMIN", "SUPER_ADMIN"]);
  const prisma = getPrismaClient();
  const complaintService = new ComplaintService(prisma);

  const [assignedCount, inProgressCount, resolvedCount, assignedList] =
    await Promise.all([
      prisma.complaint.count({ where: { assignedOfficerId: session.user.id } }),
      prisma.complaint.count({
        where: {
          assignedOfficerId: session.user.id,
          status: { in: ["ASSIGNED", "IN_PROGRESS", "UNDER_REVIEW"] },
        },
      }),
      prisma.complaint.count({
        where: { assignedOfficerId: session.user.id, status: "RESOLVED" },
      }),
      complaintService.list({
        assignedOfficerId: session.user.id,
        page: 1,
        pageSize: 10,
      }),
    ]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Officer Resolution Desk"
      portalDescription="Review assigned ward and department complaints, update field progress, and upload resolution evidence."
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          title="Assigned to Me"
          value={assignedCount}
          icon={<ClipboardList className="h-5 w-5" />}
          accent="navy"
        />
        <StatCard
          title="Active Work Queue"
          value={inProgressCount}
          icon={<Wrench className="h-5 w-5" />}
          accent="cyan"
        />
        <StatCard
          title="Resolved by Me"
          value={resolvedCount}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="neutral"
        />
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Assigned Complaints Queue</CardTitle>
            <CardDescription>
              Open any complaint to update field status and upload resolution evidence.
            </CardDescription>
          </div>
          <Link href="/complaints">
            <Button variant="outline" size="sm">
              Open Full Queue
            </Button>
          </Link>
        </CardHeader>
        <CardContent>
          {assignedList.items.length === 0 ? (
            <p className="text-sm text-grey-500 py-4">
              No complaints are currently assigned to you.
            </p>
          ) : (
            <div className="divide-y divide-grey-100">
              {assignedList.items.map((item) => (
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
                      {item.category.name} • {item.district.name}, {item.state.name}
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

export default function OfficerDashboardPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Officer Desk" />}>
      <OfficerDashboardContent />
    </Suspense>
  );
}
