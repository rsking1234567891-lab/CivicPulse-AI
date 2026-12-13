import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Clock,
  Image as ImageIcon,
  MapPin,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  LoadingState,
} from "@/components/ui";
import { AIInsightsPanel } from "@/features/complaints/components/ai-insights-panel";
import { ComplaintDetailActions } from "@/features/complaints/components/complaint-detail-client";
import {
  ComplaintPriorityBadge,
  ComplaintStatusBadge,
} from "@/features/complaints/components/status-badge";
import { AuthorizationError, getPrismaClient, NotFoundError } from "@/lib";
import { requirePageAuth } from "@/lib/auth";
import { ComplaintService } from "@/services";
import type { ComplaintPriority } from "@/types";
import { formatIndianDateTime } from "@/utils";

async function ComplaintDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requirePageAuth();
  const { id } = await params;
  const complaintService = new ComplaintService();

  let complaint: Awaited<ReturnType<ComplaintService["getForViewer"]>>;
  try {
    complaint = await complaintService.getForViewer(id, {
      id: session.user.id,
      role: session.user.role,
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      redirect("/access-denied");
    }
    if (error instanceof NotFoundError) {
      notFound();
    }
    throw error;
  }

  const prisma = getPrismaClient();
  const [taxonomyCategories, taxonomyDepartments] = await Promise.all([
    prisma.complaintCategory.findMany({
      select: { code: true, name: true },
    }),
    prisma.department.findMany({
      select: { code: true, name: true },
    }),
  ]);

  const categoryNames = new Map(
    taxonomyCategories.map((item) => [item.code, item.name])
  );
  const departmentNames = new Map(
    taxonomyDepartments.map((item) => [item.code, item.name])
  );

  const sanitizedAnalyses = complaint.aiAnalyses.map((entry) => ({
    id: entry.id,
    provider: entry.provider,
    modelName: entry.modelName,
    predictedCategoryCode: entry.predictedCategoryCode,
    predictedCategoryName: entry.predictedCategoryCode
      ? categoryNames.get(entry.predictedCategoryCode) ?? null
      : null,
    predictedDepartmentCode: entry.predictedDepartmentCode,
    predictedDepartmentName: entry.predictedDepartmentCode
      ? departmentNames.get(entry.predictedDepartmentCode) ?? null
      : null,
    predictedPriority: (entry.predictedPriority as ComplaintPriority | null) ?? null,
    confidenceScore: entry.confidenceScore,
    sentimentScore: entry.sentimentScore,
    summary: entry.summary,
    keywords: entry.keywords,
    analyzedAt: entry.analyzedAt.toISOString(),
  }));

  const serializedRecommendations = complaint.aiRecommendations.map((rec) => ({
    id: rec.id,
    recommendedDepartmentId: rec.recommendedDepartmentId,
    recommendedDepartment: rec.recommendedDepartment
      ? {
          id: rec.recommendedDepartment.id,
          code: rec.recommendedDepartment.code,
          name: rec.recommendedDepartment.name,
        }
      : null,
    recommendedPriority:
      (rec.recommendedPriority as ComplaintPriority | null) ?? null,
    suggestedAction: rec.suggestedAction,
    confidenceScore: rec.confidenceScore,
    isAccepted: rec.isAccepted,
    createdAt: rec.createdAt.toISOString(),
  }));

  const locationParts = [
    complaint.locality?.name,
    complaint.ward?.name,
    complaint.municipality?.name,
    complaint.city?.name,
    complaint.district.name,
    complaint.state.name,
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/complaints">
          <Button variant="ghost" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Back to Complaints
          </Button>
        </Link>
        <Badge variant="navy">Citizen Ownership &amp; RBAC Protected</Badge>
      </div>

      {/* Header Card */}
      <Card className="overflow-hidden">
        <CardHeader className="bg-navy-900 text-white border-b-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-cyan-400 bg-navy-800 px-3 py-1 rounded-md border border-cyan-400/30">
                {complaint.complaintNumber}
              </span>
              <ComplaintStatusBadge status={complaint.status} />
              <ComplaintPriorityBadge priority={complaint.priority} />
            </div>
            <span className="text-xs text-grey-300">
              Submitted {formatIndianDateTime(complaint.submittedAt)}
            </span>
          </div>
          <CardTitle className="mt-3 text-2xl text-white">
            {complaint.title}
          </CardTitle>
          <CardDescription className="text-grey-200">
            Category: {complaint.category.name}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-grey-500">
              Description
            </h2>
            <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-navy-900">
              {complaint.description}
            </p>
          </div>

          <div className="grid gap-4 border-t border-grey-100 pt-5 sm:grid-cols-3">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-bold text-grey-500">
                <MapPin className="h-3.5 w-3.5 text-cyan-700" />
                Location
              </p>
              <p className="text-sm font-semibold text-navy-900">
                {locationParts.join(", ")}
              </p>
              {complaint.pinCode ? (
                <p className="font-mono text-xs text-grey-600">
                  PIN: {complaint.pinCode}
                </p>
              ) : null}
              {complaint.addressLine ? (
                <p className="text-xs text-grey-600">{complaint.addressLine}</p>
              ) : null}
              {complaint.latitude !== null && complaint.longitude !== null ? (
                <p className="font-mono text-[11px] text-grey-500">
                  GPS: {complaint.latitude.toFixed(5)}, {complaint.longitude.toFixed(5)}
                </p>
              ) : null}
            </div>

            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-bold text-grey-500">
                <Building2 className="h-3.5 w-3.5 text-cyan-700" />
                Assigned Department
              </p>
              <p className="text-sm font-semibold text-navy-900">
                {complaint.department?.name ?? "Pending Triage"}
              </p>
              {complaint.slaDueAt ? (
                <p className="flex items-center gap-1 text-xs text-grey-600">
                  <Clock className="h-3.5 w-3.5" />
                  SLA Target: {formatIndianDateTime(complaint.slaDueAt)}
                </p>
              ) : null}
            </div>

            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-xs font-bold text-grey-500">
                <UserCheck className="h-3.5 w-3.5 text-cyan-700" />
                Assigned Officer
              </p>
              {complaint.assignedOfficer ? (
                <>
                  <p className="text-sm font-semibold text-navy-900">
                    {complaint.assignedOfficer.fullName}
                  </p>
                  <p className="text-xs text-grey-600">
                    {complaint.assignedOfficer.officerProfile?.designation ??
                      "Assigned Municipal Officer"}
                  </p>
                </>
              ) : (
                <p className="text-sm text-grey-500">Not yet assigned</p>
              )}
              {complaint.resolvedAt ? (
                <p className="text-xs font-medium text-emerald-700">
                  Resolved: {formatIndianDateTime(complaint.resolvedAt)}
                </p>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Role-based Actions */}
      <ComplaintDetailActions
        complaintId={complaint.id}
        currentStatus={complaint.status}
        currentDepartmentId={complaint.departmentId}
        viewerRole={session.user.role}
        isOwner={complaint.citizenId === session.user.id}
      />

      {/* AI Triage Insights & Recommendations */}
      <AIInsightsPanel
        complaintId={complaint.id}
        viewerRole={session.user.role}
        analyses={sanitizedAnalyses}
        recommendations={serializedRecommendations}
      />

      {/* Evidence Gallery */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-cyan-700" />
            <span>Photographic Evidence ({complaint.media.length})</span>
          </CardTitle>
          <CardDescription>
            Served exclusively through authenticated access-controlled storage endpoints.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {complaint.media.length === 0 ? (
            <p className="text-sm text-grey-500">No evidence images uploaded yet.</p>
          ) : (
            <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 md:grid-cols-3">
              {complaint.media.map((item) => (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-xl border border-grey-200 bg-grey-50"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.fileUrl}
                    alt={`Complaint evidence (${item.purpose})`}
                    className="h-48 w-full object-cover"
                  />
                  <div className="flex items-center justify-between px-3 py-2 text-xs">
                    <Badge variant="neutral">{item.purpose.replaceAll("_", " ")}</Badge>
                    <span className="text-grey-500">
                      {item.fileSizeBytes
                        ? `${Math.round(item.fileSizeBytes / 1024)} KB`
                        : item.mimeType}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Duplicate Detection Matches (if any) */}
      {complaint.duplicateChecksAsSource.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-cyan-700" />
              <span>Related / Potential Duplicate Complaints</span>
            </CardTitle>
            <CardDescription>
              Flagged automatically for review; complaints are never merged or deleted automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {complaint.duplicateChecksAsSource.map((dup) => (
              <div
                key={dup.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-grey-200 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-mono font-bold text-navy-900">
                    {dup.duplicateComplaint.complaintNumber}
                  </span>{" "}
                  <span className="text-grey-700">{dup.duplicateComplaint.title}</span>
                </div>
                <div className="flex items-center gap-2">
                  <ComplaintStatusBadge status={dup.duplicateComplaint.status} />
                  <Badge variant="warning">
                    {Math.round(dup.similarityScore * 100)}% similarity
                  </Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* Immutable Status History Timeline */}
      <Card>
        <CardHeader>
          <CardTitle>Complaint Status History</CardTitle>
          <CardDescription>
            Immutable chronological audit trail of every workflow transition.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="space-y-4">
            {complaint.statusHistory.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-col gap-1 border-l-2 border-cyan-500 pl-4 py-1"
              >
                <div className="flex flex-wrap items-center gap-2">
                  {entry.previousStatus ? (
                    <>
                      <ComplaintStatusBadge status={entry.previousStatus} />
                      <span className="text-xs text-grey-500">→</span>
                    </>
                  ) : null}
                  <ComplaintStatusBadge status={entry.newStatus} />
                  <span className="text-xs text-grey-500">
                    {formatIndianDateTime(entry.changedAt)}
                  </span>
                </div>
                {entry.reason ? (
                  <p className="text-sm text-navy-900">{entry.reason}</p>
                ) : null}
                {entry.changedBy ? (
                  <p className="text-xs text-grey-500">
                    Updated by {entry.changedBy.fullName} ({entry.changedBy.role})
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}

export default function ComplaintDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<LoadingState title="Loading Complaint Details" />}>
      <ComplaintDetailContent params={params} />
    </Suspense>
  );
}
