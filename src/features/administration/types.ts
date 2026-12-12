import type { ComplaintPriority, LocalBodyType } from "@/types";

export interface SlaPolicy {
  categoryCode: string;
  priority: ComplaintPriority;
  targetResolutionHours: number;
  escalationLevel: number;
}

export interface JurisdictionScope {
  stateCode: string;
  districtCode?: string;
  localBodyId?: string;
  localBodyType?: LocalBodyType;
  wardCode?: string;
}
