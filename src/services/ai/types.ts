import type { ComplaintPriority } from "@/types";

export interface AiTriageInput {
  title: string;
  description: string;
  categoryHint?: string;
  stateCode?: string;
  districtCode?: string;
  imageUrls?: string[];
}

export interface AiTriageResult {
  suggestedCategoryCode: string;
  suggestedDepartmentCode: string;
  suggestedPriority: ComplaintPriority;
  confidenceScore: number;
  summary: string;
  keywords: string[];
  potentialDuplicateIds: string[];
}

export interface AiTriageProvider {
  readonly providerName: string;
  triageComplaint(input: AiTriageInput): Promise<AiTriageResult>;
}
