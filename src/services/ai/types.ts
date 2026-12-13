import type { ComplaintPriority } from "@/types";

export interface TaxonomyCategoryOption {
  code: string;
  name: string;
  description?: string | null;
  departmentCode: string;
  defaultPriority: ComplaintPriority;
}

export interface TaxonomyDepartmentOption {
  code: string;
  name: string;
  description?: string | null;
}

export interface CivicTaxonomy {
  categories: TaxonomyCategoryOption[];
  departments: TaxonomyDepartmentOption[];
}

export interface AiTriageInput {
  title: string;
  description: string;
  categoryHint?: string;
  stateCode?: string;
  stateName?: string;
  districtCode?: string;
  districtName?: string;
  localityName?: string;
  addressLine?: string;
  imageUrls?: string[];
  taxonomy?: CivicTaxonomy;
}

export interface AiTriageResult {
  suggestedCategoryCode: string;
  suggestedDepartmentCode: string;
  suggestedPriority: ComplaintPriority;
  confidenceScore: number;
  sentimentScore: number;
  summary: string;
  keywords: string[];
  suggestedAction: string;
  potentialDuplicateIds: string[];
  provider: string;
  modelName: string;
  rawResponse?: Record<string, unknown>;
}

export interface AiTriageProvider {
  readonly providerName: string;
  triageComplaint(input: AiTriageInput): Promise<AiTriageResult>;
}
