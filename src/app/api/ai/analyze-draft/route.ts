import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceAiRateLimit,
  handleApiError,
  parseValidatedJsonBody,
  throwSafeAiUnavailableError,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiPermission,
} from "@/lib/auth";
import { AIAnalysisService } from "@/services";

const draftTriageRequestSchema = z
  .object({
    title: z.string().trim().min(5, "Title must be at least 5 characters").max(160),
    description: z
      .string()
      .trim()
      .min(15, "Description must be at least 15 characters")
      .max(4000),
    categoryHint: z.string().trim().max(100).optional(),
    stateCode: z.string().trim().max(16).optional(),
    districtCode: z.string().trim().max(48).optional(),
    addressLine: z.string().trim().max(300).optional(),
  })
  .strict();

export async function POST(request: Request): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("complaint:create");
    const body = await parseValidatedJsonBody(request, draftTriageRequestSchema);
    const rateLimit = await enforceAiRateLimit(
      "draft",
      session.user.id,
      meta.ipAddress
    );

    const aiService = new AIAnalysisService();
    const outcome = await aiService.suggestDraftTriage(body);

    if (!outcome.available) {
      throwSafeAiUnavailableError(outcome.status);
    }

    const { suggestion } = outcome;

    return NextResponse.json(
      {
        success: true,
        data: {
          suggestedCategoryCode: suggestion.suggestedCategoryCode,
          suggestedCategoryName: suggestion.suggestedCategoryName ?? null,
          suggestedDepartmentCode: suggestion.suggestedDepartmentCode,
          suggestedDepartmentName: suggestion.suggestedDepartmentName ?? null,
          suggestedPriority: suggestion.suggestedPriority,
          confidenceScore: suggestion.confidenceScore,
          summary: suggestion.summary,
          keywords: suggestion.keywords,
          suggestedAction: suggestion.suggestedAction,
        },
        meta: {
          requestId: meta.requestId,
          timestamp: new Date().toISOString(),
        },
      },
      {
        status: 200,
        headers: {
          "X-Request-Id": meta.requestId,
          "X-RateLimit-Remaining": String(rateLimit.remaining),
          "X-RateLimit-Reset": rateLimit.resetAt.toISOString(),
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    return handleApiError(error, meta.requestId);
  }
}
