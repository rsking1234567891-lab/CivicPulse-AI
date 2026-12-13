import { Suspense } from "react";
import Link from "next/link";
import { CheckCircle2, ClipboardList, Sparkles, Wrench } from "lucide-react";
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

  const assignedIds = assignedList.items.map((item) => item.id);
  const [recentAnalyses, recentRecommendations, departmentsList] =
    assignedIds.length > 0
      ? await Promise.all([
          prisma.aIAnalysis.findMany({
            where: { complaintId: { in: assignedIds } },
            orderBy: { analyzedAt: "desc" },
            select: {
              complaintId: true,
              predictedDepartmentCode: true,
              predictedPriority: true,
              confidenceScore: true,
              sentimentScore: true,
              summary: true,
            },
          }),
          prisma.aIRecommendation.findMany({
            where: { complaintId: { in: assignedIds } },
            orderBy: { createdAt: "desc" },
            select: {
              complaintId: true,
              recommendedPriority: true,
              suggestedAction: true,
              confidenceScore: true,
              recommendedDepartment: {
                select: { name: true },
              },
            },
          }),
          prisma.department.findMany({
            select: { code: true, name: true },
          }),
        ])
      : [[], [], []];

  const latestAnalysisByComplaint = new Map<
    string,
    (typeof recentAnalyses)[number]
  >();
  for (const entry of recentAnalyses) {
    if (!latestAnalysisByComplaint.has(entry.complaintId)) {
      latestAnalysisByComplaint.set(entry.complaintId, entry);
    }
  }

  const latestRecByComplaint = new Map<
    string,
    (typeof recentRecommendations)[number]
  >();
  for (const rec of recentRecommendations) {
    if (!latestRecByComplaint.has(rec.complaintId)) {
      latestRecByComplaint.set(rec.complaintId, rec);
    }
  }

  const departmentNameByCode = new Map(
    departmentsList.map((dept) => [dept.code, dept.name])
  );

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
              {assignedList.items.map((item) => {
                const analysis = latestAnalysisByComplaint.get(item.id);
                const recommendation = latestRecByComplaint.get(item.id);
                const sentiment =
                  analysis?.sentimentScore !== null &&
                  analysis?.sentimentScore !== undefined
                    ? formatSentimentLabel(analysis.sentimentScore)
                    : null;
                const suggestedDeptName =
                  recommendation?.recommendedDepartment?.name ??
                  (analysis?.predictedDepartmentCode
                    ? departmentNameByCode.get(analysis.predictedDepartmentCode) ??
                      analysis.predictedDepartmentCode
                    : null);
                const suggestedPriority =
                  recommendation?.recommendedPriority ??
                  analysis?.predictedPriority ??
                  null;

                return (
                  <Link
                    key={item.id}
                    href={`/complaints/${item.id}`}
                    className="flex flex-col gap-2 py-3.5 hover:bg-grey-50/70 px-2 rounded-lg transition-colors sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-cyan-700">
                          {item.complaintNumber}
                        </span>
                        <ComplaintStatusBadge status={item.status} />
                        <ComplaintPriorityBadge priority={item.priority} />
                        {sentiment ? (
                          <Badge variant={sentiment.variant}>
                            <Sparkles className="h-3 w-3" />
                            {sentiment.label}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-sm font-semibold text-navy-900">{item.title}</p>
                      <p className="text-xs text-grey-500">
                        {item.category.name} • {item.district.name}, {item.state.name}
                      </p>
                      {analysis || recommendation ? (
                        <div className="rounded-lg border border-cyan-500/20 bg-cyan-50/40 px-3 py-2 space-y-1 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-navy-900 flex items-center gap-1">
                              <Sparkles className="h-3 w-3 text-cyan-700" />
                              AI Insights:
                            </span>
                            {suggestedDeptName ? (
                              <Badge variant="navy">
                                Dept: {suggestedDeptName}
                              </Badge>
                            ) : null}
                            {suggestedPriority ? (
                              <ComplaintPriorityBadge priority={suggestedPriority} />
                            ) : null}
                            {analysis ? (
                              <Badge variant="cyan">
                                {formatConfidencePercent(analysis.confidenceScore)} confidence
                              </Badge>
                            ) : null}
                          </div>
                          {analysis?.summary ? (
                            <p className="text-grey-700">{analysis.summary}</p>
                          ) : null}
                          {recommendation?.suggestedAction ? (
                            <p className="text-navy-900">
                              <span className="font-semibold text-grey-600">
                                Suggested Action:
                              </span>{" "}
                              {recommendation.suggestedAction}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    <span className="text-xs text-grey-500 shrink-0">
                      {formatIndianDateTime(item.submittedAt)}
                    </span>
                  </Link>
                );
              })}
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
