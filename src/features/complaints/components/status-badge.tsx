import { Badge, type BadgeVariant } from "@/components/ui";
import type { ComplaintPriority, ComplaintStatus } from "@/types";

const STATUS_VARIANT_MAP: Record<ComplaintStatus, BadgeVariant> = {
  SUBMITTED: "navy",
  UNDER_REVIEW: "cyan",
  UNDER_VERIFICATION: "cyan",
  VERIFIED: "cyan",
  ASSIGNED: "navy",
  IN_PROGRESS: "warning",
  RESOLVED: "success",
  REOPENED: "warning",
  REJECTED: "danger",
};

const PRIORITY_VARIANT_MAP: Record<ComplaintPriority, BadgeVariant> = {
  LOW: "neutral",
  MEDIUM: "navy",
  HIGH: "warning",
  CRITICAL: "danger",
};

export function ComplaintStatusBadge({ status }: { status: string }) {
  const variant =
    STATUS_VARIANT_MAP[status as ComplaintStatus] ?? "neutral";
  return <Badge variant={variant}>{status.replaceAll("_", " ")}</Badge>;
}

export function ComplaintPriorityBadge({ priority }: { priority: string }) {
  const variant =
    PRIORITY_VARIANT_MAP[priority as ComplaintPriority] ?? "neutral";
  return <Badge variant={variant}>{priority}</Badge>;
}
