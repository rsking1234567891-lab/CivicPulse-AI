export interface CivicMetricSummary {
  totalComplaints: number;
  resolvedComplaints: number;
  pendingComplaints: number;
  slaComplianceRate: number;
  averageResolutionHours: number;
}

export interface JurisdictionAnalyticsFilter {
  stateCode?: string;
  districtCode?: string;
  localBodyId?: string;
  fromDate?: string;
  toDate?: string;
}
