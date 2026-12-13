import { z } from "zod";
import type { CivicTaxonomy } from "./types";

export const AI_TRIAGE_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;

export const aiTriageInputSchema = z.object({
  title: z.string().trim().min(3, "Complaint title is required for AI triage").max(300),
  description: z
    .string()
    .trim()
    .min(5, "Complaint description is required for AI triage")
    .max(5000),
  categoryHint: z.string().trim().max(100).optional(),
  stateCode: z.string().trim().max(16).optional(),
  stateName: z.string().trim().max(120).optional(),
  districtCode: z.string().trim().max(48).optional(),
  districtName: z.string().trim().max(120).optional(),
  localityName: z.string().trim().max(160).optional(),
  addressLine: z.string().trim().max(300).optional(),
});

/**
 * Creates a strict Zod schema that validates Gemini structured JSON output
 * against the active category and department codes from PostgreSQL.
 */
export function createGeminiTriageResponseSchema(
  allowedCategoryCodes: readonly string[],
  allowedDepartmentCodes: readonly string[]
) {
  const categorySet = new Set(allowedCategoryCodes);
  const departmentSet = new Set(allowedDepartmentCodes);

  return z
    .object({
      suggestedCategoryCode: z
        .string()
        .trim()
        .min(1)
        .refine((code) => categorySet.has(code), {
          message: "AI predicted an unknown or inactive category code.",
        }),
      suggestedDepartmentCode: z
        .string()
        .trim()
        .min(1)
        .refine((code) => departmentSet.has(code), {
          message: "AI predicted an unknown or inactive department code.",
        }),
      suggestedPriority: z.enum(AI_TRIAGE_PRIORITIES),
      confidenceScore: z.number().min(0).max(1),
      sentimentScore: z.number().min(-1).max(1),
      summary: z.string().trim().min(10).max(2000),
      keywords: z.array(z.string().trim().min(1).max(60)).min(1).max(15),
      suggestedAction: z.string().trim().min(5).max(1000),
    })
    .strict();
}

export type GeminiTriagePayload = z.infer<
  ReturnType<typeof createGeminiTriageResponseSchema>
>;

/**
 * Builds an OpenAPI-compatible responseSchema for Gemini structured JSON output,
 * constraining category, department, and priority enums directly at generation time.
 */
export function buildGeminiResponseJsonSchema(taxonomy: CivicTaxonomy) {
  return {
    type: "OBJECT",
    properties: {
      suggestedCategoryCode: {
        type: "STRING",
        enum: taxonomy.categories.map((c) => c.code),
      },
      suggestedDepartmentCode: {
        type: "STRING",
        enum: taxonomy.departments.map((d) => d.code),
      },
      suggestedPriority: {
        type: "STRING",
        enum: [...AI_TRIAGE_PRIORITIES],
      },
      confidenceScore: {
        type: "NUMBER",
      },
      sentimentScore: {
        type: "NUMBER",
      },
      summary: {
        type: "STRING",
      },
      keywords: {
        type: "ARRAY",
        items: { type: "STRING" },
      },
      suggestedAction: {
        type: "STRING",
      },
    },
    required: [
      "suggestedCategoryCode",
      "suggestedDepartmentCode",
      "suggestedPriority",
      "confidenceScore",
      "sentimentScore",
      "summary",
      "keywords",
      "suggestedAction",
    ],
  };
}
