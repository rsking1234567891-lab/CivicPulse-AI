import { NextResponse } from "next/server";
import { z } from "zod";
import {
  enforceAiRateLimit,
  handleApiError,
  parseValidatedJsonBody,
  sanitizeAiAnalysisResponse,
  throwSafeAiUnavailableError,
} from "@/lib";
import {
  assertSameOrigin,
  extractRequestMeta,
  requireApiAuth,
} from "@/lib/auth";
import { AIAnalysisService } from "@/services";

const analyzeComplaintBodySchema = z.object({}).strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const meta = extractRequestMeta(request);

  try {
    assertSameOrigin(request);
    const session = await requireApiAuth(["OFFICER", "ADMIN", "SUPER_ADMIN"]);
    const { id } = await context.params;

    await parseValidatedJsonBody(request, analyzeComplaintBodySchema, {
      allowEmpty: true,
    });

    const rateLimit = await enforceAiRateLimit(
      "analyze",
      session.user.id,
      meta.ipAddress
    );

    const aiService = new AIAnalysisService();
    const outcome = await aiService.analyzeComplaint(id, {
      triggeredById: session.user.id,
      viewer: {
        id: session.user.id,
        role: session.user.role,
      },
    });

    if (!outcome.analyzed) {
      throwSafeAiUnavailableError(outcome.status);
    }

    return NextResponse.json(
      {
        success: true,
        data: {
          analysis: sanitizeAiAnalysisResponse(outcome.analysis),
          recommendation: outcome.recommendation,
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
