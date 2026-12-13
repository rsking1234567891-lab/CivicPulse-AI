import { Suspense } from "react";
import Link from "next/link";
import { Building2, CheckCircle2, ClipboardCheck, Layers, Sparkles } from "lucide-react";
import {
  Badge,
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
  formatConfidencePercent,
  formatSentimentLabel,
} from "@/features/complaints/components/ai-formatters";
import { AIRecommendationActions } from "@/features/complaints/components/ai-recommendation-actions";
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

  const [
    totalComplaints,
    pendingTriage,
    resolvedComplaints,
    activeDepartments,
    recent,
    pendingAiCount,
    pendingRecommendations,
  ] = await Promise.all([
    prisma.complaint.count(),
    prisma.complaint.count({
      where: { status: { in: ["SUBMITTED", "UNDER_REVIEW", "REOPENED"] } },
    }),
    prisma.complaint.count({ where: { status: "RESOLVED" } }),
    prisma.department.count({ where: { isActive: true } }),
    complaintService.list({ page: 1, pageSize: 10 }),
    prisma.aIRecommendation.count({ where: { isAccepted: null } }),
    prisma.aIRecommendation.findMany({
      where: { isAccepted: null },
      orderBy: { createdAt: "desc" },
      take: 8,
      include: {
        recommendedDepartment: {
          select: { id: true, code: true, name: true },
        },
        complaint: {
          select: {
            id: true,
            complaintNumber: true,
            title: true,
            status: true,
            priority: true,
            department: { select: { name: true } },
            category: { select: { name: true } },
            aiAnalyses: {
              orderBy: { analyzedAt: "desc" },
              take: 1,
              select: {
                summary: true,
                predictedCategoryCode: true,
                sentimentScore: true,
              },
            },
          },
        },
      },
    }),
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

      {/* Pending AI Triage Recommendations */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-cyan-700" />
              <span>AI Triage Recommendations</span>
            </CardTitle>
            <CardDescription>
              Review advisory department and priority recommendations. Changes apply only after explicit administrator approval.
            </CardDescription>
          </div>
          <Badge variant={pendingAiCount > 0 ? "warning" : "neutral"}>
            {pendingAiCount} Pending Review
          </Badge>
        </CardHeader>
        <CardContent>
          {pendingRecommendations.length === 0 ? (
            <p className="text-sm text-grey-500 py-4">
              No pending AI triage recommendations awaiting review.
            </p>
          ) : (
            <div className="space-y-4">
              {pendingRecommendations.map((rec) => {
                const latestAnalysis = rec.complaint.aiAnalyses[0];
                const sentiment =
                  latestAnalysis?.sentimentScore !== null &&
                  latestAnalysis?.sentimentScore !== undefined
                    ? formatSentimentLabel(latestAnalysis.sentimentScore)
                    : null;

                return (
                  <div
                    key={rec.id}
                    className="rounded-xl border border-grey-200 bg-grey-50/50 p-4 space-y-3"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/complaints/${rec.complaint.id}`}
                            className="font-mono text-xs font-bold text-cyan-700 hover:underline"
                          >
                            {rec.complaint.complaintNumber}
                          </Link>
                          <ComplaintStatusBadge status={rec.complaint.status} />
                          <span className="text-[11px] text-grey-500">Current:</span>
                          <ComplaintPriorityBadge priority={rec.complaint.priority} />
                        </div>
                        <Link
                          href={`/complaints/${rec.complaint.id}`}
                          className="block text-sm font-semibold text-navy-900 hover:underline"
                        >
                          {rec.complaint.title}
                        </Link>
                        <p className="text-xs text-grey-500">
                          {rec.complaint.category.name}
                          {rec.complaint.department
                            ? ` • Current Dept: ${rec.complaint.department.name}`
                            : ""}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {rec.recommendedDepartment ? (
                          <Badge variant="navy">
                            AI Dept: {rec.recommendedDepartment.name}
                          </Badge>
                        ) : null}
                        {rec.recommendedPriority ? (
                          <ComplaintPriorityBadge priority={rec.recommendedPriority} />
                        ) : null}
                        <Badge variant="cyan">
                          {formatConfidencePercent(rec.confidenceScore)} confidence
                        </Badge>
                        {sentiment ? (
                          <Badge variant={sentiment.variant}>{sentiment.label}</Badge>
                        ) : null}
                      </div>
                    </div>

                    {latestAnalysis?.summary ? (
                      <p className="text-xs text-grey-700">
                        <span className="font-semibold text-navy-900">AI Summary:</span>{" "}
                        {latestAnalysis.summary}
                      </p>
                    ) : null}

                    <p className="text-xs text-navy-900">
                      <span className="font-semibold text-grey-600">
                        Suggested Action:
                      </span>{" "}
                      {rec.suggestedAction}
                    </p>

                    <AIRecommendationActions
                      complaintId={rec.complaint.id}
                      recommendationId={rec.id}
                      recommendedDepartmentName={rec.recommendedDepartment?.name}
                      recommendedPriority={rec.recommendedPriority}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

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
