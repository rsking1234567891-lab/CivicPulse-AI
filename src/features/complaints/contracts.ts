import { z } from "zod";
import type { ComplaintStatus } from "@/types";

export const createComplaintSchema = z.object({
  title: z.string().trim().min(5, "Title must be at least 5 characters").max(160),
  description: z
    .string()
    .trim()
    .min(15, "Description must be at least 15 characters")
    .max(4000),
  categoryCode: z.string().trim().min(2).max(64).optional(),
  stateCode: z.string().trim().min(2).max(10),
  districtCode: z.string().trim().min(2).max(32),
  localBodyId: z.string().trim().min(1).optional(),
  wardCode: z.string().trim().min(1).optional(),
  pinCode: z
    .string()
    .trim()
    .regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit Indian PIN code")
    .optional(),
  addressLine: z.string().trim().max(300).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
});

export type CreateComplaintInput = z.infer<typeof createComplaintSchema>;

/**
 * Valid complaint lifecycle transitions enforced at the domain boundary.
 */
export const COMPLAINT_STATUS_TRANSITIONS: Record<
  ComplaintStatus,
  readonly ComplaintStatus[]
> = {
  SUBMITTED: ["UNDER_REVIEW", "UNDER_VERIFICATION", "VERIFIED", "ASSIGNED", "REJECTED"],
  UNDER_REVIEW: ["ASSIGNED", "IN_PROGRESS", "RESOLVED", "REJECTED"],
  UNDER_VERIFICATION: ["UNDER_REVIEW", "VERIFIED", "ASSIGNED", "REJECTED"],
  VERIFIED: ["ASSIGNED", "IN_PROGRESS", "REJECTED"],
  ASSIGNED: ["UNDER_REVIEW", "IN_PROGRESS", "REJECTED"],
  IN_PROGRESS: ["RESOLVED", "UNDER_REVIEW", "UNDER_VERIFICATION"],
  RESOLVED: ["REOPENED"],
  REOPENED: ["UNDER_REVIEW", "UNDER_VERIFICATION", "ASSIGNED", "IN_PROGRESS"],
  REJECTED: [],
};

export function canTransitionComplaintStatus(
  current: ComplaintStatus,
  next: ComplaintStatus
): boolean {
  return COMPLAINT_STATUS_TRANSITIONS[current].includes(next);
}
