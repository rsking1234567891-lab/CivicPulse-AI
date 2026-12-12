import type { UserRole } from "@/types";

export interface OfficerAssignmentProfile {
  officerId: string;
  employeeCode: string;
  departmentCode: string;
  role: Exclude<UserRole, "CITIZEN">;
  stateCode: string;
  districtCode: string;
  wardCode?: string;
  isActive: boolean;
}

export interface FieldResolutionPayload {
  complaintId: string;
  officerId: string;
  resolutionNotes: string;
  evidenceImageUrls?: string[];
}
