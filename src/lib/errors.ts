import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { ApiErrorDetail, ApiErrorResponse } from "@/types";
import { logger } from "./logger";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "AUTHENTICATION_ERROR"
  | "AUTHORIZATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMIT_EXCEEDED"
  | "EXTERNAL_SERVICE_ERROR"
  | "CONFIGURATION_ERROR"
  | "INTERNAL_SERVER_ERROR";

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly isOperational: boolean;
  public readonly details?: ApiErrorDetail[];

  constructor(options: {
    message: string;
    code: ErrorCode;
    statusCode: number;
    isOperational?: boolean;
    details?: ApiErrorDetail[];
    cause?: unknown;
  }) {
    super(options.message, { cause: options.cause });
    this.name = new.target.name;
    this.code = options.code;
    this.statusCode = options.statusCode;
    this.isOperational = options.isOperational ?? true;
    this.details = options.details;
  }
}

export class ValidationError extends AppError {
  constructor(message = "Invalid request input.", details?: ApiErrorDetail[]) {
    super({
      message,
      code: "VALIDATION_ERROR",
      statusCode: 400,
      details,
    });
  }
}

export class AuthenticationError extends AppError {
  constructor(message = "Authentication is required.") {
    super({
      message,
      code: "AUTHENTICATION_ERROR",
      statusCode: 401,
    });
  }
}

export class AuthorizationError extends AppError {
  constructor(message = "You do not have permission to perform this action.") {
    super({
      message,
      code: "AUTHORIZATION_ERROR",
      statusCode: 403,
    });
  }
}

export class NotFoundError extends AppError {
  constructor(resource = "Resource") {
    super({
      message: `${resource} was not found.`,
      code: "NOT_FOUND",
      statusCode: 404,
    });
  }
}

export class ConflictError extends AppError {
  constructor(message = "A conflicting record already exists.") {
    super({
      message,
      code: "CONFLICT",
      statusCode: 409,
    });
  }
}

export class RateLimitError extends AppError {
  constructor(message = "Too many requests. Please try again later.") {
    super({
      message,
      code: "RATE_LIMIT_EXCEEDED",
      statusCode: 429,
    });
  }
}

export class ExternalServiceError extends AppError {
  constructor(serviceName: string, cause?: unknown) {
    super({
      message: `Upstream service "${serviceName}" is currently unavailable.`,
      code: "EXTERNAL_SERVICE_ERROR",
      statusCode: 502,
      cause,
    });
  }
}

export class ConfigurationError extends AppError {
  constructor(message: string) {
    super({
      message,
      code: "CONFIGURATION_ERROR",
      statusCode: 500,
      isOperational: false,
    });
  }
}

export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof ZodError) {
    const details: ApiErrorDetail[] = error.issues.map((issue) => ({
      field: issue.path.join(".") || undefined,
      message: issue.message,
      code: issue.code,
    }));
    return new ValidationError("Request validation failed.", details);
  }

  if (error instanceof Error) {
    return new AppError({
      message:
        process.env.NODE_ENV === "production"
          ? "An unexpected internal error occurred."
          : error.message,
      code: "INTERNAL_SERVER_ERROR",
      statusCode: 500,
      isOperational: false,
      cause: error,
    });
  }

  return new AppError({
    message: "An unexpected internal error occurred.",
    code: "INTERNAL_SERVER_ERROR",
    statusCode: 500,
    isOperational: false,
    cause: error,
  });
}

export function buildErrorResponse(
  error: unknown,
  requestId?: string
): { statusCode: number; body: ApiErrorResponse } {
  const normalized = normalizeError(error);
  const timestamp = new Date().toISOString();

  if (normalized.statusCode >= 500 || !normalized.isOperational) {
    logger.error(normalized.message, {
      requestId,
      code: normalized.code,
      statusCode: normalized.statusCode,
      error: normalized.cause ?? normalized,
    });
  } else {
    logger.warn(normalized.message, {
      requestId,
      code: normalized.code,
      statusCode: normalized.statusCode,
    });
  }

  return {
    statusCode: normalized.statusCode,
    body: {
      success: false,
      error: {
        code: normalized.code,
        message: normalized.message,
        statusCode: normalized.statusCode,
        requestId,
        timestamp,
        details: normalized.details,
      },
    },
  };
}

export function handleApiError(
  error: unknown,
  requestId?: string
): NextResponse<ApiErrorResponse> {
  const { statusCode, body } = buildErrorResponse(error, requestId);
  return NextResponse.json(body, {
    status: statusCode,
    headers: requestId ? { "X-Request-Id": requestId } : undefined,
  });
}
