import { Suspense } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, FilePlus2, FileText, Wrench } from "lucide-react";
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

async function CitizenDashboardContent() {
  const session = await requirePageAuth(["CITIZEN", "SUPER_ADMIN"]);
  const prisma = getPrismaClient();
  const complaintService = new ComplaintService(prisma);

  const [total, inProgress, resolved, recent] = await Promise.all([
    prisma.complaint.count({ where: { citizenId: session.user.id } }),
    prisma.complaint.count({
      where: {
        citizenId: session.user.id,
        status: { in: ["SUBMITTED", "UNDER_REVIEW", "ASSIGNED", "IN_PROGRESS", "REOPENED"] },
      },
    }),
    prisma.complaint.count({
      where: { citizenId: session.user.id, status: "RESOLVED" },
    }),
    complaintService.list({ citizenId: session.user.id, page: 1, pageSize: 5 }),
  ]);

  return (
    <DashboardShell
      session={session}
      portalTitle="Citizen Dashboard"
      portalDescription="Submit civic grievances, monitor real-time status updates, and track resolution progress."
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          title="My Total Complaints"
          value={total}
          icon={<FileText className="h-5 w-5" />}
          accent="navy"
        />
        <StatCard
          title="Active / Open"
          value={inProgress}
          icon={<Clock className="h-5 w-5" />}
          accent="cyan"
        />
        <StatCard
          title="Resolved"
          value={resolved}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="neutral"
        />
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Recent Complaints</CardTitle>
            <CardDescription>
              Your most recently submitted civic issues and their current status.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/complaints/new">
              <Button variant="primary" size="sm" leftIcon={<FilePlus2 className="h-4 w-4" />}>
                Submit Complaint
              </Button>
            </Link>
            <Link href="/complaints">
              <Button variant="outline" size="sm" leftIcon={<Wrench className="h-4 w-4" />}>
                View All
              </Button>
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {recent.items.length === 0 ? (
            <p className="text-sm text-grey-500 py-4">
              You have not submitted any complaints yet. Click &ldquo;Submit Complaint&rdquo; to report a civic issue.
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

export default function CitizenDashboardPage() {
  return (
    <Suspense fallback={<LoadingState title="Loading Citizen Dashboard" />}>
      <CitizenDashboardContent />
    </Suspense>
  );
}
