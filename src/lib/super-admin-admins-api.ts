import { NextResponse } from "next/server";
import { z } from "zod";
import type { UserRole } from "@/generated/prisma/client";
import {
  apiJsonSuccess,
  extractPaginationMeta,
  parseBooleanQueryParam,
  parsePositiveIntQueryParam,
} from "@/lib/api-helpers";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { handleApiError, ValidationError } from "@/lib/errors";
import type { PaginatedResult } from "@/types";

export type AdminApiRateLimitScope = "read" | "create" | "update" | "status";

export const ADMIN_API_RATE_LIMITS: Record<
  AdminApiRateLimitScope,
  { maxAttempts: number; windowMs: number; blockDurationMs: number }
> = {
  read: {
    maxAttempts: 60,
    windowMs: 60 * 1000,
    blockDurationMs: 60 * 1000,
  },
  create: {
    maxAttempts: 5,
    windowMs: 60 * 1000,
    blockDurationMs: 2 * 60 * 1000,
  },
  update: {
    maxAttempts: 20,
    windowMs: 60 * 1000,
    blockDurationMs: 60 * 1000,
  },
  status: {
    maxAttempts: 10,
    windowMs: 60 * 1000,
    blockDurationMs: 2 * 60 * 1000,
  },
};

const ADMIN_ID_REGEX = /^[a-z0-9]{20,36}$/;

const ALLOWED_LIST_ADMINS_QUERY_KEYS = new Set([
  "search",
  "isActive",
  "page",
  "pageSize",
]);

const phoneSchema = z
  .string()
  .trim()
  .regex(/^(\+?[0-9]{10,15})$/, "Enter a valid 10-15 digit phone number");

export const createAdminBodySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120),
    email: z
      .string()
      .trim()
      .email("Enter a valid official email address.")
      .max(254),
    phone: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      phoneSchema.optional()
    ),
    password: z.string().min(8).max(128).optional(),
    preferredLanguage: z.string().trim().min(2).max(16).default("en-IN"),
  })
  .strict();

export const updateAdminBodySchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120)
      .optional(),
    phone: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? null : value),
      phoneSchema.nullable().optional()
    ),
    preferredLanguage: z.string().trim().min(2).max(16).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.fullName !== undefined ||
      data.phone !== undefined ||
      data.preferredLanguage !== undefined,
    {
      message:
        "Provide at least one editable field (fullName, phone, or preferredLanguage).",
    }
  );

export const setAdminActiveStatusBodySchema = z
  .object({
    isActive: z.boolean({
      message: "isActive must be a boolean.",
    }),
    reason: z.preprocess(
      (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
      z.string().trim().max(500).optional()
    ),
  })
  .strict();

export interface PublicAdminDto {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  role: UserRole;
  preferredLanguage: string;
  isActive: boolean;
  isEmailVerified: boolean;
  emailVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  passwordUpdatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function validateAdminIdParam(id: string): string {
  const trimmed = id.trim();
  if (!ADMIN_ID_REGEX.test(trimmed)) {
    throw new ValidationError("Invalid administrator ID format.", [
      { field: "id", message: "Administrator ID must be a valid CUID identifier." },
    ]);
  }
  return trimmed;
}

export function parseListAdminsQuery(url: string): {
  search?: string;
  isActive?: boolean;
  page: number;
  pageSize: number;
} {
  const { searchParams } = new URL(url);

  for (const key of searchParams.keys()) {
    if (!ALLOWED_LIST_ADMINS_QUERY_KEYS.has(key)) {
      throw new ValidationError(`Unsupported query parameter "${key}".`, [
        { field: key, message: `Query parameter "${key}" is not supported.` },
      ]);
    }
  }

  const page = parsePositiveIntQueryParam(searchParams.get("page"), "page") ?? 1;
  const pageSize =
    parsePositiveIntQueryParam(searchParams.get("pageSize"), "pageSize") ?? 20;

  if (pageSize > 50) {
    throw new ValidationError('Query parameter "pageSize" cannot exceed 50.', [
      { field: "pageSize", message: "pageSize must be between 1 and 50." },
    ]);
  }

  const isActive = parseBooleanQueryParam(
    searchParams.get("isActive"),
    "isActive"
  );

  const rawSearch = searchParams.get("search");
  let search: string | undefined;
  if (rawSearch !== null) {
    const trimmed = rawSearch.trim();
    if (trimmed.length > 120) {
      throw new ValidationError('Query parameter "search" cannot exceed 120 characters.', [
        { field: "search", message: "search must be at most 120 characters." },
      ]);
    }
    if (trimmed.length > 0) {
      search = trimmed;
    }
  }

  return {
    search,
    isActive,
    page,
    pageSize,
  };
}

export async function parseSuperAdminJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  options: { maxBytes?: number } = {}
): Promise<T> {
  const maxBytes = options.maxBytes ?? 8192;
  const contentLength = request.headers.get("content-length");
  if (contentLength) {
    const parsedLength = Number(contentLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new ValidationError("Request payload exceeds maximum allowed size.");
    }
  }

  const contentType = request.headers.get("content-type");
  if (!contentType || !contentType.toLowerCase().includes("application/json")) {
    throw new ValidationError('Content-Type must be "application/json".');
  }

  const rawText = await request.text();
  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    throw new ValidationError("Request payload exceeds maximum allowed size.");
  }

  if (!rawText.trim()) {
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

export async function enforceAdminManagementRateLimit(
  scope: AdminApiRateLimitScope,
  userId: string,
  ipAddress?: string
): Promise<{ remaining: number; resetAt: Date }> {
  const config = ADMIN_API_RATE_LIMITS[scope];

  if (ipAddress) {
    await consumeRateLimit({
      key: `super-admin:admins:${scope}:ip:${ipAddress}`,
      maxAttempts: config.maxAttempts * 2,
      windowMs: config.windowMs,
      blockDurationMs: config.blockDurationMs,
    });
  }

  return consumeRateLimit({
    key: `super-admin:admins:${scope}:user:${userId}`,
    maxAttempts: config.maxAttempts,
    windowMs: config.windowMs,
    blockDurationMs: config.blockDurationMs,
  });
}

export function toPublicAdminDto(admin: {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  role: UserRole;
  preferredLanguage: string;
  isActive: boolean;
  isEmailVerified: boolean;
  emailVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  passwordUpdatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): PublicAdminDto {
  return {
    id: admin.id,
    email: admin.email,
    phone: admin.phone,
    fullName: admin.fullName,
    role: admin.role,
    preferredLanguage: admin.preferredLanguage,
    isActive: admin.isActive,
    isEmailVerified: admin.isEmailVerified,
    emailVerifiedAt: admin.emailVerifiedAt,
    lastLoginAt: admin.lastLoginAt,
    passwordUpdatedAt: admin.passwordUpdatedAt,
    createdAt: admin.createdAt,
    updatedAt: admin.updatedAt,
  };
}

export function superAdminApiSuccess<T>(
  data: T,
  requestId: string,
  options: {
    status?: number;
    paginated?: PaginatedResult<unknown>;
    rateLimit?: { remaining: number; resetAt: Date };
  } = {}
): NextResponse {
  const response = apiJsonSuccess(data, requestId, {
    status: options.status,
    pagination: options.paginated
      ? extractPaginationMeta(options.paginated)
      : undefined,
    cacheControl: "no-store",
  });

  if (options.rateLimit) {
    response.headers.set(
      "X-RateLimit-Remaining",
      String(options.rateLimit.remaining)
    );
    response.headers.set(
      "X-RateLimit-Reset",
      options.rateLimit.resetAt.toISOString()
    );
  }

  return response;
}

export function handleSuperAdminApiError(
  error: unknown,
  requestId: string
): NextResponse {
  const response = handleApiError(error, requestId);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
