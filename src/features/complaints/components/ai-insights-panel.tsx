"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Sparkles } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import type { ComplaintPriority, UserRole } from "@/types";
import { AIRecommendationActions } from "./ai-recommendation-actions";
import { formatConfidencePercent, formatSentimentLabel } from "./ai-formatters";
import { ComplaintPriorityBadge } from "./status-badge";

export interface SanitizedAIAnalysisView {
  id: string;
  provider: string;
  modelName: string;
  predictedCategoryCode: string | null;
  predictedCategoryName?: string | null;
  predictedDepartmentCode: string | null;
  predictedDepartmentName?: string | null;
  predictedPriority: ComplaintPriority | null;
  confidenceScore: number;
  sentimentScore: number | null;
  summary: string;
  keywords: string[];
  analyzedAt: string;
}

export interface SanitizedAIRecommendationView {
  id: string;
  recommendedDepartmentId: string | null;
  recommendedDepartment?: {
    id: string;
    code: string;
    name: string;
  } | null;
  recommendedPriority: ComplaintPriority | null;
  suggestedAction: string;
  confidenceScore: number;
  isAccepted: boolean | null;
  createdAt: string;
}

export interface AIInsightsPanelProps {
  complaintId: string;
  viewerRole: UserRole;
  analyses: SanitizedAIAnalysisView[];
  recommendations: SanitizedAIRecommendationView[];
}

export function AIInsightsPanel({
  complaintId,
  viewerRole,
  analyses,
  recommendations,
}: AIInsightsPanelProps) {
  const router = useRouter();
  const [analyzing, setAnalyzing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const isAdmin = viewerRole === "ADMIN" || viewerRole === "SUPER_ADMIN";
  const isOfficer = viewerRole === "OFFICER";
  const canRunAnalysis = isAdmin || isOfficer;

  const latestAnalysis = analyses[0] ?? null;
  const latestRecommendation = recommendations[0] ?? null;

  async function handleRunAnalysis() {
    setError(null);
    setSuccess(null);
    setAnalyzing(true);

    try {
      const res = await fetch(`/api/complaints/${complaintId}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const payload = (await res.json()) as {
        success: boolean;
        error?: { message: string };
      };

      if (!res.ok || !payload.success) {
        setError(
          payload.error?.message ??
            "AI complaint analysis is currently unavailable."
        );
        return;
      }

      setSuccess("AI complaint analysis completed and saved.");
      router.refresh();
    } catch {
      setError("Network error while running AI complaint analysis.");
    } finally {
      setAnalyzing(false);
    }
  }

  const sentiment =
    latestAnalysis?.sentimentScore !== null &&
    latestAnalysis?.sentimentScore !== undefined
      ? formatSentimentLabel(latestAnalysis.sentimentScore)
      : null;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-700" />
            <span>AI Complaint Analysis &amp; Triage Insights</span>
          </CardTitle>
          <CardDescription>
            Advisory AI classification, urgency scoring, and routing recommendations. Human approval is required before updating complaint department, priority, or status.
          </CardDescription>
        </div>
        {canRunAnalysis ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            isLoading={analyzing}
            leftIcon={<Sparkles className="h-3.5 w-3.5 text-cyan-700" />}
            onClick={handleRunAnalysis}
          >
            {latestAnalysis ? "Re-run AI Analysis" : "Run AI Analysis"}
          </Button>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-5">
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs font-medium text-red-800"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-700 mt-0.5" />
            <span>{error}</span>
          </div>
        ) : null}

        {success ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-medium text-emerald-900"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
            <span>{success}</span>
          </div>
        ) : null}

        {!latestAnalysis ? (
          <div className="rounded-xl border border-grey-200 bg-grey-50 p-4 text-sm text-grey-600">
            No AI analysis is available for this complaint yet.
            {canRunAnalysis
              ? ' Use "Run AI Analysis" when the AI service is configured.'
              : " Official department review remains active."}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-grey-200 bg-grey-50/70 p-3 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-grey-500">
                  Predicted Category
                </p>
                <p className="text-sm font-semibold text-navy-900">
                  {latestAnalysis.predictedCategoryName ??
                    latestAnalysis.predictedCategoryCode ??
                    "Not predicted"}
                </p>
                {latestAnalysis.predictedCategoryCode ? (
                  <p className="font-mono text-[11px] text-grey-500">
                    {latestAnalysis.predictedCategoryCode}
                  </p>
                ) : null}
              </div>

              <div className="rounded-lg border border-grey-200 bg-grey-50/70 p-3 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-grey-500">
                  Predicted Department
                </p>
                <p className="text-sm font-semibold text-navy-900">
                  {latestAnalysis.predictedDepartmentName ??
                    latestAnalysis.predictedDepartmentCode ??
                    "Not predicted"}
                </p>
                {latestAnalysis.predictedDepartmentCode ? (
                  <p className="font-mono text-[11px] text-grey-500">
                    {latestAnalysis.predictedDepartmentCode}
                  </p>
                ) : null}
              </div>

              <div className="rounded-lg border border-grey-200 bg-grey-50/70 p-3 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-grey-500">
                  Predicted Priority &amp; Confidence
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {latestAnalysis.predictedPriority ? (
                    <ComplaintPriorityBadge
                      priority={latestAnalysis.predictedPriority}
                    />
                  ) : null}
                  <Badge variant="cyan">
                    {formatConfidencePercent(latestAnalysis.confidenceScore)} confidence
                  </Badge>
                </div>
              </div>

              <div className="rounded-lg border border-grey-200 bg-grey-50/70 p-3 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-grey-500">
                  Sentiment Signal
                </p>
                {sentiment ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={sentiment.variant}>{sentiment.label}</Badge>
                    <span className="font-mono text-xs text-grey-600">
                      ({sentiment.formattedScore})
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-grey-500">Not scored</p>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-grey-200 bg-white p-4 space-y-3">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-grey-500">
                  AI Complaint Summary
                </h3>
                <p className="mt-1 text-sm text-navy-900 leading-relaxed">
                  {latestAnalysis.summary}
                </p>
              </div>

              {latestRecommendation?.suggestedAction ? (
                <div className="border-t border-grey-100 pt-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-grey-500">
                    Suggested Action
                  </h3>
                  <p className="mt-1 text-sm text-navy-900">
                    {latestRecommendation.suggestedAction}
                  </p>
                </div>
              ) : null}

              {latestAnalysis.keywords.length > 0 ? (
                <div className="border-t border-grey-100 pt-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-grey-500 mb-2">
                    Extracted Keywords
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {latestAnalysis.keywords.map((keyword) => (
                      <Badge key={keyword} variant="neutral">
                        {keyword}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}

              <p className="text-[11px] text-grey-500">
                Engine: {latestAnalysis.provider} ({latestAnalysis.modelName})
              </p>
            </div>
          </div>
        )}

        {/* Recommendations section (hidden from citizens via server & RBAC) */}
        {(isAdmin || isOfficer) && recommendations.length > 0 ? (
          <div className="space-y-3 border-t border-grey-100 pt-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-grey-500">
              AI Routing &amp; Priority Recommendations ({recommendations.length})
            </h3>
            <div className="space-y-3">
              {recommendations.map((rec) => (
                <div
                  key={rec.id}
                  className="rounded-xl border border-grey-200 bg-grey-50/70 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {rec.recommendedDepartment ? (
                        <Badge variant="navy">
                          Dept: {rec.recommendedDepartment.name}
                        </Badge>
                      ) : null}
                      {rec.recommendedPriority ? (
                        <ComplaintPriorityBadge priority={rec.recommendedPriority} />
                      ) : null}
                      <Badge variant="cyan">
                        {formatConfidencePercent(rec.confidenceScore)} confidence
                      </Badge>
                    </div>

                    {rec.isAccepted === true ? (
                      <Badge variant="success">Accepted</Badge>
                    ) : rec.isAccepted === false ? (
                      <Badge variant="danger">Rejected</Badge>
                    ) : (
                      <Badge variant="warning">Pending Admin Review</Badge>
                    )}
                  </div>

                  <p className="text-sm text-navy-900">{rec.suggestedAction}</p>

                  {isAdmin && rec.isAccepted === null ? (
                    <AIRecommendationActions
                      complaintId={complaintId}
                      recommendationId={rec.id}
                      recommendedDepartmentName={rec.recommendedDepartment?.name}
                      recommendedPriority={rec.recommendedPriority}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
