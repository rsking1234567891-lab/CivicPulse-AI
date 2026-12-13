import { NextResponse } from "next/server";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { getPrismaClient } from "@/lib/prisma";
import type { PaginatedResult } from "@/types";

export function apiJsonSuccess<T>(
  data: T,
  requestId: string,
  options: {
    status?: number;
    pagination?: Omit<PaginatedResult<unknown>, "items">;
    cacheControl?: string;
  } = {}
): NextResponse {
  return NextResponse.json(
    {
      success: true,
      data,
      meta: {
        requestId,
        timestamp: new Date().toISOString(),
        ...(options.pagination ? { pagination: options.pagination } : {}),
      },
    },
    {
      status: options.status ?? 200,
      headers: {
        "X-Request-Id": requestId,
        "Cache-Control": options.cacheControl ?? "no-store",
      },
    }
  );
}

export function extractPaginationMeta<T>(
  result: PaginatedResult<T>
): Omit<PaginatedResult<unknown>, "items"> {
  return {
    page: result.page,
    pageSize: result.pageSize,
    totalItems: result.totalItems,
    totalPages: result.totalPages,
    hasNextPage: result.hasNextPage,
    hasPreviousPage: result.hasPreviousPage,
  };
}

export function parseBooleanQueryParam(
  value: string | null,
  fieldName: string
): boolean | undefined {
  if (value === null || value.trim() === "") {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === "true") return true;
  if (normalized === "false") return false;
  throw new ValidationError(`Invalid boolean value for "${fieldName}".`, [
    { field: fieldName, message: 'Expected "true" or "false".' },
  ]);
}

export function parsePositiveIntQueryParam(
  value: string | null,
  fieldName: string
): number | undefined {
  if (value === null || value.trim() === "") {
    return undefined;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new ValidationError(`Invalid positive integer for "${fieldName}".`, [
      { field: fieldName, message: "Expected an integer >= 1." },
    ]);
  }
  return parsed;
}

/**
 * Resolves either an OfficerProfile ID or an officer User ID to the authoritative OfficerProfile.id.
 */
export async function resolveOfficerProfileId(
  officerIdOrUserId: string
): Promise<string> {
  const prisma = getPrismaClient();
  const profile = await prisma.officerProfile.findFirst({
    where: {
      OR: [{ id: officerIdOrUserId }, { userId: officerIdOrUserId }],
    },
    select: { id: true },
  });

  if (!profile) {
    throw new NotFoundError("OfficerProfile");
  }

  return profile.id;
}
