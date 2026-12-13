"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, CheckCircle2, X } from "lucide-react";
import { Button, Input } from "@/components/ui";

export interface AIRecommendationActionsProps {
  complaintId: string;
  recommendationId: string;
  recommendedDepartmentName?: string | null;
  recommendedPriority?: string | null;
  onReviewed?: () => void;
}

export function AIRecommendationActions({
  complaintId,
  recommendationId,
  recommendedDepartmentName,
  recommendedPriority,
  onReviewed,
}: AIRecommendationActionsProps) {
  const router = useRouter();
  const [pendingDecision, setPendingDecision] = React.useState<
    "ACCEPT" | "REJECT" | null
  >(null);
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [completedDecision, setCompletedDecision] = React.useState<
    "ACCEPT" | "REJECT" | null
  >(null);

  async function handleConfirmDecision() {
    if (!pendingDecision) return;

    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch(
        `/api/complaints/${complaintId}/recommendations/${recommendationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision: pendingDecision,
            applyDepartment: true,
            applyPriority: true,
            notes: notes.trim() || undefined,
          }),
        }
      );

      const payload = (await res.json()) as {
        success: boolean;
        error?: { message: string };
      };

      if (!res.ok || !payload.success) {
        setError(
          payload.error?.message ?? "Unable to submit recommendation decision."
        );
        return;
      }

      setCompletedDecision(pendingDecision);
      setPendingDecision(null);
      setNotes("");
      onReviewed?.();
      router.refresh();
    } catch {
      setError("Network error while reviewing AI recommendation.");
    } finally {
      setSubmitting(false);
    }
  }

  if (completedDecision) {
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900"
      >
        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
        <span>
          {completedDecision === "ACCEPT"
            ? "Recommendation accepted and applied to complaint."
            : "Recommendation rejected; complaint fields unchanged."}
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-700 mt-0.5" />
          <span>{error}</span>
        </div>
      ) : null}

      {pendingDecision ? (
        <div
          role="region"
          aria-label="Confirm AI recommendation decision"
          className="rounded-lg border border-navy-200 bg-grey-50 p-3 space-y-2.5"
        >
          <p className="text-xs font-semibold text-navy-900">
            {pendingDecision === "ACCEPT"
              ? `Confirm accepting AI recommendation?${
                  recommendedDepartmentName || recommendedPriority
                    ? ` This will apply ${[
                        recommendedDepartmentName
                          ? `department "${recommendedDepartmentName}"`
                          : null,
                        recommendedPriority ? `priority ${recommendedPriority}` : null,
                      ]
                        .filter(Boolean)
                        .join(" and ")} and record an audit entry.`
                    : " This will apply the recommendation and record an audit entry."
                }`
              : "Confirm rejecting AI recommendation? The complaint's current department, priority, and status will remain unchanged."}
          </p>

          <Input
            type="text"
            aria-label="Optional review notes"
            placeholder="Optional admin review notes..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={1000}
            disabled={submitting}
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={pendingDecision === "ACCEPT" ? "accent" : "danger"}
              isLoading={submitting}
              onClick={handleConfirmDecision}
            >
              {pendingDecision === "ACCEPT" ? "Confirm Accept" : "Confirm Reject"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={submitting}
              onClick={() => {
                setPendingDecision(null);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="accent"
            leftIcon={<Check className="h-3.5 w-3.5" />}
            onClick={() => {
              setError(null);
              setPendingDecision("ACCEPT");
            }}
          >
            Accept
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            leftIcon={<X className="h-3.5 w-3.5" />}
            onClick={() => {
              setError(null);
              setPendingDecision("REJECT");
            }}
          >
            Reject
          </Button>
        </div>
      )}
    </div>
  );
}
