import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceAiRateLimit,
  handleApiError,
  parseValidatedJsonBody,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiPermission,
} from "@/lib/auth";
import { AIAnalysisService } from "@/services";

const reviewRecommendationBodySchema = z
  .object({
    decision: z.enum(["ACCEPT", "REJECT"]),
    applyDepartment: z.boolean().optional().default(true),
    applyPriority: z.boolean().optional().default(true),
    notes: z.string().trim().max(1000).optional(),
  })
  .strict();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; recId: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiPermission("complaint:assign");
    const { id, recId } = await context.params;

    const rateLimit = await enforceAiRateLimit(
      "review",
      session.user.id,
      meta.ipAddress
    );

    const body = await parseValidatedJsonBody(
      request,
      reviewRecommendationBodySchema
    );

    const aiService = new AIAnalysisService();
    const result = await aiService.reviewRecommendation({
      complaintId: id,
      recommendationId: recId,
      decision: body.decision,
      applyDepartment: body.applyDepartment,
      applyPriority: body.applyPriority,
      notes: body.notes,
      reviewerId: session.user.id,
      reviewerRole: session.user.role,
    });

    return NextResponse.json(
      {
        success: true,
        data: result,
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
