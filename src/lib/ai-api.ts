import type { z } from "zod";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { AppError, ValidationError } from "@/lib/errors";
import type { AIAnalysis } from "@/generated/prisma/client";

export type AiEndpointScope = "draft" | "analyze" | "review";

export const AI_RATE_LIMITS: Record<
  AiEndpointScope,
  { maxAttempts: number; windowMs: number; blockDurationMs: number }
> = {
  draft: {
    maxAttempts: 10,
    windowMs: 10 * 60 * 1000,
    blockDurationMs: 10 * 60 * 1000,
  },
  analyze: {
    maxAttempts: 10,
    windowMs: 10 * 60 * 1000,
    blockDurationMs: 10 * 60 * 1000,
  },
  review: {
    maxAttempts: 30,
    windowMs: 10 * 60 * 1000,
    blockDurationMs: 5 * 60 * 1000,
  },
};

/**
 * Safely parses and Zod-validates JSON request payloads, normalizing malformed JSON
 * into a 400 VALIDATION_ERROR instead of an unhandled 500 error.
 */
export async function parseValidatedJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  options: { allowEmpty?: boolean } = {}
): Promise<T> {
  const rawText = await request.text();
  if (!rawText.trim()) {
    if (options.allowEmpty) {
      return schema.parse({});
    }
    throw new ValidationError("Request body cannot be empty.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new ValidationError("Malformed JSON request body.");
  }

  return schema.parse(parsedJson);
}

/**
 * Enforces PostgreSQL-backed per-user and per-IP rate limiting for AI endpoints.
 */
export async function enforceAiRateLimit(
  scope: AiEndpointScope,
  userId: string,
  ipAddress?: string
): Promise<{ remaining: number; resetAt: Date }> {
  const config = AI_RATE_LIMITS[scope];

  if (ipAddress) {
    await consumeRateLimit({
      key: `ai:${scope}:ip:${ipAddress}`,
      maxAttempts: config.maxAttempts * 2,
      windowMs: config.windowMs,
      blockDurationMs: config.blockDurationMs,
    });
  }

  return consumeRateLimit({
    key: `ai:${scope}:user:${userId}`,
    maxAttempts: config.maxAttempts,
    windowMs: config.windowMs,
    blockDurationMs: config.blockDurationMs,
  });
}

/**
 * Throws a safe, sanitized 503 Service Unavailable AppError when the AI provider
 * is disabled or unreachable, never exposing credentials or upstream error internals.
 */
export function throwSafeAiUnavailableError(
  status: "disabled" | "unavailable"
): never {
  throw new AppError({
    code: "EXTERNAL_SERVICE_ERROR",
    statusCode: 503,
    message:
      status === "disabled"
        ? "AI complaint analysis is currently disabled."
        : "AI triage service is currently unavailable. Please try again later.",
  });
}

/**
 * Strips raw model JSON payloads before returning AI analysis metadata over HTTP.
 */
export function sanitizeAiAnalysisResponse(analysis: AIAnalysis) {
  return {
    id: analysis.id,
    complaintId: analysis.complaintId,
    provider: analysis.provider,
    modelName: analysis.modelName,
    predictedCategoryCode: analysis.predictedCategoryCode,
    predictedDepartmentCode: analysis.predictedDepartmentCode,
    predictedPriority: analysis.predictedPriority,
    confidenceScore: analysis.confidenceScore,
    sentimentScore: analysis.sentimentScore,
    summary: analysis.summary,
    keywords: analysis.keywords,
    analyzedAt: analysis.analyzedAt,
  };
}
